// v0.8.5 slow-storage reliability regressions. All scenarios run against
// isolated fixture Home/Profile/target and a per-scenario sandbox copy of the
// plugin with an isolated hard-linked node.exe runtime path, so real DSH and the
// real profile are never involved. Fault delays/timeout budgets are injected
// only into the sandbox copies or bounded optional job budgets.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { prepareGuard } from '../lib/task-guard.js';
import { readUiOverview } from '../lib/ui-overview.js';

if (!process.env.DSH_PACKER_TEST_ROOT) throw Error('Explicit isolated test root required');
const require = createRequire(import.meta.url);
const SCAN = require('../assets/backup-scan.cjs');
const repo = path.resolve(import.meta.dirname, '..');
const ps = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe');
const suiteRoot = fs.mkdtempSync(path.join(process.env.DSH_PACKER_TEST_ROOT, 'v085-slow-'));
const sleep = ms => new Promise(r => setTimeout(r, ms));

const ticksScript = path.join(suiteRoot, 'get-ticks.ps1');
fs.writeFileSync(ticksScript, 'param([int]$TargetPid)\n[Diagnostics.Process]::GetProcessById($TargetPid).StartTime.ToUniversalTime().Ticks.ToString()\n', 'utf8');
function ticksFor(pid) {
  const r = spawnSync(ps, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', ticksScript, '-TargetPid', String(pid)], { encoding: 'utf8', windowsHide: true, timeout: 30000 });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
}

function put(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

function copyTreePlain(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name), d = path.join(dst, entry.name);
    if (entry.isDirectory()) copyTreePlain(s, d);
    else if (entry.isFile()) fs.copyFileSync(s, d);
  }
}

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function verifyPublishedTree(target) {
  const lines = fs.readFileSync(path.join(target, 'checksums.sha256'), 'utf8').trimEnd().split('\n');
  assert.ok(lines.length > 0);
  for (const line of lines) {
    const [hash, rel] = line.split('  ', 2);
    assert.equal(sha256(path.join(target, rel)), hash, `checksum mismatch for ${rel}`);
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(target, 'manifest.json'), 'utf8'));
  assert.equal(manifest.verification.verified, true);
  return lines.length;
}

// 1. Non-intrusive scan progress callback: monotonic, exact final count, zero
// effect on inventory results or coverage.
{
  const base = path.join(suiteRoot, 'scan-unit');
  const home = path.join(base, 'home'), profile = path.join(home, 'profiles', 'desktop');
  put(path.join(profile, 'package.json'), JSON.stringify({ name: 'dsh-profile-desktop', private: true, dependencies: {} }));
  for (let i = 0; i < 1250; i += 1) put(path.join(home, 'storages', 'bulk', `d${i % 25}`, `item-${i}.txt`), `payload ${i}\n`);
  const plain = await SCAN.inventory({ homeDir: home, profileDir: profile });
  const ticks = [];
  const observed = await SCAN.inventory({ homeDir: home, profileDir: profile, onScanProgress: p => ticks.push(p.files) });
  assert.ok(ticks.length >= 2, `expected periodic scan progress callbacks, got ${ticks.length}`);
  assert.ok(ticks.every((v, i) => i === 0 || v > ticks[i - 1]), 'scan progress files are strictly increasing');
  assert.equal(ticks.at(-1), observed.files.length, 'final scan progress equals full file count');
  assert.deepEqual(observed.files.map(f => f.path), plain.files.map(f => f.path), 'progress callback never alters inventory membership or order');
  console.log(`[1/7] scan progress callback PASS (${observed.files.length} files, ${ticks.length} ticks)`);
}

const harnessPid = process.pid;
const harnessBorn = ticksFor(harnessPid);

