// v0.7.7 real-host chain test in an isolated copy of the DSH 0.3.0-rc.4
// installation. Requires:
//   DSH_PACKER_TEST_APP_ROOT=<copied DSH install root>
//   DSH_PACKER_TEST_TGZ=<built dsh-environment-packer-0.7.7.tgz>
// It never touches the formal C:\Users\...\.dsh environment or its processes.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { createFolderBackup } from '../lib/folder-backup.js';
import { readAsarVersion } from '../lib/collect-version.js';

const require = createRequire(import.meta.url);
const A = require('../assets/backup-data.cjs');
const appRoot = process.env.DSH_PACKER_TEST_APP_ROOT;
const tgz = process.env.DSH_PACKER_TEST_TGZ || path.resolve(import.meta.dirname, '..', 'dist', 'dsh-environment-packer-0.7.7.tgz');
const testRootBase = process.env.DSH_PACKER_TEST_ROOT || os.tmpdir();
if (!appRoot || !fs.existsSync(path.join(appRoot, 'DeepSeek Harness.exe')) || !fs.existsSync(tgz)) {
  console.log(JSON.stringify({ status: 'SKIP', reason: 'DSH_PACKER_TEST_APP_ROOT or DSH_PACKER_TEST_TGZ unavailable' }));
  process.exit(0);
}
const root = fs.mkdtempSync(path.join(testRootBase, 'packer-host-v077-'));
const srcHome = path.join(root, 'src-home');
const dstHome = path.join(root, 'dst-home');
const userHome = path.join(root, 'user');
const tempDir = path.join(root, 'temp');
for (const d of [userHome, tempDir, path.join(userHome, 'AppData', 'Roaming'), path.join(userHome, 'AppData', 'Local')]) fs.mkdirSync(d, { recursive: true });
const exe = path.join(appRoot, 'DeepSeek Harness.exe');
const cli = path.join(appRoot, 'resources', 'app.asar', 'dsh', 'node_modules', '@deepseek-ai', 'dsh-desktop-host', 'lib', 'cli.js');

