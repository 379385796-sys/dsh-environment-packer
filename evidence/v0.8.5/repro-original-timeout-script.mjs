// Scaled-time reproduction of the original fixed wall-clock timeout defect.
// Budget 30min is scaled to 15s so both arms run in ~1min instead of >60min.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const repo = 'E:/AGENT工作区/dsh-packer-v085-dev';
const baseRoot = 'E:/AGENT工作区/_packer-v085-review/repro';
fs.mkdirSync(baseRoot, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ps = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe');
const require = createRequire(import.meta.url);

const ticksScript = path.join(baseRoot, 'ticks.ps1');
fs.writeFileSync(ticksScript, 'param([int]$TargetPid)\n[Diagnostics.Process]::GetProcessById($TargetPid).StartTime.ToUniversalTime().Ticks.ToString()\n');
const harnessBorn = spawnSync(ps, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', ticksScript, '-TargetPid', String(process.pid)], { encoding: 'utf8' }).stdout.trim();

function copyTree(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name), d = path.join(dst, e.name);
    if (e.isDirectory()) copyTree(s, d); else if (e.isFile()) fs.copyFileSync(s, d);
  }
}
function gitShow(refFile) { return execFileSync('git', ['-C', repo, 'show', refFile], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }); }

async function runArm(label, useV084) {
  const root = path.join(baseRoot, label);
  const home = path.join(root, 'home'), profile = path.join(home, 'profiles', 'desktop');
  const out = path.join(root, 'out'), target = path.join(out, 'DSH-Backup-repro');
  const taskId = crypto.randomBytes(16).toString('hex');
  const rootCold = path.join(home, '.packer-cold'), dir = path.join(rootCold, taskId);
  const plugin = path.join(root, 'plugin');
  const runtime = path.join(root, 'runtime-node.exe');
  fs.mkdirSync(out, { recursive: true }); fs.mkdirSync(dir, { recursive: true });
  try { fs.linkSync(process.execPath, runtime); } catch { fs.copyFileSync(process.execPath, runtime); }
  for (const d of ['lib', 'assets', 'vendor']) copyTree(path.join(repo, d), path.join(plugin, d));
  fs.mkdirSync(path.join(plugin, 'bin'), { recursive: true });
  for (const f of fs.readdirSync(path.join(repo, 'bin'))) {
    if (/\.(ps1|mjs|cs)$/.test(f)) fs.copyFileSync(path.join(repo, 'bin', f), path.join(plugin, 'bin', f));
  }
  fs.copyFileSync(path.join(repo, 'package.json'), path.join(plugin, 'package.json'));
  if (useV084) {
    // Authentic v0.8.4 runtime modules (minus fault injection), scaled ONLY in fixed total timer.
    for (const f of ['lib/cold-task.js', 'lib/task-guard.js', 'bin/cold-backup.mjs']) {
      fs.writeFileSync(path.join(plugin, f), gitShow(`v0.8.4:${f}`), 'utf8');
    }
    const cbPath = path.join(plugin, 'bin', 'cold-backup.mjs');
    let cb = fs.readFileSync(cbPath, 'utf8');
    const oldTimer = '},30*60*1000);';
    assert.ok(cb.includes(oldTimer), 'v0.8.4 fixed 30min timer anchor found');
    cb = cb.replace(oldTimer, '},15000);'); // 30min -> 15s scaled wall-clock cap
    fs.writeFileSync(cbPath, cb, 'utf8');
  } else {
    // v0.8.5 candidate with identical 15s inactivity budget on Worker stall watchdog.
  }
  // Slow-copy fault injection in sandbox folder-backup.js (continuous per-file progress).
  const fbFile = path.join(plugin, 'lib', 'folder-backup.js');
  let fb = fs.readFileSync(fbFile, 'utf8').replace(/\r\n/g, '\n');
  fb = fb.replace("      options.onFile?.(records.length, bytes);", "      options.onFile?.(records.length, bytes);\n      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,260);");
  fs.writeFileSync(fbFile, fb, 'utf8');

  fs.mkdirSync(profile, { recursive: true });
  fs.writeFileSync(path.join(profile, 'package.json'), JSON.stringify({ name: 'dsh-profile-desktop', private: true, dependencies: {} }));
  fs.mkdirSync(path.dirname(path.join(home, 'storages', 'x')), { recursive: true });
  fs.writeFileSync(path.join(home, 'storages', 'settings.json'), '{"a":1}\n');
  fs.mkdirSync(path.join(home, 'sessions', 'p', 's1'), { recursive: true });
  fs.writeFileSync(path.join(home, 'sessions', 'p', 's1', 'session.v4.jsonl'), '{"type":"session","id":"s1","version":4}\n');
  for (let i = 0; i < 55; i++) {
    const f = path.join(home, 'storages', `d${i % 5}`, `f-${String(i).padStart(3, '0')}.txt`);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, `row-${i}-` + 'y'.repeat(500));
  }

  const writer = spawn(runtime, ['-e', 'setInterval(()=>{},500)', home], { stdio: 'ignore', windowsHide: true });
  await sleep(600);
  const job = {
    schema: 2, id: taskId, homeDir: home, profileDir: profile, target, runtime,
    dshVersion: '0.4.0-rc.1', hostPid: writer.pid, confirmPrivate: true, confirmExternal: true,
    waitMs: 90000, lockProtocol: 2,
    ...(useV084 ? {} : { stallTimeoutMs: 15000, leaseStallTimeoutMs: 15000 }),
  };
  fs.writeFileSync(path.join(rootCold, 'active.lock'), taskId);
  const { prepareGuard } = await import(`file://${repo}/lib/task-guard.js`);
  prepareGuard(path.join(dir, 'task.guard'));
  fs.mkdirSync(path.join(dir, 'tmp'));
  fs.writeFileSync(path.join(dir, 'job.json'), JSON.stringify(job));
  fs.writeFileSync(path.join(dir, 'ui-owner.json'), JSON.stringify({ pid: process.pid, born: harnessBorn }));

  const t0 = Date.now();
  const coord = spawn(runtime, ['--expose-internals', path.join(plugin, 'bin', 'cold-backup.mjs'), '--task', dir], {
    env: { ...process.env, DSH_COLD_UI_PID: String(process.pid), TEMP: path.join(dir, 'tmp'), TMP: path.join(dir, 'tmp') },
    stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
  let stderr = ''; coord.stderr.on('data', d => { stderr += d.toString(); });

  // Track real copy progress (files field in status.json) up to terminal.
  let maxFiles = 0, lastFileIncreaseAt = null;
  const progressWatcher = setInterval(() => {
    try {
      const s = JSON.parse(fs.readFileSync(path.join(dir, 'status.json'), 'utf8'));
      if (typeof s.files === 'number' && s.files > maxFiles) { maxFiles = s.files; lastFileIncreaseAt = Date.now(); }
    } catch {}
  }, 100);

  // Headless UI lease helper (progresses ~5.5s then holds read leases via dummy handles simulation).
  const leaseTask = (async () => {
    try {
    const req = path.join(dir, 'lease-request.private.json');
    const lDeadline = Date.now() + 90000;
    while (!fs.existsSync(req)) {
      if (fs.existsSync(path.join(dir, 'terminal.json')) || Date.now() > lDeadline) return;
      await sleep(100);
    }
    for (let s = 1; s <= 25; s++) {
      fs.writeFileSync(path.join(dir, 'lease-progress.json'), JSON.stringify({ id: taskId, stage: 'opening', opened: s * 2, at: Date.now() }));
      await sleep(150);
    }
    const totalFiles = JSON.parse(fs.readFileSync(req, 'utf8')).files.length;
    fs.writeFileSync(path.join(dir, 'lease-ready.json'), JSON.stringify({ id: taskId, uiPid: process.pid, files: totalFiles }));
    } catch {} 
  })();
  const flowTask = (async () => {
    try {
      const deadline = Date.now() + 60000;
      while (!fs.existsSync(path.join(dir, 'worker-ready.json')) && !fs.existsSync(path.join(dir, 'terminal.json')) && Date.now() < deadline) await sleep(100);
      if (fs.existsSync(path.join(dir, 'terminal.json'))) return;
      await sleep(1000);
      if (fs.existsSync(path.join(dir, 'terminal.json'))) return;
      fs.writeFileSync(path.join(dir, 'accepted.json'), JSON.stringify({ id: taskId }));
      fs.writeFileSync(path.join(dir, 'exit-confirmed.json'), JSON.stringify({ id: taskId }));
      try { writer.kill(); } catch {}
    } catch {}
  })();

  const exitCode = await new Promise(r => { coord.on('exit', r); });
  clearInterval(progressWatcher);
  try { writer.kill(); } catch {}
  await Promise.all([leaseTask, flowTask]);
  const elapsedMs = Date.now() - t0;
  const terminal = JSON.parse(fs.readFileSync(path.join(dir, 'terminal.json'), 'utf8'));
  const events = fs.existsSync(path.join(dir, 'events.ndjson')) ? fs.readFileSync(path.join(dir, 'events.ndjson'), 'utf8').trim().split(/\r?\n/).map(l => JSON.parse(l)) : [];
  return {
    arm: label, useV084, scaledBudgetMs: 15000, exitCode, elapsedMs,
    terminalError: terminal.error || null, terminalPhase: terminal.phase,
    maxFilesObservedInStatus: maxFiles,
    msSinceLastFileIncreaseAtExit: lastFileIncreaseAt ? Date.now() - lastFileIncreaseAt : null,
    stallDiagnostic: events.filter(e => e.event === 'stall-timeout' || e.event === 'failed').map(e => ({ event: e.event, code: e.code, details: e.details || null })),
    stderrTail: stderr.slice(-400),
    writerExitCode: writer.exitCode,
  };
}

// Real field evidence (sanitized projection, read-only).
let fieldEvidence = null;
const coldRoot = 'C:/Users/37938/.dsh/.packer-cold';
if (fs.existsSync(coldRoot)) {
  for (const id of fs.readdirSync(coldRoot).filter(n => /^[a-f0-9]{32}$/.test(n))) {
    const tp = path.join(coldRoot, id, 'terminal.json');
    if (!fs.existsSync(tp)) continue;
    try {
      const t = JSON.parse(fs.readFileSync(tp, 'utf8'));
      if (t.error === 'BACKUP_TIMEOUT') {
        fieldEvidence = { taskIdPrefix: id.slice(0, 8), error: t.error, phase: t.phase, files: t.files, terminalAtIso: new Date(t.at).toISOString() };
      }
    } catch {}
  }
}

const armV084 = await runArm('v084-fixed-cap', true);
console.log(JSON.stringify(armV084));
const armV085 = await runArm('v085-progress-watchdog', false);
console.log(JSON.stringify(armV085));

assert.equal(armV084.exitCode, 1);
assert.equal(armV084.terminalError, 'BACKUP_TIMEOUT');
assert.ok(armV084.elapsedMs < 60000, 'v0.8.4 scaled fixed cap fires near 15s budget despite active work');
assert.ok(armV084.maxFilesObservedInStatus > 0, 'files were actively progressing before v0.8.4 fixed timer fired');
assert.equal(armV085.exitCode, 0);
assert.equal(armV085.terminalPhase, 'success');
assert.ok(armV085.elapsedMs > 15000, 'v0.8.5 ran past the same 15s budget thanks to continuous progress');

const report = {
  mode: 'scaled-time comparison (15s stands in for the fixed 30min total timer; not a 30-minute wall-clock run)',
  realFieldTimeoutEvidence: fieldEvidence,
  armV084, armV085,
  conclusion: 'Under identical continuous slow I/O exceeding 15s, v0.8.4 fixed total wall-clock timer aborts an actively progressing task with BACKUP_TIMEOUT, while v0.8.5 progress-based watchdog completes successfully.',
};
fs.writeFileSync('E:/AGENT工作区/_packer-v085-review/original-timeout-repro.json', JSON.stringify(report, null, 2));
console.log('REPRO PASS');
