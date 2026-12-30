import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { inspectFolderTarget } from './folder-backup.js';
import { operationGuard, prepareGuard, taskOwners } from './task-guard.js';
const C = createRequire(import.meta.url)('../assets/backup-core.cjs');
const SCAN = createRequire(import.meta.url)('../assets/backup-scan.cjs');

export const fail = code => { throw Object.assign(new Error(code), { code }); };
export const powershell = () => path.join(process.env.SystemRoot || 'C:\\Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe');
export const scriptPath = name => fileURLToPath(new URL('../bin/' + name, import.meta.url));

export function privateEnvironment() {
  const env = {};
  for (const key of ['SystemRoot','WINDIR','PATH','PATHEXT','USERPROFILE','APPDATA','LOCALAPPDATA','USERNAME','USERDOMAIN','COMSPEC','TEMP','TMP','PSModuleAnalysisCachePath','NODE_COMPILE_CACHE']) {
    const value = Object.entries(process.env).find(([name]) => name.toLowerCase() === key.toLowerCase())?.[1];
    if (value) env[key] = value;
  }
  return env;
}

export function writeRecord(file, record) {
  C.noLinks(file);
  const temp = file + '.' + crypto.randomBytes(6).toString('hex') + '.tmp';
  try {
    fs.writeFileSync(temp, JSON.stringify(record), { flag:'wx', mode:0o600 });
    // Task directories already have a protected, inheritable current-user ACL.
    // Windows readers (including the assistant) or AV scans on a mechanical
    // volume can briefly deny replacement; bound transient sharing retries.
    const until=Date.now()+10000;
    while(true) {
      try {fs.renameSync(temp,file);break;}
      catch(e) {if(!['EACCES','EPERM','EBUSY'].includes(e.code)||Date.now()>=until)throw e;Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,25);}
    }
  } finally { if (fs.existsSync(temp)) fs.unlinkSync(temp); }
}

export function readRecord(file) { C.noLinks(file); return JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,'')); }

/**
 * A cold backup job. `target` is the full path of the backup *folder* that will
 * be created; it must not exist yet. Everything else — locks, ownership files,
 * the assistant handshake — is unchanged from the validated v0.7.5 protocol.
 */
export function validateJob(job) {
  if (job.schema !== 2 || !/^[a-f0-9]{32}$/.test(job.id) || job.confirmPrivate !== true || job.confirmExternal !== true) fail('INVALID_COLD_TASK');
  for (const key of ['homeDir','profileDir','target','runtime']) {
    if (typeof job[key] !== 'string' || !path.isAbsolute(job[key])) fail('INVALID_COLD_TASK');
    C.noLinks(job[key]);
  }
  const relative = path.relative(path.join(job.homeDir,'profiles'), job.profileDir);
  if(job.sourceRoots!==undefined&&(!Array.isArray(job.sourceRoots)||job.sourceRoots.some(p=>typeof p!=='string'||!path.isAbsolute(p))))fail('INVALID_COLD_TASK');
  if(job.clientPreferenceCapture!==undefined){const c=job.clientPreferenceCapture;if(!c||typeof c!=='object'||Array.isArray(c)||c.protocol!==1||!['absent','present-valid'].includes(c.state)||Object.keys(c).length!==2)fail('INVALID_COLD_TASK');}
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative) || relative.includes(path.sep)) fail('PROFILE_OUTSIDE_HOME');
  if (!fs.statSync(path.join(job.profileDir,'package.json')).isFile()) fail('PROFILE_UNRESOLVED');
  if (!/^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(job.dshVersion)) fail('DSH_VERSION_REQUIRED');
  if (!Number.isSafeInteger(job.hostPid) || job.hostPid < 1) fail('INVALID_COLD_TASK');
  if (!Number.isInteger(job.waitMs) || job.waitMs < 1000 || job.waitMs > 30*60*1000) fail('INVALID_COLD_TASK');
  for (const [key, min, max] of [['stallTimeoutMs',1000,7200000],['leaseStallTimeoutMs',1000,7200000],['probeFailureLimit',1,64]]) {
    if (job[key] !== undefined && (!Number.isInteger(job[key]) || job[key] < min || job[key] > max)) fail('INVALID_COLD_TASK');
  }
  const info = inspectFolderTarget(job.target);
  if (info.exists) fail('TARGET_EXISTS');
  // On Windows a different drive produces an absolute relative() result.
  // It is outside Home; only same-drive descendants must be rejected here.
  const targetRelative = path.relative(job.homeDir,info.target);
  if (!path.isAbsolute(targetRelative) && targetRelative !== '..' && !targetRelative.startsWith('..'+path.sep)) fail('TARGET_INSIDE_SOURCE');
  return info;
}

