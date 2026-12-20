import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
const C=createRequire(import.meta.url)('../assets/backup-core.cjs');
const idPattern=/^[a-f0-9]{32}$/;
// 'checking-dependencies' is kept so a v0.7.5 record left in the task area still
// renders instead of showing up as corrupt.
const phases=new Set(['waiting','exit-verified','scanning','checking-dependencies','writing','verifying','success','failed']);
const text=value=>typeof value==='string'?value.replace(/[\x00-\x1f\x7f]/g,'').slice(0,1024):null;
function readSmall(file,limit=65536){
  C.noLinks(file);
  const fd=fs.openSync(file,'r');
  try{const stat=fs.fstatSync(fd);if(!stat.isFile()||stat.size>limit)throw Error('UI_RECORD_INVALID');
    const bytes=Buffer.alloc(limit+1),length=fs.readSync(fd,bytes,0,bytes.length,0);
    if(length>limit)throw Error('UI_RECORD_INVALID');C.noLinks(file);return bytes.subarray(0,length).toString('utf8').replace(/^\uFEFF/,'');
  }finally{fs.closeSync(fd)}
}
function json(file,limit){return JSON.parse(readSmall(file,limit))}
const safeCount=value=>Number.isSafeInteger(value)&&value>=0?value:null;
const safeTime=value=>Number.isSafeInteger(value)&&value>0?value:null;

function task(root,id){
  const dir=path.join(root,id);C.noLinks(dir);
  let state=null,record='unknown';
  for(const file of ['terminal.json','status.json']){try{state=json(path.join(dir,file));record='available';break}catch(e){if(e.code!=='ENOENT'){record='corrupt';break}}}
  if(state?.id!==id||!phases.has(state?.phase)){state=null;if(record==='available')record='corrupt'}
  let jobTarget=null;
  try{const job=json(path.join(dir,'job.json'),65536);if(job.id===id&&typeof job.target==='string')jobTarget=text(job.target);}catch{}
  let assistant=null;
  try{
    const observation=json(path.join(dir,'ui-result.json'));
    if(observation.id!==id||observation.workerExited!==true||!['success','failed','cancelled','unknown'].includes(observation.outcome))throw Error('UI_RECORD_INVALID');
    assistant={
      outcome:observation.outcome,
      code:/^[A-Z0-9_]{1,100}$/.test(observation.code)?observation.code:null,
      target:text(observation.target),
      bytes:safeCount(observation.bytes),
      files:safeCount(observation.files),
      sessions:safeCount(observation.sessions),
      verified:typeof observation.verified==='boolean'?observation.verified:null,
      integrity:observation.integrity==='folder-hash-verified'?'verified':observation.integrity===undefined?null:'unconfirmed',
      completedAt:safeTime(observation.completedAt),
    };
    // This receipt only explains the UI's exit. It never proves lock expiry or
    // replaces a coordinator's valid terminal success/failure record.
    if(assistant.outcome==='unknown'&&!['success','failed'].includes(state?.phase))state=null;
  }catch{}
  const terminalSuccess=state?.phase==='success'&&state.verified===true&&state.cleanup===true;
  let result=null;
  if(state?.phase==='success'){
    result={outcome:terminalSuccess?'success':'unknown',target:jobTarget,bytes:safeCount(state.bytes),files:safeCount(state.files),sessions:safeCount(state.sessions),
      verified:terminalSuccess,integrity:terminalSuccess?'verified':'unconfirmed',completedAt:safeTime(state.at)};
  }else if(state?.phase==='failed'){
    result={outcome:state.error==='BACKUP_ABORTED'?'cancelled':'failed',target:jobTarget,bytes:null,files:safeCount(state.files),sessions:null,
      verified:false,integrity:'unconfirmed',completedAt:safeTime(state.at)};
  }
  if(assistant){
    if(!result)result={outcome:assistant.outcome,target:assistant.target,bytes:assistant.bytes,files:assistant.files,sessions:assistant.sessions,
      verified:assistant.verified,integrity:assistant.integrity,completedAt:assistant.completedAt};
    else{
      if(assistant.outcome!==result.outcome)result.outcome=assistant.outcome;
      result.target=result.target||assistant.target;
      if(result.bytes===null)result.bytes=assistant.bytes;
      if(result.files===null)result.files=assistant.files;
      if(result.sessions===null)result.sessions=assistant.sessions;
      if(result.completedAt===null)result.completedAt=assistant.completedAt;
    }
    // A UI receipt can never upgrade an unverified terminal record to success.
    if(result.outcome==='success'&&(!terminalSuccess||assistant.verified===false||assistant.integrity==='unconfirmed'))result.outcome='unknown';
  }
  if(result&&result.outcome==='success'){
    const details=backupDetails(result.target);
    if(details)result.details=details;
  }
  return {id,record,phase:state?.phase||'unknown',files:Number.isSafeInteger(state?.files)&&state.files>=0?state.files:null,
    error:/^[A-Z0-9_]{1,100}$/.test(state?.error)?state.error:assistant?.code||null,result,...(assistant?{assistant}:{})};
}