async function runCoordinatorScenario(name, opts) {
  const tStart = Date.now();
  const root = path.join(suiteRoot, name);
  const home = path.join(root, 'home'), profile = path.join(home, 'profiles', 'desktop');
  const out = path.join(root, 'out'), target = path.join(out, opts.targetName || 'DSH-Backup-slow');
  const taskId = crypto.randomBytes(16).toString('hex');
  const rootCold = path.join(home, '.packer-cold'), dir = path.join(rootCold, taskId);
  const runtime = path.join(root, 'runtime-node.exe');
  const plugin = path.join(root, 'plugin');
  fs.mkdirSync(out, { recursive: true });
  fs.mkdirSync(dir, { recursive: true });

  // Isolated runtime executable (hardlink: zero copy, distinct image path so
  // real node.exe processes including the host runner are never matched).
  fs.mkdirSync(root, { recursive: true });
  try { fs.linkSync(process.execPath, runtime); } catch { fs.copyFileSync(process.execPath, runtime); }

  // Minimal valid environment with N real source files and 2 valid sessions.
  put(path.join(profile, 'package.json'), JSON.stringify({ name: 'dsh-profile-desktop', private: true, dependencies: {} }));
  put(path.join(home, 'storages', 'settings.json'), '{"theme":"plain"}\n');
  put(path.join(home, 'sessions', 'proj', 'session-1', 'session.v4.jsonl'), '{"type":"session","id":"session-a","version":4,"cwd":"E:/project"}\n');
  for (let i = 0; i < (opts.sourceFiles || 80); i += 1) {
    put(path.join(home, 'storages', 'bulk', `d${i % 10}`, `item-${String(i).padStart(3, '0')}.txt`), `content-${i}-` + 'x'.repeat(200));
  }

  // Sandbox plugin copy (small files only) with test-only fault injection.
  for (const dirName of ['lib', 'assets', 'vendor']) {
    copyTreePlain(path.join(repo, dirName), path.join(plugin, dirName));
  }
  fs.mkdirSync(path.join(plugin, 'bin'), { recursive: true });
  for (const f of fs.readdirSync(path.join(repo, 'bin'))) {
    if (/\.(ps1|mjs|cs)$/.test(f)) fs.copyFileSync(path.join(repo, 'bin', f), path.join(plugin, 'bin', f));
  }
  fs.copyFileSync(path.join(repo, 'package.json'), path.join(plugin, 'package.json'));

  if (opts.copyDelayMs || opts.verifyDelayMs || opts.stallMs) {
    const fbFile = path.join(plugin, 'lib', 'folder-backup.js');
    let fb = fs.readFileSync(fbFile, 'utf8').replace(/\r\n/g, '\n');
    const anchor = 'let cachedData;';
    assert.ok(fb.includes(anchor));
    fb = fb.replace(anchor, `const __fault = (()=>{try{return JSON.parse(fs.readFileSync(process.env.PACKER_SCENARIO_FAULT,'utf8'))}catch{return {}}})();\nconst __stall = new Int32Array(new SharedArrayBuffer(4));\n` + anchor);
    fb = fb.replace(`    options.onPhase?.('writing');\n`, `    options.onPhase?.('writing');\n    if (__fault.stallMs) Atomics.wait(__stall, 0, 0, __fault.stallMs);\n`);
    fb = fb.replace(`      options.onFile?.(records.length, bytes);\n`,
      `      options.onFile?.(records.length, bytes);\n      if (__fault.copyDelayMs) Atomics.wait(__stall, 0, 0, __fault.copyDelayMs);\n      try { fs.writeFileSync(process.env.PACKER_SCENARIO_DIR + '/copy-count.txt', String(records.length)); } catch {}\n`);
    fb = fb.replace(`      verifiedCount += 1;\n`, `      verifiedCount += 1;\n      if (__fault.verifyDelayMs) Atomics.wait(__stall, 0, 0, __fault.verifyDelayMs);\n`);
    if (opts.copyDelayMs) assert.ok(fb.includes('__fault.copyDelayMs'), 'copyDelayMs injection anchor matched');
    if (opts.stallMs) assert.ok(fb.includes('__fault.stallMs'), 'stallMs injection anchor matched');
    fs.writeFileSync(fbFile, fb);
  }
  if (opts.failProbesUntilCopy !== undefined) {
    const ctFile = path.join(plugin, 'lib', 'cold-task.js');
    let ct = fs.readFileSync(ctFile, 'utf8');
    assert.ok(ct.includes('export function processSnapshot('));
    ct = ct.replace('export function processSnapshot(', 'function processSnapshotReal(') + `
export function processSnapshot(job, excludePids = [], trackedPids = []) {
  try {
    const f = JSON.parse(fs.readFileSync(process.env.PACKER_SCENARIO_FAULT, 'utf8'));
    if (f.failProbesUntilCopy !== undefined) {
      let copied = -1;
      try { copied = Number(fs.readFileSync(process.env.PACKER_SCENARIO_DIR + '/copy-count.txt', 'utf8')) || 0; } catch {}
      if (copied >= 0 && copied < f.failProbesUntilCopy) {
        try { fs.appendFileSync(process.env.PACKER_SCENARIO_DIR + '/probe-failures.log', JSON.stringify({ at: Date.now() }) + '\\n'); } catch {}
        fail('WRITER_QUERY_FAILED');
      }
    }
  } catch (e) { if (e && e.code === 'WRITER_QUERY_FAILED') throw e; }
  return processSnapshotReal(job, excludePids, trackedPids);
}
`;
    fs.writeFileSync(ctFile, ct);
  }

  const faultFile = path.join(root, 'fault.json');
  fs.writeFileSync(faultFile, JSON.stringify({
    copyDelayMs: opts.copyDelayMs || 0, verifyDelayMs: opts.verifyDelayMs || 0, stallMs: opts.stallMs || 0,
    ...(opts.failProbesUntilCopy !== undefined ? { failProbesUntilCopy: opts.failProbesUntilCopy } : {}),
  }));

  // Spawn a dummy writer bound to isolated home + isolated runtime exe (job.hostPid).
  const writer = spawn(runtime, ['-e', 'setInterval(()=>{},500)', home], { stdio: 'ignore', windowsHide: true });
  await sleep(600);

  const job = {
    schema: 2, id: taskId, homeDir: home, profileDir: profile, target, runtime,
    dshVersion: '0.4.0-rc.1', hostPid: writer.pid, confirmPrivate: true, confirmExternal: true,
    waitMs: 90000, lockProtocol: 2,
    ...(opts.job || {}),
  };
  fs.writeFileSync(path.join(rootCold, 'active.lock'), taskId, { flag: 'wx' });
  prepareGuard(path.join(dir, 'task.guard'));
  fs.mkdirSync(path.join(dir, 'tmp'));
  fs.writeFileSync(path.join(dir, 'job.json'), JSON.stringify(job));
  fs.writeFileSync(path.join(dir, 'ui-owner.json'), JSON.stringify({ pid: harnessPid, born: harnessBorn }));

  const coord = spawn(runtime, ['--expose-internals', path.join(plugin, 'bin', 'cold-backup.mjs'), '--task', dir], {
    env: {
      ...process.env,
      DSH_COLD_UI_PID: String(harnessPid),
      PACKER_SCENARIO_FAULT: faultFile,
      PACKER_SCENARIO_DIR: root,
      TEMP: path.join(dir, 'tmp'), TMP: path.join(dir, 'tmp'),
    },
    stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
  let stderr = '';
  coord.stderr.on('data', d => { stderr += d.toString(); });

  // Headless lease helper standing in for the assistant UI's lease step.
  let leaseDone = false, cancelledLease = false;
  const leaseLoop = (async () => {
    const reqFile = path.join(dir, 'lease-request.private.json');
    const deadline = Date.now() + 60000;
    while (Date.now() < deadline && !leaseDone) {
      if (fs.existsSync(reqFile)) {
        try {
          const req = JSON.parse(fs.readFileSync(reqFile, 'utf8'));
          const total = req.files.length;
          const writeProg = (stage, opened) => {
            try { fs.writeFileSync(path.join(dir, 'lease-progress.json'), JSON.stringify({ id: taskId, stage, opened, total, at: Date.now() })); } catch {}
          };
          writeProg('loading', 0);
          if (opts.leaseMode === 'cancel') {
            for (let step = 1; step <= 4; step += 1) {
              writeProg('opening', Math.floor(total * step / 8));
              await sleep(150);
            }
            // User requests cancel: UI writes cancel, then disposes handles and
            // writes lease-failed.json in catch. Both end up present together.
            fs.writeFileSync(path.join(dir, 'cancel'), '');
            cancelledLease = true;
            fs.writeFileSync(path.join(dir, 'lease-failed.json'), '{}');
            return;
          }
          if (opts.leaseMode === 'slow') {
            const steps = 50; // ~6s of steady progress across chunks
            for (let step = 1; step <= steps; step += 1) {
              if (fs.existsSync(path.join(dir, 'cancel'))) return;
              writeProg('opening', Math.floor(total * step / steps));
              await sleep(110);
            }
          } else {
            writeProg('opening', total);
          }
          writeProg('ready', total);
          fs.writeFileSync(path.join(dir, 'lease-ready.json'), JSON.stringify({ id: taskId, uiPid: harnessPid, files: total }));
          leaseDone = true;
        } catch { /* partial read; retry next tick */ }
      }
      await sleep(60);
    }
  })();

  // Simulate user quitting DSH: write exit-confirmed and stop our dummy writer once waiting status is live.
  const flowControl = (async () => {
    const statusPath = path.join(dir, 'status.json');
    const deadline = Date.now() + 30000;
    while (Date.now() < deadline) {
      if (fs.existsSync(statusPath)) {
        try {
          const s = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
          if (s.id === taskId && s.phase === 'waiting') break;
        } catch {}
      }
      await sleep(100);
    }
    // Host startColdTask writes accepted.json after ready handshake; do the same
    // for this headless UI stand-in so coordinator proceeds past handoff.
    fs.writeFileSync(path.join(dir, 'accepted.json'), JSON.stringify({ id: taskId }));
    fs.writeFileSync(path.join(dir, 'exit-confirmed.json'), JSON.stringify({ id: taskId }));
    try { writer.kill(); } catch {}

    if (opts.cancelWhenCopyAt) {
      const cancelDeadline = Date.now() + 60000;
      while (Date.now() < cancelDeadline) {
        let n = 0;
        try { n = Number(fs.readFileSync(path.join(root, 'copy-count.txt'), 'utf8')) || 0; } catch {}
        if (n >= opts.cancelWhenCopyAt) { fs.writeFileSync(path.join(dir, 'cancel'), ''); return; }
        await sleep(50);
      }
    }
  })();

  const exitCode = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      try { coord.kill(); } catch {}
      reject(new Error(`coordinator scenario ${name} timed out after 180s; stderr=${stderr}`));
    }, 180000);
    coord.once('error', error => { clearTimeout(timer); reject(error); });
    coord.once('exit', code => { clearTimeout(timer); resolve(code); });
  });
  leaseDone = true;
  await Promise.all([leaseLoop, flowControl]).catch(() => {});
  if (!fs.existsSync(path.join(dir, 'terminal.json'))) throw new Error(`scenario ${name} left no terminal.json (exit=${exitCode}, stderr=${stderr})`);
  const terminal = JSON.parse(fs.readFileSync(path.join(dir, 'terminal.json'), 'utf8'));
  const eventsText = fs.existsSync(path.join(dir, 'events.ndjson')) ? fs.readFileSync(path.join(dir, 'events.ndjson'), 'utf8') : '';
  const probeFailures = fs.existsSync(path.join(root, 'probe-failures.log')) ? fs.readFileSync(path.join(root, 'probe-failures.log'), 'utf8').trim().split(/\r?\n/).filter(Boolean).length : 0;
  const durationMs = Date.now() - tStart;
  console.log(`[scenario ${name}] exit=${exitCode} phase=${terminal.phase} error=${terminal.error || '-'} durationMs=${durationMs} probeFailures=${probeFailures}`);
  if (opts.mode === 'success') {
    assert.equal(exitCode, 0, `expected exit 0, got ${exitCode}, stderr=${stderr}, events=${eventsText}`);
    assert.equal(terminal.phase, 'success');
    assert.equal(terminal.verified, true);
    assert.equal(terminal.cleanup, true);
    assert.ok(!fs.existsSync(path.join(rootCold, 'active.lock')), 'active.lock retired after slow successful backup');
    assert.equal(fs.readFileSync(path.join(dir, 'released.lock'), 'utf8'), taskId);
    verifyPublishedTree(target);
  } else {
    assert.equal(terminal.phase, 'failed');
    assert.equal(terminal.error, opts.expectedError, `expected ${opts.expectedError}, events=${eventsText}, stderr=${stderr}`);
    assert.equal(exitCode, 1, 'failed backup coordinator exits 1');
    assert.equal(fs.existsSync(target), false, 'failed/cancelled backup must not publish target folder');
    assert.ok(!fs.existsSync(path.join(rootCold, 'active.lock')), 'lock released safely on failure/cancel');
  }
  return { durationMs, terminal, eventsText, probeFailures, target, home, taskId };
}