// stdout contains only identities for relevant writers, never their command line.
export function processSnapshot(job, excludePids = [], trackedPids = []) {
  const args = ['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',scriptPath('cold-processes.ps1'),
    '-HomePath',job.homeDir,'-RuntimePath',job.runtime,'-ExcludePids',excludePids.join(','),'-TrackedPids',trackedPids.join(','),...(job.sourceRoots?['-Roots64',Buffer.from(JSON.stringify(job.sourceRoots)).toString('base64')]:[]),...(/^[a-f0-9]{32}$/.test(job.id||'')?['-TaskId',job.id]:[])];
  // Bounded communication budget per snapshot; callers distinguish query
  // timeout (WRITER_QUERY_FAILED) from positive writer evidence in result.writers.
  const r = spawnSync(powershell(),args,{encoding:'utf8',windowsHide:true,timeout:60000,maxBuffer:1024*1024,env:privateEnvironment()});
  if (r.status !== 0 || r.error) fail('WRITER_QUERY_FAILED');
  let result;
  try { result = JSON.parse(r.stdout.replace(/^\uFEFF/,'')); } catch { fail('WRITER_QUERY_FAILED'); }
  if (!Array.isArray(result.writers) || result.uncertain === true) fail('WRITER_QUERY_FAILED');
  return result.writers;
}

const sleep = ms => new Promise(resolve => setTimeout(resolve,ms));

