// Preflight worker queue lifecycle: unload cancels queued jobs without starting
// workers, a new lifecycle runs cleanly, and normal coalescing/queueing keeps at
// most one worker active. Isolated fixture only; no real environment access.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { runPreflight, runPreflightCore, disposePreflight, __internals } from '../lib/preflight.js';

if (!process.env.DSH_PACKER_TEST_ROOT) throw Error('Explicit isolated test root required');
const root = fs.mkdtempSync(path.join(process.env.DSH_PACKER_TEST_ROOT, 'preflight-lifecycle-'));
const home = path.join(root, 'home');
const profile = path.join(home, 'profiles', 'desktop');
const out = path.join(root, 'out');
const put = (file, content) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, content); };
const json = (file, value) => put(file, `${JSON.stringify(value, null, 2)}\n`);

json(path.join(profile, 'package.json'), { name: 'dsh-profile-desktop', private: true, dependencies: { 'demo-plugin': '1.0.0' } });
json(path.join(profile, 'node_modules/demo-plugin/package.json'), { name: 'demo-plugin', version: '1.0.0' });
put(path.join(home, 'storages/settings.json'), '{"theme":"plain"}\n');
put(path.join(home, 'sessions/proj/session-1/session.v4.jsonl'), '{"type":"session","id":"session-a","version":4}\n');
put(path.join(home, '.credentials.yaml'), 'token: sk-FAKE-LIFECYCLE-00000000000000000000\n');
for (let d = 0; d < 6; d += 1) {
  for (let f = 0; f < 100; f += 1) {
    put(path.join(home, 'storages', 'bulk', `dir-${d}`, `item-${String(f).padStart(3, '0')}.bin`), 'x'.repeat(64));
  }
}
fs.mkdirSync(out, { recursive: true });

const target = name => path.join(out, name);
const options = name => ({ homeDir: home, profileDir: profile, target: target(name) });
const exitListeners = process.listenerCount('exit');
const waitFor = async (predicate, label, timeoutMs = 15000) => {
  const started = performance.now();
  while (!predicate()) {
    if (performance.now() - started > timeoutMs) throw new Error(`timeout waiting for ${label}`);
    await new Promise(resolve => setTimeout(resolve, 10));
  }
};
const assertCancelled = (result, label) => {
  assert.equal(result.ok, false, `${label}: ok must be false`);
  assert.equal(result.readOnly, true, `${label}: cancelled result stays read-only`);
  assert.ok(result.blocking.some(item => item.code === 'PREFLIGHT_CANCELLED'), `${label}: expected PREFLIGHT_CANCELLED, got ${JSON.stringify(result.blocking)}`);
  assert.equal(result.estimate.known, false, `${label}: estimate unknown`);
  assert.ok(result.checks.some(item => item.id === 'scan' && item.status === 'error'), `${label}: scan check error`);
};
const assertIdle = label => {
  assert.equal(__internals.activeWorkerCount(), 0, `${label}: no active worker`);
  assert.equal(__internals.pendingCount(), 0, `${label}: no pending preflight`);
  assert.equal(__internals.queuedCount(), 0, `${label}: queue empty`);
  assert.equal(process.listenerCount('exit'), exitListeners, `${label}: exit listeners released`);
};

// ---------- Scenario A: unload with a running worker and a queued request ----------
const aOptions = options('DSH-Backup-20261222-220000');
const bOptions = options('DSH-Backup-20261222-220001');
const aPromise = runPreflight(aOptions);
await waitFor(() => __internals.activeWorkerCount() === 1, 'A worker start');
assert.equal(process.listenerCount('exit'), exitListeners + 1, 'A registers one exit listener');
const startsBeforeB = __internals.workerStarts();
const bPromise = runPreflight(bOptions);
assert.equal(__internals.activeWorkerCount(), 1, 'only A runs');
assert.equal(__internals.queuedCount(), 1, 'B is queued');
assert.equal(__internals.pendingCount(), 2, 'A and B are both pending');
assert.equal(__internals.workerStarts(), startsBeforeB, 'B has not created a worker');

