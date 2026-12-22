// Preflight responsiveness: the scan runs on a worker thread, so the host event
// loop stays responsive, results match the in-process implementation, and
// timeout / cancellation / coalescing release every worker.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { runPreflight, runPreflightCore, disposePreflight, __internals } from '../lib/preflight.js';

if (!process.env.DSH_PACKER_TEST_ROOT) throw Error('Explicit isolated test root required');
const root = fs.mkdtempSync(path.join(process.env.DSH_PACKER_TEST_ROOT, 'preflight-async-'));
const home = path.join(root, 'home');
const profile = path.join(home, 'profiles', 'desktop');
const out = path.join(root, 'out');
const put = (file, content) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, content); };
const json = (file, value) => put(file, `${JSON.stringify(value, null, 2)}\n`);

json(path.join(profile, 'package.json'), { name: 'dsh-profile-desktop', private: true, dependencies: { 'demo-plugin': '1.0.0' } });
json(path.join(profile, 'node_modules/demo-plugin/package.json'), { name: 'demo-plugin', version: '1.0.0' });
put(path.join(home, 'storages/settings.json'), '{"theme":"plain"}\n');
put(path.join(home, 'sessions/proj/session-1/session.v4.jsonl'), '{"type":"session","id":"session-a","version":4}\n');
put(path.join(home, '.credentials.yaml'), 'token: sk-FAKE-ASYNC-00000000000000000000\n');
// Multiple files make each scan long enough to expose an event-loop block.
for (let d = 0; d < 6; d += 1) {
  for (let f = 0; f < 100; f += 1) {
    put(path.join(home, 'storages', 'bulk', `dir-${d}`, `item-${String(f).padStart(3, '0')}.bin`), 'x'.repeat(64));
  }
}
fs.mkdirSync(out, { recursive: true });

const fingerprint = dir => {
  const rows = [];
  const walk = rel => {
    for (const entry of fs.readdirSync(rel ? path.join(dir, rel) : dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const child = rel ? `${rel}/${entry.name}` : entry.name;
      const abs = path.join(dir, child);
      if (entry.isDirectory()) walk(child);
      else if (entry.isFile()) { const s = fs.statSync(abs); rows.push([child, s.size, s.mtimeMs]); }
    }
  };
  walk('');
  return rows;
};

const target = path.join(out, 'DSH-Backup-20261222-200000');
const options = { homeDir: home, profileDir: profile, target };
const before = fingerprint(root);

// Lag sampler: interval callbacks should keep firing while the scan runs.
const measure = async (opts, extra = {}) => {
  let maxLag = 0;
  let last = performance.now();
  const timer = setInterval(() => {
    const now = performance.now();
    maxLag = Math.max(maxLag, now - last - 10);
    last = now;
  }, 10);
  const started = performance.now();
  const pending = runPreflight({ ...opts, ...extra });
  const observedWorkers = [];
  const watcher = extra.watchWorkers
    ? setInterval(() => observedWorkers.push(__internals.activeWorkerCount()), 15)
    : null;
  let result;
  try {
    result = await pending;
  } finally {
    clearInterval(timer);
    if (watcher) clearInterval(watcher);
  }
  const durationMs = Math.round(performance.now() - started);
  return { result, durationMs, maxLag: Math.round(maxLag), observedWorkers };
};

// 1. Background scan keeps the event loop responsive and matches core results.
const core = await runPreflightCore(options);
const bg = await measure(options);
assert.equal(bg.result.ok, true, JSON.stringify(bg.result.blocking));
assert.equal(bg.result.readOnly, true);
assert.ok(bg.result.estimate.files >= 600, `expected the bulk fixture to be scanned, got ${bg.result.estimate.files}`);
assert.deepEqual(bg.result.estimate, core.estimate, 'worker estimate matches in-process scan');
assert.deepEqual(bg.result.categories, core.categories, 'worker categories match in-process scan');
assert.deepEqual(bg.result.checks, core.checks, 'worker checks match in-process scan');
assert.deepEqual(bg.result.warnings, core.warnings, 'worker warnings match in-process scan');
assert.deepEqual(bg.result.blocking, core.blocking, 'worker blocking issues match in-process scan');
assert.equal(bg.result.target, core.target);
assert.equal(fs.existsSync(target), false, 'preflight must not create the backup folder');
assert.deepEqual(fingerprint(root), before, 'worker preflight is read-only');
assert.ok(bg.durationMs > 300, `scan should be long enough to measure, took ${bg.durationMs}ms`);
assert.ok(bg.maxLag < 150, `host event loop blocked for ${bg.maxLag}ms during a ${bg.durationMs}ms scan`);
assert.equal(__internals.activeWorkerCount(), 0, 'worker released after completion');
assert.equal(__internals.pendingCount(), 0);

// 2. Identical requests coalesce; different requests never run in parallel.
const otherTarget = path.join(out, 'DSH-Backup-20261222-200001');
const p1 = runPreflight(options);
const p2 = runPreflight(options);
assert.equal(__internals.pendingCount(), 1, 'identical in-flight preflight requests share one background scan');
const p3 = runPreflight({ ...options, target: otherTarget });
assert.equal(__internals.pendingCount(), 2, 'different target is queued separately, not dropped');
const workerCounts = [];
const watcher = setInterval(() => workerCounts.push(__internals.activeWorkerCount()), 15);
const [r1, r3] = await Promise.all([p1, p3]);
clearInterval(watcher);
assert.equal(r1.ok, true);
assert.equal(r3.ok, true);
assert.equal(r3.target, otherTarget);
assert.ok(Math.max(...workerCounts, 0) <= 1, `at most one scan worker at a time, saw ${JSON.stringify(workerCounts)}`);
assert.equal(__internals.activeWorkerCount(), 0);
assert.equal(__internals.pendingCount(), 0);
assert.deepEqual(fingerprint(root), before, 'coalesced scans remain read-only');

// 3. Timeout returns a structured blocking result and releases the worker.
const timed = await measure(options, { timeoutMs: 1 });
assert.equal(timed.result.ok, false);
assert.equal(timed.result.readOnly, true);
assert.ok(timed.result.blocking.some(item => item.code === 'PREFLIGHT_TIMEOUT'));
assert.equal(timed.result.estimate.known, false);
assert.equal(timed.result.estimate.files, null);
assert.ok(timed.result.checks.some(item => item.id === 'scan' && item.status === 'error'));
assert.equal(__internals.activeWorkerCount(), 0, 'worker released after timeout');
assert.equal(__internals.pendingCount(), 0);
assert.deepEqual(fingerprint(root), before, 'timed-out scan remains read-only');

// 4. Plugin unload / host teardown cancels a running scan cleanly.
const pending = runPreflight(options);
await new Promise(resolve => setTimeout(resolve, 30));
assert.equal(__internals.activeWorkerCount(), 1, 'scan is running before dispose');
disposePreflight();
const cancelled = await pending;
assert.equal(cancelled.ok, false);
assert.ok(cancelled.blocking.some(item => item.code === 'PREFLIGHT_CANCELLED'));
assert.equal(__internals.activeWorkerCount(), 0, 'worker released after dispose');
assert.equal(__internals.pendingCount(), 0);
assert.deepEqual(fingerprint(root), before, 'cancelled scan remains read-only');

console.log(JSON.stringify({
  status: 'PASS', checks: 26,
  scanDurationMs: bg.durationMs, maxEventLoopLagMs: bg.maxLag,
  estimate: bg.result.estimate,
  activeWorkersAfter: __internals.activeWorkerCount(),
}));
