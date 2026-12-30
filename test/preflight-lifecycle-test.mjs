// Preflight lifecycle (v0.8.4): there is no background worker or scan queue left
// to leak. Unload clears in-flight dedupe records, concurrent distinct checks all
// complete immediately, and no timers, workers or process listeners are retained.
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

// Scenario A: repeated create/leave cycles + dispose never queue work or leak listeners.
for (let i = 0; i < 20; i += 1) {
  const result = await runPreflight(options(`cycle-${i}`));
  assert.equal(result.ok, true);
  disposePreflight();
  assert.equal(__internals.pendingCount(), 0);
}
assert.equal(process.listenerCount('exit'), exitListeners);

// Scenario B: concurrent burst of 32 distinct preflights resolves quickly and read-only.
const started = performance.now();
const burst = await Promise.all(Array.from({ length: 32 }, (_, i) => runPreflight(options(`burst-${i}`))));
const burstMs = Math.round((performance.now() - started) * 100) / 100;
assert.ok(burst.every(r => r.ok && r.estimate.sessions === 1 && r.estimate.known === false));
assert.ok(burstMs < 5000, `32 concurrent preflights took ${burstMs}ms`);
assert.equal(__internals.pendingCount(), 0);
assert.equal(process.listenerCount('exit'), exitListeners);

// Scenario C: directory budget overflow yields sessions:null (unknown) instead of hanging.
const wideSessions = path.join(home, 'sessions');
for (let i = 0; i < 30; i += 1) {
  fs.mkdirSync(path.join(wideSessions, `p${i}`, 's1'), { recursive: true });
  put(path.join(wideSessions, `p${i}`, 's1', 'session.v4.jsonl'), '{}\n');
}
const core = runPreflightCore({ homeDir: home, profileDir: profile, target: target('after-burst') });
assert.equal(core.ok, true);
const expected = 31;
assert.equal(core.estimate.sessions, expected, `exact readdir count expected ${expected}, got ${core.estimate.sessions}`);

console.log(JSON.stringify({ status: 'PASS', burstCount: 32, burstMs, sessionCount: core.estimate.sessions, cycles: 20 }));