disposePreflight();
assert.equal(__internals.activeWorkerCount(), 0, 'A worker terminated by dispose');
assert.equal(__internals.queuedCount(), 0, 'queue cleared by dispose');
assert.equal(__internals.pendingCount(), 0, 'pending map cleared by dispose');
assert.equal(process.listenerCount('exit'), exitListeners, 'exit listener removed on dispose');
const aResult = await aPromise;
const bResult = await bPromise;
assertCancelled(aResult, 'A');
assertCancelled(bResult, 'B');
assert.equal(__internals.workerStarts(), startsBeforeB, 'B never created a worker after unload');
assertIdle('Scenario A');

// ---------- Scenario B: new lifecycle after unload ----------
// Same options as the cancelled queued B prove old pending/merge records do not leak.
const cPromise = runPreflight(bOptions);
await waitFor(() => __internals.activeWorkerCount() === 1, 'C worker start');
const cResult = await cPromise;
assert.equal(cResult.ok, true, `C should succeed: ${JSON.stringify(cResult.blocking)}`);
assert.equal(cResult.target, bOptions.target);
assert.equal(cResult.estimate.known, true);
assert.ok(cResult.estimate.files >= 600, `C scans fixture files, got ${cResult.estimate.files}`);
const core = await runPreflightCore(bOptions);
assert.deepEqual(cResult.estimate, core.estimate, 'C estimate matches in-process core');
assert.deepEqual(cResult.categories, core.categories, 'C categories match in-process core');
assert.deepEqual(cResult.checks, core.checks, 'C checks match in-process core');
assert.deepEqual(cResult.warnings, core.warnings, 'C warnings match in-process core');
assert.deepEqual(cResult.blocking, core.blocking, 'C blocking matches in-process core');
assert.equal(fs.existsSync(bOptions.target), false, 'C did not create the backup folder');
assertIdle('Scenario B');

// ---------- Scenario C: normal scheduling (coalesce + queue + one worker max) ----------
const c1 = options('DSH-Backup-20261222-220010');
const c2 = options('DSH-Backup-20261222-220011');
const startsBefore = __internals.workerStarts();
const p1 = runPreflight(c1);
const p1dup = runPreflight(c1);
assert.equal(__internals.pendingCount(), 1, 'identical requests coalesce');
assert.equal(__internals.queuedCount(), 0, 'first request started immediately');
const p2 = runPreflight(c2);
assert.equal(__internals.pendingCount(), 2, 'different request queued separately');
assert.equal(__internals.queuedCount(), 1, 'second request is waiting');
let maxActive = __internals.activeWorkerCount();
const sampler = setInterval(() => {
  maxActive = Math.max(maxActive, __internals.activeWorkerCount());
}, 10);
try {
  // While the first request is still running, only one worker may exist.
  await new Promise(resolve => setTimeout(resolve, 150));
  assert.equal(__internals.workerStarts() - startsBefore, 1, 'queued request has not started while A runs');
  assert.equal(__internals.queuedCount(), 1, 'second request still waiting while first scans');
  assert.equal(__internals.activeWorkerCount(), 1, 'only one scan worker active');
  const [r1, r1dup, r2] = await Promise.all([p1, p1dup, p2]);
  assert.equal(r1.ok, true, `normal first request ok: ${JSON.stringify(r1.blocking)}`);
  assert.equal(r1dup.ok, true, 'coalesced request ok');
  assert.equal(r2.ok, true, `queued request ok: ${JSON.stringify(r2.blocking)}`);
  assert.equal(r1.target, c1.target);
  assert.equal(r1dup.target, c1.target);
  assert.equal(r2.target, c2.target);
  assert.deepEqual(r1.estimate, r1dup.estimate, 'coalesced request shares the result');
  assert.equal(__internals.workerStarts() - startsBefore, 2, 'exactly two workers for two distinct requests');
  assert.ok(maxActive <= 1, `max concurrent workers was ${maxActive}`);
} finally {
  clearInterval(sampler);
}
assertIdle('Scenario C');

console.log(JSON.stringify({
  status: 'PASS',
  scenarios: {
    A_unloadWithQueued: { activeTerminated: true, queuedCancelled: true, queuedWorkerStarts: 0 },
    B_newLifecycle: { ok: cResult.ok, files: cResult.estimate.files },
    C_normalScheduling: { coalesced: true, sequential: true, maxConcurrentWorkers: maxActive, workersStarted: 2 },
  },
  checks: 34,
}));
