import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { holdGuard, operationGuard } from '../lib/task-guard.js';
import { pruneRetiredTasks, startColdRetention } from '../lib/cold-retention.js';
import { readUiOverview } from '../lib/ui-overview.js';

assert(process.env.DSH_PACKER_TEST_ROOT, 'Set an isolated test directory');
const testRoot = process.env.DSH_PACKER_TEST_ROOT;
const day = 86_400_000, now = Date.now(), gonePid = 2147483647;
const json = (dir, name, record) => fs.writeFileSync(path.join(dir, name), JSON.stringify(record));

function makeTask(home, root, target, age, makeChanges = () => {}, phase = 'failed', outcome = null) {
  const id = crypto.randomBytes(16).toString('hex'), dir = path.join(root, id), at = now - age * day;
  fs.mkdirSync(dir);
  json(dir, 'job.json', { id, schema:1, lockProtocol:2, confirmPrivate:true, homeDir:home, target });
  const terminal = { id, target, phase, at, ...(phase==='success' ? {verified:true,cleanup:true,sha256:'a'.repeat(64)} : {error:'BACKUP_ABORTED'}) };
  for (const name of ['terminal.json','status.json']) json(dir, name, terminal);
  if (phase==='success') json(dir, 'committed.json', { id, path:target, verified:true, sha256:terminal.sha256 });
  for (const name of ['ui-owner.json','coordinator-owner.json']) json(dir, name, { pid:gonePid, born:'639000000000000000' });
  for (const [name, value] of [['released.lock',id],['task.guard',''],['runtime.stdout.log','synthetic trace']]) fs.writeFileSync(path.join(dir,name),value);
  fs.mkdirSync(path.join(dir,'tmp'));
  if (outcome) json(dir, 'ui-result.json', { id, outcome, phase, completedAt:at, workerExited:true, sourceLeasesReleased:true, target });
  makeChanges(dir, id, terminal);
  for (const name of fs.readdirSync(dir)) fs.lutimesSync(path.join(dir,name), new Date(at), new Date(at));
  return { id, dir };
}

// ---------------------------------------------------------------------------
// 1. Safety vetoes: isolated home with the original full set of protected
//    fixtures, so the five-record cap never masks a broken safety check.
// ---------------------------------------------------------------------------
const home = path.resolve(fs.mkdtempSync(path.join(testRoot, 'retention-')));
const root = path.join(home, '.packer-cold');
fs.mkdirSync(root);
const zip = path.join(home, 'kept.zip');
fs.writeFileSync(zip, 'synthetic archive sentinel');
const task = (age, makeChanges = () => {}, phase = 'failed') => makeTask(home, root, zip, age, makeChanges, phase);

// The three newest clean fixtures stay within the top five; oldClean and
// unavailable are strictly older than every protected fixture so the count
// boundary is deterministic across random task IDs.
const recent = task(1), boundary = task(2), expired = task(3, undefined, 'success');
const oldClean = task(12, undefined, 'success');
const interrupted = task(11, (dir,id) => json(dir,'recovered.json',{id,phase:'interrupted'}));
const incompleteBackup = task(11, (dir,id) => json(dir,'lease-request.private.json',{id,files:[]}));
const missing = task(11, dir => fs.unlinkSync(path.join(dir,'released.lock')));
const corrupt = task(11, dir => fs.writeFileSync(path.join(dir,'terminal.json'),'{'));
const wrong = task(11, dir => fs.writeFileSync(path.join(dir,'released.lock'),'b'.repeat(32)));
const wrongType = task(11, (dir,_id,t) => json(dir,'terminal.json',{...t,id:true}));
const unknown = task(11, dir => fs.writeFileSync(path.join(dir,'partial.zip'),'unresolved'));
const occupied = task(11, dir => fs.writeFileSync(path.join(dir,'tmp','unproven.txt'),'retain'));
const linked = task(11, dir => fs.symlinkSync(home,path.join(dir,'link'),'junction'));
const linkedTmp = task(11, dir => {
  fs.rmdirSync(path.join(dir,'tmp')); fs.symlinkSync(home,path.join(dir,'tmp'),'junction');
});
const hardlink = task(11, dir => {
  fs.unlinkSync(path.join(dir,'runtime.stdout.log')); fs.linkSync(zip,path.join(dir,'runtime.stdout.log'));
});
const unavailable = task(13, dir => fs.chmodSync(path.join(dir,'runtime.stdout.log'),0o444));
const active = task(14);
const malformedSeal = task(11, dir => fs.writeFileSync(path.join(dir,'retention-v1.json'),'{'));
const liveRecord = task(11, (dir,id,t) => json(dir,'ui-result.json',{id,phase:t.phase,outcome:'unknown'}));
const outputProtected = [interrupted,incompleteBackup,missing,corrupt,wrong,wrongType,unknown,occupied,linked,linkedTmp,hardlink,malformedSeal,liveRecord];

