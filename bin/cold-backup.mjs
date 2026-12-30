import fs from 'node:fs';
import path from 'node:path';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { createRequire } from 'node:module';
import { createFolderBackup } from '../lib/folder-backup.js';
import { validateJob, processSnapshot, readRecord, writeRecord, fail } from '../lib/cold-task.js';
import { holdGuard, assertTaskOwner, releaseTaskLock, taskOwners } from '../lib/task-guard.js';
const C = createRequire(import.meta.url)('../assets/backup-core.cjs');
const sleep = ms => new Promise(resolve => setTimeout(resolve,ms));
if (!isMainThread) {
  const {job,flag,uiPid} = workerData, bits = new Int32Array(flag);
  const readLeaseProgress = (dir,id) => {
    try { const p=readRecord(path.join(dir,'lease-progress.json')); if(p&&p.id===id) return {stage:String(p.stage||''),opened:Number(p.opened)||0}; } catch { /* advisory partial write */ }
    return null;
  };
  try {
    const dir=path.join(job.homeDir,'.packer-cold',job.id);
    const result = await createFolderBackup({...job,sourceQuiescent:true,preserveFailureArtifacts:true,signal:{get aborted(){return Atomics.load(bits,0)!==0;}},
      onCommitted:receipt=>writeRecord(path.join(job.homeDir,'.packer-cold',job.id,'committed.json'),{id:job.id,...receipt,at:Date.now()}),
      onInventory:files=>{
        writeRecord(path.join(dir,'lease-request.private.json'),{id:job.id,files});
        // Inactivity budget on observed lease progress, never a total lease duration
        // cap: slow mechanical-disk open progress keeps extending this window.
        const stallMs=job.leaseStallTimeoutMs||30*60*1000;
        let lastProgressAt=Date.now(),lastKey='';
        parentPort.postMessage({leaseStage:'loading',leaseOpened:0,leaseTotal:files.length});
        while(!fs.existsSync(path.join(dir,'lease-ready.json'))) {
          // Cancel is checked before lease-failed.json: the UI also writes
          // lease-failed.json while disposing handles after a user cancel.
          if(Atomics.load(bits,0)!==0||fs.existsSync(path.join(dir,'cancel'))) fail('BACKUP_ABORTED');
          if(fs.existsSync(path.join(dir,'lease-failed.json'))) fail('SOURCE_NOT_QUIESCENT');
          const lp=readLeaseProgress(dir,job.id), key=lp?`${lp.stage}:${lp.opened}`:'';
          if(key&&key!==lastKey){lastKey=key;lastProgressAt=Date.now();parentPort.postMessage({leaseStage:lp.stage,leaseOpened:lp.opened,leaseTotal:files.length});}
          try{process.kill(uiPid,0);}catch(e){if(e?.code==='ESRCH')fail('BACKUP_ABORTED');}
          if(Date.now()-lastProgressAt>stallMs) fail('SOURCE_LEASE_TIMEOUT');
          Atomics.wait(bits,0,0,100);
        }
        const lease=readRecord(path.join(dir,'lease-ready.json'));
        if(lease.id!==job.id||lease.files!==files.length||lease.uiPid!==uiPid) fail('SOURCE_LEASE_FAILED');
        parentPort.postMessage({leaseStage:'ready',leaseOpened:lease.files,leaseTotal:files.length});
      },
      onPhase:phase=>parentPort.postMessage({phase}),onFile:(files)=>parentPort.postMessage({files}),
      onScanProgress:s=>parentPort.postMessage({scanFiles:s.files,scanVisited:s.visited??s.files}),
      onIoProgress:value=>parentPort.postMessage({ioBytes:value}),
      onVerify:(verified,verifyTotal)=>parentPort.postMessage({verified,verifyTotal}),
      beforeCommit:()=>{
        // Final commit safety gate: retry bounded communication failures of probe
        // helpers, never tolerate positive cancel, dead UI or restarted writers.
        const retryDeadline=Date.now()+Math.min(job.stallTimeoutMs||30*60*1000,5*60*1000);
        let lastError=null;
        while(true){
          if(Atomics.load(bits,0)!==0||fs.existsSync(path.join(dir,'cancel'))) fail('BACKUP_ABORTED');
          try {
            if(!taskOwners(dir).owners['ui-owner.json'])fail('BACKUP_ABORTED');
            if(processSnapshot(job,[process.pid,uiPid]).length) fail('WRITERS_RESTARTED');
            return;
          } catch(e) {
            if(e?.code==='BACKUP_ABORTED'||e?.code==='WRITERS_RESTARTED') throw e;
            lastError=e;
            if(Date.now()>=retryDeadline) throw lastError;
            Atomics.wait(bits,0,0,1000);
          }
        }
      }});
    if (!result.cleanup.tempRemoved) fail('BACKUP_CLEANUP_FAILED');
    // The writer already re-read every file and compared SHA-256 before commit.
    parentPort.postMessage({done:true,files:result.files,bytes:result.bytes,verified:true,cleanup:true,sessions:result.sessions??0,credentials:result.credentials??null});
  } catch(e) { parentPort.postMessage({error:/^[A-Z0-9_]+$/.test(e.code||'')?e.code:'BACKUP_FAILED'}); }
} else {
  let dir,job,heartbeat,monitor,worker,guard,owns=false,terminal,asyncFailure,bits,backupTimer;
  const codeOf=e=>/^[A-Z0-9_]+$/.test(e?.code||'')?e.code:'BACKUP_FAILED';
    const diagnostic=(event,code,details)=>{try{fs.appendFileSync(path.join(dir,'events.ndjson'),JSON.stringify({at:Date.now(),event,code,...(details?{details}:{})})+'\n',{mode:0o600});}catch{}};
  try {
    if(process.argv.length!==4||process.argv[2]!=='--task') fail('INVALID_COLD_TASK');
    dir=path.resolve(process.argv[3]); C.noLinks(dir); job=readRecord(path.join(dir,'job.json')); validateJob(job);
    if(path.basename(dir)!==job.id||path.dirname(dir)!==path.join(job.homeDir,'.packer-cold')) fail('INVALID_COLD_TASK');
    guard=await holdGuard(path.join(dir,'task.guard'));assertTaskOwner(dir,job);owns=true;
    writeRecord(path.join(dir,'coordinator-owner.json'),guard.record);
    const uiPid=Number(process.env.DSH_COLD_UI_PID); if(!Number.isInteger(uiPid)||uiPid<1) fail('INVALID_COLD_TASK');
    const lock=path.join(path.dirname(dir),'active.lock');
    if(fs.readFileSync(lock,'utf8')!==job.id) fail('TASK_LOCK_LOST');
    let phase='waiting',files=0,scanFiles=0,finished=false,writers=0,exitConfirmed=false,quitVerified=false,verified=0,verifyTotal=null;
    let leaseStage=null,leaseOpened=0,lastProgressAt=Date.now(),lastLeaseKey='',ioBytes=0,scanVisited=0;
    const status=extra=>{guard.assertHeld();writeRecord(path.join(dir,'status.json'),{id:job.id,phase,files,scanFiles,leaseStage,leaseOpened,writers,exitConfirmed,quitVerified,verified,verifyTotal,at:Date.now(),...extra});};
    const guardedStatus=()=>{try{status();}catch(e){asyncFailure=codeOf(e);if(bits)Atomics.store(bits,0,1);diagnostic('status-write-failed',asyncFailure);}};
    const cancel=()=>fs.existsSync(path.join(dir,'cancel'));
    const maxProbeFailures=job.probeFailureLimit||8;
    let uiProbeFailures=0;
    const probeUi=()=>{
      try { const ok=taskOwners(dir).owners['ui-owner.json']===true; uiProbeFailures=0; return ok?'yes':'no'; }
      catch(e){ uiProbeFailures+=1; diagnostic('ui-probe-deferred',codeOf(e),{consecutive:uiProbeFailures}); return 'unknown'; }
    };
    const requireUiAlive=()=>{const s=probeUi();if(s==='no')fail('BACKUP_ABORTED');if(s==='unknown'&&uiProbeFailures>=maxProbeFailures)fail('COLD_IDENTITY_UNPROVEN');};
    let writerProbeFailures=0;
    const queryWriters=async(trackedIds)=>{
      for(let attempt=0;;attempt++){
        try{return processSnapshot(job,[process.pid,uiPid],trackedIds||[]);}
        catch(e){if(attempt>=2)throw e;await sleep(1000);}
      }
    };
    let tracked=await queryWriters();
    writers=tracked.length;
    if(!tracked.some(p=>p.pid===job.hostPid)) fail('HOST_IDENTITY_UNCONFIRMED');
    status();
    writeRecord(path.join(dir,'worker-ready.json'),{id:job.id,pid:process.pid});
    const acceptedDeadline=Date.now()+120000;
    while(!fs.existsSync(path.join(dir,'accepted.json'))) {
      if(cancel()) fail('BACKUP_ABORTED');
      requireUiAlive();
      if(Date.now()>acceptedDeadline) fail('HANDOFF_NOT_ACCEPTED');
      await sleep(150);
    }
    if(readRecord(path.join(dir,'accepted.json')).id!==job.id) fail('INVALID_COLD_TASK');
    heartbeat=setInterval(guardedStatus,1000);
    const deadline=Date.now()+job.waitMs;
    let quietSince=0,lastWriters='';
    while(true) {
      if(asyncFailure)fail(asyncFailure);
      if(cancel()) fail('BACKUP_ABORTED');
      requireUiAlive();
      let current;
      try { current=processSnapshot(job,[process.pid,uiPid],tracked.map(p=>p.pid)); writerProbeFailures=0; }
      catch(e){
        writerProbeFailures+=1;
        diagnostic('writer-query-deferred',codeOf(e),{consecutive:writerProbeFailures});
        if(writerProbeFailures>=maxProbeFailures) fail('WRITER_QUERY_FAILED');
        await sleep(750);continue;
      }
      const writerKey=JSON.stringify(current);if(current.length&&writerKey!==lastWriters){diagnostic('waiting-writers','SOURCE_WRITERS_RUNNING',{writers:current});}lastWriters=writerKey;
      // PID+birth identity avoids treating PID reuse as proof that the old writer is alive.
      const alive=current.length>0||tracked.some(p=>{try{process.kill(p.pid,0);return !current.some(q=>q.pid===p.pid&&q.born!==p.born);}catch{return false;}});
      tracked=current;
      writers=current.length;
      if(fs.existsSync(path.join(dir,'exit-confirmed.json'))) {
        if(readRecord(path.join(dir,'exit-confirmed.json')).id!==job.id) fail('INVALID_COLD_TASK');
        exitConfirmed=true;
      }
      if(alive) quietSince=0; else if(!quietSince) quietSince=Date.now();
      status();
      if(exitConfirmed&&quietSince&&Date.now()-quietSince>=3000) break;
      if(Date.now()>deadline) fail('DSH_EXIT_TIMEOUT');
      await sleep(750);
    }
    quitVerified=true;phase='exit-verified';status();
    await sleep(800);
    if(cancel()) fail('BACKUP_ABORTED');
    requireUiAlive();
    if((await queryWriters()).length) fail('WRITERS_RESTARTED');
    validateJob(job);
    const flag=new SharedArrayBuffer(4);bits=new Int32Array(flag);
    phase='scanning';lastProgressAt=Date.now();status();
    worker=new Worker(new URL(import.meta.url),{workerData:{job,uiPid,flag}});
    let gateFailure;
    monitor=setInterval(()=>{
      if(gateFailure||finished)return;
      try { guard.assertHeld(); } catch(e){ gateFailure=codeOf(e);Atomics.store(bits,0,1);return; }
      if(asyncFailure){gateFailure=asyncFailure;Atomics.store(bits,0,1);return;}
      if(cancel()){gateFailure='BACKUP_ABORTED';Atomics.store(bits,0,1);return;}
      const us=probeUi();
      if(us==='no'||(us==='unknown'&&uiProbeFailures>=maxProbeFailures)){gateFailure=us==='no'?'BACKUP_ABORTED':'COLD_IDENTITY_UNPROVEN';Atomics.store(bits,0,1);return;}
      try {
        const writers=processSnapshot(job,[process.pid,uiPid]);
        writerProbeFailures=0;
        if(writers.length){diagnostic('writers-restarted','WRITERS_RESTARTED',{writers});gateFailure='WRITERS_RESTARTED';Atomics.store(bits,0,1);}
      } catch(e) {
        // Communication timeout / helper failure is not proof of writers or a
        // stuck backup: defer while progress continues, bounded by consecutive
        // failure budget so prolonged unproven quiescence still fails safe.
        writerProbeFailures+=1;
        diagnostic('writer-query-deferred',codeOf(e),{consecutive:writerProbeFailures});
        if(writerProbeFailures>=maxProbeFailures){gateFailure='WRITER_QUERY_FAILED';Atomics.store(bits,0,1);}
      }
    },5000);
    await new Promise((resolve,reject)=>{
      // Progress-liveness stall backstop: never a total wall-clock duration cap.
      // Any real scan/lease/copy/verify/phase progress resets the inactivity clock.
      const stallMs=job.stallTimeoutMs||30*60*1000;
      const checkEvery=Math.min(10000,Math.max(200,Math.floor(stallMs/4)));
      backupTimer=setInterval(()=>{
        if(finished||Date.now()-lastProgressAt<=stallMs)return;
        gateFailure='BACKUP_TIMEOUT';Atomics.store(bits,0,1);finished=true;
        diagnostic('stall-timeout','BACKUP_TIMEOUT',{stallMs:Date.now()-lastProgressAt,files,verified,scanFiles});
        reject(Object.assign(new Error(),{code:'BACKUP_TIMEOUT'}));
      },checkEvery);
      worker.on('message',m=>{
        try {
        if(m.phase&&m.phase!==phase){phase=m.phase;lastProgressAt=Date.now();}else if(m.phase)phase=m.phase;
        if(m.files!==undefined){if(m.files>files)lastProgressAt=Date.now();files=m.files;}
        if(m.scanFiles!==undefined){if(m.scanFiles>scanFiles||(m.scanVisited||0)>scanVisited){lastProgressAt=Date.now();}scanFiles=m.scanFiles;scanVisited=m.scanVisited||scanVisited;}
        if(m.ioBytes!==undefined){if(m.ioBytes>ioBytes){ioBytes=m.ioBytes;lastProgressAt=Date.now();}}
        if(m.leaseStage){const key=`${m.leaseStage}:${m.leaseOpened||0}`;if(key!==lastLeaseKey){lastLeaseKey=key;lastProgressAt=Date.now();}leaseStage=m.leaseStage;leaseOpened=m.leaseOpened||0;}
        if(m.verified!==undefined){if(m.verified>verified)lastProgressAt=Date.now();verified=m.verified;verifyTotal=m.verifyTotal;}
        if(m.error) {finished=true;reject(Object.assign(new Error(m.error),{code:gateFailure||m.error}));}
        else if(m.done) {finished=true;if(gateFailure||asyncFailure)reject(Object.assign(new Error(),{code:gateFailure||asyncFailure}));else {terminal={id:job.id,phase:'success',files:m.files,bytes:m.bytes,verified:m.verified,cleanup:m.cleanup,sessions:m.sessions??0,credentials:m.credentials??null,target:job.target,at:Date.now()};resolve();}}
        else if(m.verified!==undefined) status();
        else if(m.phase) status();
        }catch(e){finished=true;asyncFailure=codeOf(e);Atomics.store(bits,0,1);reject(e);}
      });
      worker.on('error',()=>{finished=true;reject(Object.assign(new Error('BACKUP_WORKER_FAILED'),{code:'BACKUP_WORKER_FAILED'}));});
      worker.on('exit',()=>{if(!finished)reject(Object.assign(new Error('BACKUP_WORKER_FAILED'),{code:'BACKUP_WORKER_FAILED'}));});
    });
  } catch(e) {
    terminal=job?{id:job.id,phase:'failed',files:0,error:codeOf(e),target:job.target,at:Date.now()}:undefined;
    diagnostic('failed',codeOf(e));
    process.exitCode=1;
  } finally {
    clearInterval(heartbeat);clearInterval(monitor);clearInterval(backupTimer);
    // No terminal publication or lock release while this task's thread can write.
    if(bits)Atomics.store(bits,0,1);
    if(worker)await worker.terminate();
    if(owns&&terminal) {
      try{writeRecord(path.join(dir,'terminal.json'),terminal);}catch(e){diagnostic('terminal-write-failed',codeOf(e));}
      try{writeRecord(path.join(dir,'status.json'),terminal);}catch(e){diagnostic('status-write-failed',codeOf(e));}
      try{await releaseTaskLock(dir,job);}catch(e){diagnostic('lock-release-failed',codeOf(e));process.exitCode=1;}
    }
    if(guard)await guard.release();
  }
}