// 2. Slow I/O across lease, copy and verify: total duration far exceeds the
// inactivity window (and old fixed total cap style), continuous progress completes.
{
  const r = await runCoordinatorScenario('slow-progress', {
    mode: 'success', sourceFiles: 90, leaseMode: 'slow',
    copyDelayMs: 400, verifyDelayMs: 120,
    job: { stallTimeoutMs: 25000, leaseStallTimeoutMs: 5000 },
  });
  assert.ok(r.durationMs > 25000, `scenario should run well past short inactivity windows (${r.durationMs}ms)`);
  assert.ok(Number(fs.readFileSync(path.join(suiteRoot, 'slow-progress', 'copy-count.txt'), 'utf8')) >= 90, 'slow copy injection executed across source files');
  console.log('[2/7] continuous slow I/O completes without false timeout PASS');
}

// 3. Transient probe communication timeouts during slow I/O are tolerated and retried.
{
  const r = await runCoordinatorScenario('probe-deferred', {
    mode: 'success', sourceFiles: 80, copyDelayMs: 300, failProbesUntilCopy: 45,
    job: { stallTimeoutMs: 60000, probeFailureLimit: 4 },
  });
  assert.ok(r.probeFailures >= 1, 'simulated probe timeouts actually occurred');
  assert.ok(r.eventsText.includes('writer-query-deferred'), `expected deferred probe diagnostics, got ${r.eventsText}`);
  console.log('[3/7] transient probe communication timeouts tolerated PASS');
}