fs.writeFileSync(path.join(root,'active.lock'),active.id);
assert.equal(await pruneRetiredTasks(home,now),0);
fs.unlinkSync(path.join(root,'active.lock'));
const op = await operationGuard(root);
try { assert.equal(await pruneRetiredTasks(home,now),0); }
finally { await op.release(); }
const lease = await holdGuard(path.join(active.dir,'task.guard'));
try {
  assert.equal(await pruneRetiredTasks(home,now),1);
  for (const t of [recent,boundary,expired,active,unavailable,...outputProtected]) assert(fs.existsSync(t.dir),t.id);
  assert(!fs.existsSync(oldClean.dir),oldClean.id);
  assert.equal(await pruneRetiredTasks(home,now),0);
} finally { await lease.release(); }

// Unlock a previously denied file without changing its retained age.
const readOnlyFile = path.join(unavailable.dir,'runtime.stdout.log');
fs.chmodSync(readOnlyFile,0o666);
fs.utimesSync(readOnlyFile,new Date(now-13*day),new Date(now-13*day));
const run = `import {pruneRetiredTasks} from ${JSON.stringify(new URL('../lib/cold-retention.js',import.meta.url).href)};console.log(await pruneRetiredTasks(${JSON.stringify(home)},${now+day}));`;
const restarted = spawn(process.execPath,['--input-type=module','-e',run],{windowsHide:true,stdio:['ignore','pipe','inherit']});
let count=''; restarted.stdout.on('data',chunk=>count+=chunk);
assert.equal((await once(restarted,'exit'))[0],0);
assert.equal(Number(count),2);
for (const t of [unavailable,active]) assert(!fs.existsSync(t.dir),t.id);
for (const t of [recent,boundary,expired,...outputProtected]) assert(fs.existsSync(t.dir),t.id);
assert.equal(fs.readFileSync(zip,'utf8'),'synthetic archive sentinel');
assert(!readUiOverview(home).history.some(t=>[oldClean.id,unavailable.id].includes(t.id)));

const outside = fs.mkdtempSync(path.join(testRoot,'retention-linked-home-'));
fs.symlinkSync(root,path.join(outside,'.packer-cold'),'junction');
assert.equal(await pruneRetiredTasks(outside,now+day),0);
assert(fs.existsSync(wrong.dir));

const originalSetInterval=globalThis.setInterval, originalClearInterval=globalThis.clearInterval;
const startup=task(15), timer={unref(){return this;}};
let tick,cleared=false,stop;
try {
  globalThis.setInterval=(callback,ms)=>{assert.equal(ms,day);tick=callback;return timer;};
  globalThis.clearInterval=value=>{assert.equal(value,timer);cleared=true;};
  stop=startColdRetention(home);
  for(let i=0;i<100&&fs.existsSync(startup.dir);i++)await sleep(50);
  assert(!fs.existsSync(startup.dir),'startup must check once');
  const daily=task(16);
  // The directory may disappear before the startup bridge has released its lock.
  for(let i=0;i<20&&fs.existsSync(daily.dir);i++){await tick();await sleep(50);}
  assert(!fs.existsSync(daily.dir),'daily check must prune expired tasks');
  stop();assert(cleared);
  const afterStop=task(17);await tick();assert(fs.existsSync(afterStop.dir));
} finally {if(!cleared)stop?.();globalThis.setInterval=originalSetInterval;globalThis.clearInterval=originalClearInterval;}