function envFor(home) {
  return {
    ...process.env,
    ELECTRON_RUN_AS_NODE: '1',
    DSH_HOME: home,
    USERPROFILE: userHome,
    HOME: userHome,
    APPDATA: path.join(userHome, 'AppData', 'Roaming'),
    LOCALAPPDATA: path.join(userHome, 'AppData', 'Local'),
    TEMP: tempDir,
    TMP: tempDir,
  };
}
function runCli(args, home, timeout = 180000) {
  const r = spawnSync(exe, ['--expose-internals', cli, ...args], { encoding: 'utf8', windowsHide: true, timeout, env: envFor(home), maxBuffer: 16 * 1024 * 1024 });
  return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '', error: r.error };
}
function put(file, content) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, content); }
function json(file, value) { put(file, `${JSON.stringify(value, null, 2)}\n`); }
function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => { const port = srv.address().port; srv.close(() => resolve(port)); });
  });
}
async function startHost(home, profile) {
  const port = await freePort();
  const child = spawn(exe, ['--expose-internals', cli, '--profile', profile, '--host', '127.0.0.1', '--port', String(port), '--no-open'], {
    env: envFor(home), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '', stderr = '';
  child.stdout.on('data', d => { stdout += d.toString(); });
  child.stderr.on('data', d => { stderr += d.toString(); });
  const until = Date.now() + 90000;
  let url;
  while (Date.now() < until) {
    const m = stdout.match(/dsh web: (http:\/\/\S+)/);
    if (m) { url = m[1]; break; }
    if (child.exitCode !== null) throw new Error(`host exited ${child.exitCode}: ${stdout}\n${stderr}`);
    await new Promise(r => setTimeout(r, 200));
  }
  if (!url) { try { child.kill(); } catch {} throw new Error(`host start timeout: ${stdout}\n${stderr}`); }
  const token = new URL(url).searchParams.get('token');
  const login = await fetch(url, { redirect: 'manual' });
  const setCookie = login.headers.get('set-cookie');
  if (!setCookie) { try { child.kill(); } catch {} throw new Error(`no auth cookie: status ${login.status}`); }
  const cookie = setCookie.split(';')[0];
  const stop = async () => {
    try { child.kill(); } catch {}
    await new Promise(r => { if (child.exitCode !== null) return r(); child.once('exit', r); setTimeout(r, 5000); });
  };
  return { child, port, token, cookie, stop, logs: () => ({ stdout, stderr }) };
}

let hostA = null, hostB = null;
try {
  assert.equal(readAsarVersion(path.join(appRoot, 'resources', 'app.asar')), '0.3.0-rc.4', 'sandbox app must be DSH 0.3.0-rc.4');

  // 1. Initialize source profile from the shipped web template and install the Packer TGZ.
  let r = runCli(['--profile', 'sandboxsrc', '--from-default-profile', 'web', '--help'], srcHome);
  assert.equal(r.status, 0, `init source profile: ${r.stderr}`);
  const srcProfile = path.join(srcHome, 'profiles', 'sandboxsrc');
  assert.ok(fs.existsSync(path.join(srcProfile, 'package.json')));
  r = runCli(['plugin', '--profile', 'sandboxsrc', 'add', tgz, '--offline', '--ignore-scripts'], srcHome);
  assert.equal(r.status, 0, `install packer tgz: ${r.stdout}\n${r.stderr}`);
  const pkgPath = path.join(srcProfile, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  assert.ok(pkg.dependencies['dsh-environment-packer'], 'Packer dependency installed');
  assert.ok(pkg.dsh.profile.bundles.includes('dsh-environment-packer'), 'Packer bundle enabled');

  // 2. Synthetic plugins: one active smoke plugin, one deliberately old/incompatible bundle.
  const smokeDir = path.join(srcProfile, 'node_modules', 'packer-smoke-plugin');
  json(path.join(smokeDir, 'package.json'), {
    name: 'packer-smoke-plugin', version: '1.0.0', type: 'module', exports: { '.': './index.js' },
    dsh: { bundle: { patch: './cordis.patch.yml' } },
  });
  put(path.join(smokeDir, 'cordis.patch.yml'), '- insert:\n    - id: packer-smoke-plugin\n      name: packer-smoke-plugin\n');
  put(path.join(smokeDir, 'index.js'), `
export function apply(ctx) {
  let dispose, server;
  const ensure = () => {
    const current = ctx.get('webServer') ?? ctx.get('httpServer');
    if (!current || typeof current.register !== 'function') return;
    if (dispose && server === current) return;
    if (dispose) { try { dispose(); } catch {} }
    server = current;
    dispose = current.register({ kind: 'prefix', path: '/plugins/packer-smoke', auth: 'required', handler: async (req, res) => {
      const out = { ok: true, plugin: 'packer-smoke-plugin' };
      try {
        const q = ctx.get ? ctx.get('sessionQuery') : ctx.sessionQuery;
        if (q && typeof q.listSessions === 'function') {
          const records = await q.listSessions(new AbortController().signal);
          out.sessions = records.map(rec => ({ id: rec?.header?.id ?? rec?.id ?? null, cwd: rec?.header?.cwd ?? null }));
          out.sessionReads = [];
          for (const rec of records) {
            const id = rec?.header?.id ?? rec?.id;
            if (!id) continue;
            try {
              const snap = await q.readSession(id);
              out.sessionReads.push({ id, ok: true, events: Array.isArray(snap?.events) ? snap.events.length : null, cwd: snap?.session?.cwd ?? null });
            } catch (e) { out.sessionReads.push({ id, ok: false, code: e?.code || String(e?.message || e) }); }
          }
        } else out.queryUnavailable = true;
      } catch (e) { out.error = String(e?.code || e?.message || e); }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(out));
    } });
  };
  ctx.effect(() => { ensure(); const off = ctx.on('internal/service', ensure); return () => { off?.(); try { dispose?.(); } catch {} }; });
}
`);
  const oldDir = path.join(srcProfile, 'node_modules', 'packer-old-plugin');
  json(path.join(oldDir, 'package.json'), {
    name: 'packer-old-plugin', version: '0.1.0', type: 'module', exports: { '.': './index.js' },
    engines: { dsh: '>=0.2.1-rc.1 <0.3.0-0' },
    dsh: { bundle: { patch: './cordis.patch.yml' } },
  });
  put(path.join(oldDir, 'cordis.patch.yml'), '- insert:\n    - id: packer-old-plugin\n      name: packer-old-plugin\n');
  put(path.join(oldDir, 'index.js'), "throw new Error('INCOMPATIBLE_OLD_PLUGIN_IMPORTED');\n");
  pkg.dependencies['packer-smoke-plugin'] = '1.0.0';
  pkg.dependencies['packer-old-plugin'] = '0.1.0';
  pkg.dsh.profile.bundles = [...new Set([...pkg.dsh.profile.bundles, 'packer-smoke-plugin', 'packer-old-plugin'])];
  json(pkgPath, pkg);
  put(path.join(srcProfile, 'cordis.patch.yml'), [
    '- id: packer-smoke-plugin', '  name: packer-smoke-plugin', '  config:', '    marker: source-smoke', '',
    '- id: packer-old-plugin', '  name: packer-old-plugin', '  config:', '    keep: old-secret-config', '',
  ].join('\n'));

  // 3. Source workspace/session/workspace registry and a target-only session.
  const workspace = path.join(root, 'workspace');
  fs.mkdirSync(workspace, { recursive: true });
  put(path.join(workspace, 'AGENTS.md'), '# host test workspace\n');
  const key = A.projectKey(workspace);
  const header = { type: 'session', version: 4, id: 'session-host1', cwd: workspace, createdAt: Date.now(), isSeeded: false, delegationDepth: 0 };
  put(path.join(srcHome, 'sessions', key, 'session-host1', 'session.v4.jsonl.zstd'), zlib.zstdCompressSync(Buffer.from(`${JSON.stringify(header)}\n`)));
  json(path.join(srcHome, 'storages', 'workspace.json'), {
    unit: { name: 'workspace', version: 2 },
    global: { initialized: true, defaultWorkspaceId: 'w-host', workspaceIds: ['w-host'], archivedSessionIds: [], pinnedSessionIds: [] },
    tables: { workspaces: { 'w-host': { path: workspace, title: 'Host Workspace', sessionIds: ['session-host1'], createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' } } },
  });

  // 4. Back up with Packer's real folder writer (the old DSH version tag is synthetic).
  const backupDir = path.join(root, 'DSH-Backup-host');
  const backupResult = await createFolderBackup({
    homeDir: srcHome, profileDir: srcProfile, profileName: 'sandboxsrc', target: backupDir,
    dshVersion: '0.2.2-rc.5', confirmPrivate: true, sourceQuiescent: true,
  });
  assert.equal(backupResult.verified, true);
  assert.equal(backupResult.complete, true, 'backup coverage must be complete');
  assert.ok(fs.existsSync(path.join(backupDir, 'data/profile/node_modules/dsh-environment-packer/assets/credentials.cjs')), 'Packer own credential-named source asset captured');
  assert.ok(fs.existsSync(path.join(backupDir, 'data/profile/node_modules/packer-old-plugin/index.js')));
  const manifest = JSON.parse(fs.readFileSync(path.join(backupDir, 'manifest.json'), 'utf8'));
  assert.ok(!manifest.gaps.some(g => g.critical === true), JSON.stringify(manifest.gaps));

  // 5. Initialize target profile (non-empty) with target-only data.
  r = runCli(['--profile', 'targetweb', '--from-default-profile', 'web', '--help'], dstHome);
  assert.equal(r.status, 0, `init target profile: ${r.stderr}`);
  const dstProfile = path.join(dstHome, 'profiles', 'targetweb');
  put(path.join(dstHome, 'target-only.txt'), 'target only\n');
  put(path.join(dstHome, 'AGENTS.md'), '# target global instructions\n');
  json(path.join(dstHome, 'storages', 'workspace.json'), {
    unit: { name: 'workspace', version: 2 },
    global: { initialized: true, workspaceIds: ['w-target'], archivedSessionIds: [], pinnedSessionIds: [] },
    tables: { workspaces: { 'w-target': { path: workspace, title: 'Target Host Workspace', sessionIds: [], createdAt: '2026-02-01T00:00:00.000Z', updatedAt: '2026-02-01T00:00:00.000Z' } } },
  });
  const targetSession = { type: 'session', version: 4, id: 'session-target-only', cwd: workspace, createdAt: Date.now(), isSeeded: false, delegationDepth: 0 };
  put(path.join(dstHome, 'sessions', key, 'session-target-only', 'session.v4.jsonl.zstd'), zlib.zstdCompressSync(Buffer.from(`${JSON.stringify(targetSession)}\n`)));

  // 6. Restore through Packer's own CLI against the target, while unrelated formal DSH processes stay running.
  const cliPath = path.resolve(import.meta.dirname, '..', 'bin', 'restore.mjs');
  const dry = spawnSync(process.execPath, [cliPath, '--backup', backupDir, '--home', dstHome, '--profile', 'targetweb', '--app-root', appRoot, '--json'], { encoding: 'utf8', timeout: 180000, maxBuffer: 16 * 1024 * 1024 });
  assert.equal(dry.status, 0, `restore dry-run failed: ${dry.stdout}\n${dry.stderr}`);
  const dryReport = JSON.parse(dry.stdout);
  assert.equal(dryReport.dryRun, true);
  assert.deepEqual(dryReport.incompatiblePlugins.map(p => p.name), ['packer-old-plugin']);
  assert.ok(dryReport.addedBundles.includes('packer-smoke-plugin'));
  assert.ok(dryReport.addedBundles.includes('dsh-environment-packer'));
  assert.ok(!fs.existsSync(path.join(dstHome, '.packer-restore')), 'dry run must not create restore state');
  const applied = spawnSync(process.execPath, [cliPath, '--backup', backupDir, '--home', dstHome, '--profile', 'targetweb', '--app-root', appRoot, '--apply', '--json'], { encoding: 'utf8', timeout: 240000, maxBuffer: 16 * 1024 * 1024 });
  assert.equal(applied.status, 0, `restore apply failed: ${applied.stdout}\n${applied.stderr}`);
  const report = JSON.parse(applied.stdout);
  assert.equal(report.ok, true);
  assert.equal(report.incompatiblePlugins.length, 1);
  assert.ok(report.verification.filesVerified > 5);
  const targetPkg = JSON.parse(fs.readFileSync(path.join(dstProfile, 'package.json'), 'utf8'));
  assert.ok(targetPkg.dsh.profile.bundles.includes('packer-smoke-plugin'));
  assert.ok(targetPkg.dsh.profile.bundles.includes('dsh-environment-packer'));
  assert.ok(!targetPkg.dsh.profile.bundles.includes('packer-old-plugin'), 'incompatible plugin not enabled');
  assert.ok(fs.existsSync(path.join(dstProfile, 'node_modules', 'packer-old-plugin', 'index.js')), 'incompatible plugin files preserved');
  assert.equal(fs.readFileSync(path.join(dstHome, 'target-only.txt'), 'utf8'), 'target only\n');
  assert.equal(fs.readFileSync(path.join(dstHome, 'AGENTS.md'), 'utf8'), '# target global instructions\n');

  // 7. Boot the real sandbox host and verify Packer itself, smoke plugin, sessions and client discovery.
  hostA = await startHost(dstHome, 'targetweb');
  const defaultsRes = await fetch(`http://127.0.0.1:${hostA.port}/plugins/dsh-environment-packer/defaults`, { headers: { cookie: hostA.cookie } });
  assert.equal(defaultsRes.status, 200, 'restored Packer defaults route must answer 200');
  const defaults = await defaultsRes.json();
  assert.equal(defaults.ok, true);
  assert.equal(defaults.version, '0.7.7');
  assert.equal(defaults.dshVersion, '0.3.0-rc.4');
  const indexRes = await fetch(`http://127.0.0.1:${hostA.port}/`, { headers: { cookie: hostA.cookie } });
  assert.equal(indexRes.status, 200);
  const html = await indexRes.text();
  assert.ok(html.includes('"id":"dsh-environment-packer"'), 'client entry dsh-environment-packer must be discovered in the served page');
  const clientEntry = html.match(/"id":"dsh-environment-packer","url":"([^"]+)"/);
  assert.ok(clientEntry, 'boot entry for dsh-environment-packer must carry a client URL');
  const clientUrl = clientEntry[1].replaceAll('&amp;', '&');
  const clientRes = await fetch(`http://127.0.0.1:${hostA.port}/${clientUrl}`, { headers: { cookie: hostA.cookie } });
  assert.equal(clientRes.status, 200, `Packer client bundle must be served: ${clientUrl}`);
  assert.ok((await clientRes.text()).includes('__ModuleLoader__'));
  const smokeRes = await fetch(`http://127.0.0.1:${hostA.port}/plugins/packer-smoke`, { headers: { cookie: hostA.cookie } });
  assert.equal(smokeRes.status, 200, 'restored synthetic plugin route must answer 200');
  const smoke = await smokeRes.json();
  assert.equal(smoke.ok, true, JSON.stringify(smoke));
  const sessionIds = (smoke.sessions ?? []).map(s => s.id);
  assert.ok(sessionIds.includes('session-host1'), `restored session must be listed by the host: ${JSON.stringify(smoke)}`);
  assert.ok(sessionIds.includes('session-target-only'), `target-only session must survive: ${JSON.stringify(smoke)}`);
  const readHost = (smoke.sessionReads ?? []).find(x => x.id === 'session-host1');
  assert.ok(readHost, 'restored session must be readable through the host');
  assert.equal(readHost.ok, true, `restored session open failed: ${JSON.stringify(readHost)}`);
  const logs = hostA.logs();
  assert.ok(!`${logs.stdout}\n${logs.stderr}`.includes('INCOMPATIBLE_OLD_PLUGIN_IMPORTED'), 'disabled old plugin must never be imported');
  // Process detection (A4): the same-install sandbox host is a writer, while the unrelated formal DSH processes are not.
  const ps = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const probe = spawnSync(ps, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.resolve(import.meta.dirname, '..', 'bin', 'cold-processes.ps1'),
    '-HomePath', dstHome, '-RuntimePath', exe, '-ExcludePids', '', '-TrackedPids', ''], { encoding: 'utf8', windowsHide: true, timeout: 30000 });
  assert.equal(probe.status, 0, probe.stderr);
  const writers = JSON.parse(probe.stdout.replace(/^\uFEFF/, '')).writers;
  assert.ok(writers.some(w => Number(w.pid) === hostA.child.pid), `sandbox host pid ${hostA.child.pid} must be detected as writer: ${JSON.stringify(writers)}`);
  const foreign = spawnSync(ps, ['-NoProfile', '-NonInteractive', '-Command', "@(Get-CimInstance Win32_Process -Filter \"Name='DeepSeek Harness.exe'\" | Where-Object { $_.ExecutablePath -and ($_.ExecutablePath -ine '" + exe.replace(/'/g, "''") + "') } | ForEach-Object { $_.ProcessId }) -join ','"], { encoding: 'utf8', windowsHide: true, timeout: 30000 });
  const foreignPids = String(foreign.stdout || '').trim().split(',').filter(Boolean).map(Number);
  for (const pid of foreignPids) assert.ok(!writers.some(w => Number(w.pid) === pid), `unrelated formal DSH pid ${pid} must not block a sandbox backup`);
  // Close the host.
  await hostA.stop(); hostA = null;

  // 8. The resolved profile tree boots cleanly and does not contain the disabled plugin row.
  const dump = runCli(['--profile', 'targetweb', '--dump-config'], dstHome);
  assert.equal(dump.status, 0, `dump-config failed: ${dump.stdout}\n${dump.stderr}`);
  assert.ok(!dump.stdout.includes('packer-old-plugin'), 'disabled plugin absent from composed config');
  assert.ok(dump.stdout.includes('packer-smoke-plugin'), 'restored plugin present in composed config');
  assert.ok(dump.stdout.includes('environment-packer'), 'restored Packer present in composed config');

  console.log(JSON.stringify({ status: 'PASS', root, restoredFiles: report.counts.plannedWrites, sessions: sessionIds, packerVersion: defaults.version, incompatible: report.incompatiblePlugins.map(p => p.name) }));
} finally {
  if (hostA) await hostA.stop();
  if (hostB) await hostB.stop();
  // Keep the synthetic test directory for post-mortem; it is under the isolated test root.
}