// 4. Genuine prolonged stall (zero progress) still triggers BACKUP_TIMEOUT and safe cleanup.
{
  const r = await runCoordinatorScenario('genuine-stall', {
    mode: 'failed', expectedError: 'BACKUP_TIMEOUT', sourceFiles: 40,
    stallMs: 60000, job: { stallTimeoutMs: 3000 },
  });
  assert.ok(r.durationMs < 60000, `stall should be caught in seconds, took ${r.durationMs}ms`);
  assert.equal(fs.readdirSync(path.join(r.terminal.target, '..')).some(n => n === path.basename(r.terminal.target)), false);
  console.log('[4/7] genuine stall still times out and releases lock PASS');
}

// 5. Persistent inability to query writers exhausts bounded retry budget and fails safe.
{
  const r = await runCoordinatorScenario('probe-persistent-fail', {
    mode: 'failed', expectedError: 'WRITER_QUERY_FAILED', sourceFiles: 80, copyDelayMs: 320,
    failProbesUntilCopy: 999999, job: { stallTimeoutMs: 60000, probeFailureLimit: 3 },
  });
  assert.ok(r.probeFailures >= 3, `expected >=3 failed probes, saw ${r.probeFailures}`);
  console.log('[5/7] persistent unproven writer state fails safe PASS');
}

