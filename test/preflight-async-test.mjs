// Preflight responsiveness (v0.8.4): lightweight in-process checks complete in
// milliseconds without worker threads or background queues, coalesce identical
// in-flight calls, and never block the host event loop for any meaningful span.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { runPreflight, runPreflightCore, disposePreflight, __internals } from '../lib/preflight.js';

if (!process.env.DSH_PACKER_TEST_ROOT) throw Error('Explicit isolated test root required');
const SCAN = createRequire(import.meta.url)('../assets/backup-scan.cjs');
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
const exitListeners = process.listenerCount('exit');

let fullScanCalls = 0;
const originalInventory = SCAN.inventory;
SCAN.inventory = () => { fullScanCalls += 1; throw new Error('UNEXPECTED_FULL_SCAN'); };

// 1. Fast direct result matching core implementation, no worker or exit listener.
const core = runPreflightCore(options);
const started = performance.now();
const bg = await runPreflight(options);
const durationMs = Math.round((performance.now() - started) * 100) / 100;
assert.equal(bg.ok, true, JSON.stringify(bg.blocking));
assert.equal(bg.readOnly, true);
assert.equal(bg.estimate.sessions, 1);
assert.equal(bg.estimate.files, null);
assert.equal(bg.estimate.bytes, null);
assert.deepEqual(bg.estimate, core.estimate);
assert.deepEqual(bg.categories, core.categories);
assert.deepEqual(bg.checks, core.checks);
assert.deepEqual(bg.warnings, core.warnings);
assert.deepEqual(bg.blocking, core.blocking);
assert.equal(bg.target, target);
assert.equal(fs.existsSync(target), false);
assert.deepEqual(fingerprint(root), before);
assert.ok(durationMs < 1000, `preflight took ${durationMs}ms`);
assert.equal(__internals.pendingCount(), 0);
assert.equal(process.listenerCount('exit'), exitListeners, 'no process exit listeners registered');

// 2. Identical concurrent calls coalesce in-flight; different targets run without a queue backlog.
const otherTarget = path.join(out, 'DSH-Backup-20261222-200001');
const p1 = runPreflight(options);
const p2 = runPreflight(options);
assert.equal(__internals.pendingCount(), 1, 'identical in-flight requests share one job');
const p3 = runPreflight({ ...options, target: otherTarget });
assert.equal(__internals.pendingCount(), 2, 'distinct target tracked immediately without serial worker queue');
const [r1, r2, r3] = await Promise.all([p1, p2, p3]);
assert.equal(r1.ok, true);
assert.equal(r2.ok, true);
assert.equal(r3.ok, true);
assert.equal(r3.target, otherTarget);
assert.deepEqual(r1.estimate, r2.estimate);
assert.equal(__internals.pendingCount(), 0, 'completed jobs release in-flight entries immediately');

// 3. disposePreflight is a safe no-op for queued background work (none exists) and never breaks future calls.
disposePreflight();
assert.equal(__internals.pendingCount(), 0);
const afterDispose = await runPreflight(options);
assert.equal(afterDispose.ok, true);
assert.equal(fullScanCalls, 0, 'no preflight path ever calls formal SCAN.inventory');
assert.deepEqual(fingerprint(root), before, 'all preflight runs remain read-only');

SCAN.inventory = originalInventory;

console.log(JSON.stringify({
  status: 'PASS', durationMs, estimate: bg.estimate, fullScanCalls,
  pendingAfter: __internals.pendingCount(),
}));