export async function startColdTask(options) {
  if (process.platform !== 'win32') fail('COLD_WINDOWS_REQUIRED');
  const job = {schema:2,id:crypto.randomBytes(16).toString('hex'),homeDir:path.resolve(options.homeDir),profileDir:path.resolve(options.profileDir),
    target:options.target,runtime:process.execPath,dshVersion:options.dshVersion,hostPid:process.pid,confirmPrivate:true,
    confirmExternal:options.confirmExternal === true,waitMs:options.waitMs ?? 10*60*1000,lockProtocol:2};
  // Classify once at the host boundary. An absent field stays absent (the
  // manifest records the gap); an invalid field fails clearly instead of being
  // silently replaced by a fabricated default value.
  const capture = SCAN.classifyClientPreferences(options.clientPreferences);
  const discovery = await SCAN.discover({...options,homeDir:job.homeDir,profileDir:job.profileDir});
  Object.assign(job,{sourceRoots:discovery.roots.map(r=>r.path),
    clientPreferences:capture.state==='present-valid'?capture.preferences:undefined,
    clientPreferenceCapture:{protocol:capture.protocol,state:capture.state}});
  if(options.workspaceRoot)job.workspaceRoot=path.resolve(options.workspaceRoot);
  if(options.agentsDir)job.agentsDir=path.resolve(options.agentsDir);
  validateJob(job);

  const root = path.join(job.homeDir,'.packer-cold');
  C.noLinks(root);
  if (!fs.existsSync(root)) { fs.mkdirSync(root); C.privateAccess(root,true); }
  else { if (!fs.statSync(root).isDirectory()) fail('TASK_PATH_UNSAFE'); C.privateAccess(root,true); }
  const lock = path.join(root,'active.lock');
  const gate=await operationGuard(root);
  let fd;
  try { C.noLinks(lock);fd = fs.openSync(lock,'wx',0o600); } catch(e) {await gate.release();if(e.code==='EEXIST') fail('COLD_TASK_ACTIVE'); throw e; }
  let dir, child;
  try {
    fs.writeFileSync(fd,job.id); fs.closeSync(fd); fd = undefined;
    dir = path.join(root,job.id); fs.mkdirSync(dir); C.privateAccess(dir,true);
    prepareGuard(path.join(dir,'task.guard'));
    fs.mkdirSync(path.join(dir,'tmp'));
    fs.writeFileSync(path.join(dir,'job.json'),JSON.stringify(job),{flag:'wx',mode:0o600});
    // Short-lived bootstrap uses Windows Start-Process for the independent UI.
    // Windows PowerShell 5.1 can silently exit with libuv DETACHED_PROCESS, so
    // do not directly spawn it with detached:true. There are no inherited pipes/IPC.
    child = spawn(powershell(),['-NoProfile','-STA','-ExecutionPolicy','Bypass','-File',scriptPath('start-cold.ps1'),'-TaskDirectory',dir],
      {windowsHide:true,stdio:'ignore',env:{...privateEnvironment(),TEMP:path.join(dir,'tmp'),TMP:path.join(dir,'tmp')},cwd:path.dirname(scriptPath('cold-window.ps1'))});
    let launchError;
    child.on('error',e => { launchError = /^[A-Z0-9_]+$/.test(e.code||'')?e.code:'FAILED'; }); child.unref();
    // Cold PowerShell/WinForms + CIM init on a mechanical disk can exceed 20s
    // while making normal startup progress; real spawn/exit errors still fail fast.
    const until = Date.now()+120000;
    while (Date.now()<until) {
      if (launchError) fail('ASSISTANT_SPAWN_'+launchError);
      if (child.exitCode !== null && child.exitCode !== 0) fail('ASSISTANT_START_FAILED');
      if (fs.existsSync(path.join(dir,'ready.json'))) {
        const ready = readRecord(path.join(dir,'ready.json'));
        const launched = readRecord(path.join(dir,'launched.json'));
        if (ready.id !== job.id || launched.id !== job.id || ready.phase !== 'waiting' || ready.uiPid !== launched.uiPid) fail('ASSISTANT_BAD_HANDOFF');
        // Parent acknowledges only a live, initialized worker and visible independent window.
        const ui=readRecord(path.join(dir,'ui-owner.json')),coordinator=readRecord(path.join(dir,'coordinator-owner.json'));
        const owners=taskOwners(dir);
        if(ui.pid!==ready.uiPid || coordinator.pid!==ready.workerPid || !owners.owners['ui-owner.json'] || !owners.owners['coordinator-owner.json'])fail('ASSISTANT_BAD_HANDOFF');
        writeRecord(path.join(dir,'accepted.json'),{id:job.id});
        return {taskId:job.id,manualQuitRequired:true,target:job.target};
      }
      await sleep(150);
    }
    fail('ASSISTANT_HANDOFF_TIMEOUT');
  } catch(e) {
    if (fd !== undefined) fs.closeSync(fd);
    // A late-starting assistant must see abort, never interpret host death as consent.
    if (dir) {try{fs.writeFileSync(path.join(dir,'cancel'),'',{flag:'a'});}catch{}}
    // Once spawn was attempted a delayed UI/worker might still be alive. Only
    // its own terminal cleanup or guarded recovery may retire the token.
    if (!child && fs.existsSync(lock) && fs.readFileSync(lock,'utf8') === job.id) {
      try{await gate.retire(lock,path.join(root,'aborted-'+job.id+'.lock'),job.id);}catch{}
    }
    throw e;
  } finally {await gate.release();}
}