/** Bounded projection of a finished backup folder's manifest, for the result view. */
function backupDetails(target){
  if(typeof target!=='string')return null;
  try{
    C.noLinks(target);
    const stat=fs.statSync(target,{throwIfNoEntry:false});
    if(!stat||!stat.isDirectory())return null;
    const manifest=json(path.join(target,'manifest.json'),4*1024*1024);
    if(manifest?.format!=='dsh-environment-backup/1'||!Array.isArray(manifest.domains))return null;
    return {
      domains:manifest.domains.filter(d=>d&&typeof d.id==='string'&&Number.isSafeInteger(d.files)&&d.files>=0).map(d=>({id:d.id,files:d.files,bytes:safeCount(d.bytes)})),
      gaps:(Array.isArray(manifest.gaps)?manifest.gaps:[]).slice(0,20).map(g=>({code:/^[A-Z0-9_]{1,64}$/.test(g?.code)?g.code:'UNKNOWN_GAP',critical:g?.critical===true})),
      files:safeCount(manifest.counts?.files),
      bytes:safeCount(manifest.counts?.bytes),
      sessions:safeCount(manifest.counts?.sessions),
      credentials:{excluded:safeCount(manifest.credentials?.excludedFiles),redacted:safeCount(manifest.credentials?.redactedFiles)},
      verified:manifest.verification?.verified===true,
      complete:manifest.coverage?.complete !== false,
    };
  }catch{return null}
}

/** Display-only bounded snapshot. Never creates a guard, checks liveness, retires a lock or proves recovery safety. */
export function readUiOverview(home){
  const root=path.join(home,'.packer-cold');
  try{
    C.noLinks(root);if(!fs.statSync(root).isDirectory())throw Error();
    let before=null;try{before=readSmall(path.join(root,'active.lock'),128)}catch(e){if(e.code!=='ENOENT')throw e}
    if(before!==null&&!idPattern.test(before))return {state:'corrupt',current:null,history:[],displayOnly:true};
    const entries=fs.readdirSync(root,{withFileTypes:true}).filter(e=>idPattern.test(e.name)&&e.isDirectory()&&!e.isSymbolicLink()).map(e=>({id:e.name,at:fs.statSync(path.join(root,e.name)).mtimeMs})).sort((a,b)=>b.at-a.at);
    const current=before?task(root,before):null;
    const history=entries.filter(e=>e.id!==before).slice(0,8).map(e=>task(root,e.id));
    let after=null;try{after=readSmall(path.join(root,'active.lock'),128)}catch(e){if(e.code!=='ENOENT')throw e}
    if(before!==after)return {state:'changed',current:null,history:[],displayOnly:true};
    return {state:before?'lock-present':'no-lock',current,history,displayOnly:true};
  }catch(e){return {state:e.code==='ENOENT'&&!fs.existsSync(root)?'no-records':'unavailable',current:null,history:[],displayOnly:true}}
}

/**
 * A backup record whose folder still exists. Used by "open folder" so the
 * endpoint can never open an arbitrary path: only a target this profile itself
 * recorded, and only while it is still a real directory.
 */
export function findBackupFolder(home,id){
  if(!idPattern.test(String(id||'')))return null;
  const dir=path.join(path.resolve(home),'.packer-cold',id);
  try{
    C.noLinks(dir);
    const job=json(path.join(dir,'job.json'),65536);
    if(job.id!==id||typeof job.target!=='string')return null;
    const target=job.target;
    C.noLinks(target);
    const stat=fs.statSync(target,{throwIfNoEntry:false});
    if(!stat||!stat.isDirectory())return null;
    return {target,id};
  }catch{return null}
}