// ---------------------------------------------------------------------------
// 2. v0.8.2 five-record policy: folder + legacy ZIP targets, mixed outcomes,
//    ages beyond ten days, UI cap, and byte-for-byte backup folder protection.
// ---------------------------------------------------------------------------
const policyHome = path.resolve(fs.mkdtempSync(path.join(testRoot, 'retention-policy-')));
const policyRoot = path.join(policyHome, '.packer-cold');
fs.mkdirSync(policyRoot);
fs.writeFileSync(path.join(policyRoot, 'operation.guard'), '');
const backup = path.join(policyHome, 'DSH-Backup-folder');
fs.mkdirSync(backup);
fs.writeFileSync(path.join(backup, 'sentinel.txt'), 'actual backup file');
const legacyZip = path.join(policyHome, 'legacy.zip');
fs.writeFileSync(legacyZip, 'synthetic legacy archive sentinel');
const fingerprint = target => {
  const base = path.basename(target);
  const rows = fs.statSync(target).isFile()
    ? [[base, target]]
    : fs.readdirSync(target, { recursive: true }).sort().map(name => [name, path.join(target, name)]);
  return rows.map(([name, file]) => {
    const s = fs.statSync(file);
    return [name, s.size, s.isFile() ? crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') : null];
  });
};
const backupBefore = fingerprint(backup), legacyBefore = fingerprint(legacyZip);
const policyTask = (age, phase = 'failed', outcome = null, target = backup) =>
  makeTask(policyHome, policyRoot, target, age, () => {}, phase, outcome);

// Fewer than five: all retained, even though every record is older than ten days.
const four = [
  policyTask(20, 'success', 'success'),
  policyTask(18, 'failed', 'failed'),
  policyTask(15, 'failed', 'cancelled'),
  policyTask(12, 'success', 'success'),
];
assert.equal(await pruneRetiredTasks(policyHome, now), 0, 'fewer than five records must not be evicted');
assert.equal(fs.readdirSync(policyRoot).filter(n => /^[a-f0-9]{32}$/.test(n)).length, 4);

// Exactly five: no count eviction, and the ten-day expiry must not touch them.
const fifth = policyTask(11, 'failed', 'cancelled');
assert.equal(await pruneRetiredTasks(policyHome, now), 0, 'exactly five records must not be evicted');
assert.equal(readUiOverview(policyHome).history.length, 5, 'UI shows at most five records');

// More than five: oldest evicted regardless of age or outcome; legacy ZIP target
// and folder target are both handled by the same guarded cleanup.
const older = [
  policyTask(22, 'failed', 'cancelled'),
  policyTask(25, 'failed', 'failed'),
  policyTask(30, 'success', 'success'),
  policyTask(26, 'success', 'success', legacyZip),
];
assert.equal(await pruneRetiredTasks(policyHome, now), 4, 'four records beyond the newest five must be evicted');
const persisted = new Set(fs.readdirSync(policyRoot).filter(n => /^[a-f0-9]{32}$/.test(n)));
const keptIds = [...four, fifth].map(t => t.id);
assert.equal(persisted.size, 5, 'exactly five persisted records remain');
for (const id of keptIds) assert(persisted.has(id), `newest record ${id} must remain despite being over ten days old`);
for (const t of older) assert(!persisted.has(t.id), `oldest record ${t.id} must be evicted`);
assert.equal(readUiOverview(policyHome).history.length, 5, 'UI history reflects the five newest records');
assert.deepEqual(readUiOverview(policyHome).history.map(t => t.id).sort(), keptIds.sort());
assert.deepEqual(fingerprint(backup), backupBefore, 'actual backup folder must be untouched');
assert.deepEqual(fingerprint(legacyZip), legacyBefore, 'legacy archive must be untouched');
assert.equal(await pruneRetiredTasks(policyHome, now), 0, 'converged state is stable');

console.log('PASS: startup/24h/dispose, restart, active lock, competing sweep, task lease, interrupted/corrupt/mismatched state, read-only failure and retry, junctions, hard links, ZIP protection and refreshed history; v0.8.2 five-record cap (<5/=5/>5, >10 days, mixed outcomes, folder/legacy targets, UI cap, backup files untouched)');