// 6. Cancel during slow lease acquisition reports BACKUP_ABORTED (not SOURCE_NOT_QUIESCENT).
{
  const r = await runCoordinatorScenario('cancel-in-lease', {
    mode: 'failed', expectedError: 'BACKUP_ABORTED', sourceFiles: 60, leaseMode: 'cancel',
  });
  const overview = readUiOverview(r.home);
  assert.equal(overview.state, 'no-lock', 'cancelled lease task holds no active lock');
  assert.ok(overview.history.some(h => h.id === r.taskId && h.result?.outcome === 'cancelled'), 'UI overview projects cancelled outcome');
  console.log('[6/7] cancellation during lease classified as BACKUP_ABORTED PASS');
}

// 7. Cancel during slow copy aborts promptly, never publishes and releases lock.
{
  const r = await runCoordinatorScenario('cancel-in-copy', {
    mode: 'failed', expectedError: 'BACKUP_ABORTED', sourceFiles: 120, copyDelayMs: 120, cancelWhenCopyAt: 15,
  });
  const overview = readUiOverview(r.home);
  assert.equal(overview.state, 'no-lock', 'cancelled copy task holds no active lock');
  assert.ok(overview.history.some(h => h.id === r.taskId && h.result?.outcome === 'cancelled'), 'UI overview projects cancelled outcome');
  console.log('[7/7] cancellation during slow copy clean and safe PASS');
}

console.log(JSON.stringify({ status: 'PASS', suiteRoot, checks: 7 }));
