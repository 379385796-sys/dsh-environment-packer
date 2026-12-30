// v0.8.1 host route contract: read-only preflight, explicit authorization and
// the removal of the legacy native confirmation script. No task is started.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { spawnSync } from 'node:child_process';
import { apply } from '../index.js';

if (!process.env.DSH_PACKER_TEST_ROOT) throw Error('Explicit isolated test root required');
const root = fs.mkdtempSync(path.join(process.env.DSH_PACKER_TEST_ROOT, 'route-'));
const home = path.join(root, 'home');
const profile = path.join(home, 'profiles', 'desktop');
const out = path.join(root, 'out');
const docs = path.join(home, 'Documents');
const put = (file, content) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, content); };
const json = (file, value) => put(file, `${JSON.stringify(value, null, 2)}\n`);

json(path.join(profile, 'package.json'), { name: 'dsh-profile-desktop', private: true, dependencies: {} });
put(path.join(profile, 'cordis.patch.yml'), '- id: nothing\n');
put(path.join(home, 'storages/settings.json'), '{"theme":"plain"}\n');
put(path.join(home, 'sessions/proj/session-1/session.v4.jsonl'), '{"type":"session","id":"session-a","version":4,"cwd":"E:/project"}\n');
fs.mkdirSync(out, { recursive: true });
fs.mkdirSync(docs, { recursive: true });
const appRoot = path.join(root, 'app');
json(path.join(appRoot, 'resources', 'app.asar', 'dsh', 'package.json'), { name: 'dsh', version: '0.3.0-rc.4' });

const previous = {};
for (const [key, value] of Object.entries({
  DSH_HOME: home, DSH_PROFILE: 'desktop', DSH_ENVIRONMENT_PACKER_PROFILE_DIR: profile, USERPROFILE: home, DSH_DESKTOP_ROOT: appRoot,
})) {
  previous[key] = process.env[key];
  process.env[key] = value;
}

let handler, cleanup;
const ctx = {
  on: () => () => {},
  get: name => name === 'webServer' ? { getOrigin: () => 'http://127.0.0.1:45123', register: options => { handler = options.handler; return () => { handler = null; }; } } : undefined,
  effect: fn => { cleanup = fn(); },
};
apply(ctx);
assert.equal(typeof handler, 'function', 'route handler registered');

const call = async (url, method = 'GET', body, headers = {}) => {
  const request = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body), 'utf8')]);
  request.url = url; request.method = method;
  request.headers = { host: '127.0.0.1:45123', origin: 'http://127.0.0.1:45123', ...headers };
  let status = 0; const chunks = [];
  const response = {
    writeHead(code) { status = code; },
    end(chunk) { if (chunk) chunks.push(Buffer.from(chunk)); },
  };
  await handler(request, response);
  const text = Buffer.concat(chunks).toString('utf8');
  let payload = null; try { payload = JSON.parse(text); } catch { payload = text; }
  return { status, payload };
};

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

try {
  const before = fingerprint(root);
  const defaults = await call('/plugins/dsh-environment-packer/defaults');
  assert.equal(defaults.status, 200);
  assert.equal(defaults.payload.version, '0.8.5');
  assert.equal(defaults.payload.profileDirectory, profile);
  assert.equal(defaults.payload.coldOnly, true);
  assert.ok(defaults.payload.suggestedFolder.startsWith(docs));

  // Read-only preflight route.
  const folderName = 'DSH-Backup-20261222-160000';
  const preflight = await call('/plugins/dsh-environment-packer/preflight', 'POST', {
    directory: out, folderName, clientPreferences: { 'dsh-chat-comfort.settings.v1': { enabled: true, density: 'comfortable' } },
  });
  assert.equal(preflight.status, 200);
  assert.equal(preflight.payload.ok, true);
  assert.equal(preflight.payload.preflight.readOnly, true);
  assert.equal(preflight.payload.preflight.ok, true);
  assert.equal(preflight.payload.preflight.target, path.join(out, folderName));
  assert.equal(preflight.payload.preflight.estimate.sessions, 1);
  assert.equal(fs.existsSync(path.join(out, folderName)), false, 'preflight must not create the backup folder');
  assert.ok(!JSON.stringify(preflight.payload).includes('sk-'), 'preflight never returns file content');
  assert.deepEqual(fingerprint(root), before, 'defaults + preflight leave the filesystem unchanged');

  const conflictDir = path.join(out, folderName);
  fs.mkdirSync(conflictDir);
  const conflict = await call('/plugins/dsh-environment-packer/preflight', 'POST', { directory: out, folderName });
  assert.equal(conflict.status, 200);
  assert.equal(conflict.payload.preflight.ok, false);
  assert.ok(conflict.payload.preflight.blocking.some(item => item.code === 'TARGET_EXISTS'));
  fs.rmdirSync(conflictDir);

  const missing = await call('/plugins/dsh-environment-packer/preflight', 'POST', { folderName });
  assert.equal(missing.status, 400);
  assert.equal(missing.payload.code, 'TARGET_DIRECTORY_REQUIRED');

  // Same-origin protection applies to the new routes.
  const cross = await call('/plugins/dsh-environment-packer/preflight', 'POST', { directory: out, folderName }, { origin: 'http://evil.example' });
  assert.equal(cross.status, 403);

  // Explicit authorization is required; no legacy confirmation window exists.
  const unauthorized = await call('/plugins/dsh-environment-packer/cold-backup', 'POST', { directory: out, folderName, authorized: false });
  assert.equal(unauthorized.status, 400);
  assert.equal(unauthorized.payload.code, 'AUTHORIZATION_REQUIRED');
  const noDirectory = await call('/plugins/dsh-environment-packer/cold-backup', 'POST', { folderName, authorized: true });
  assert.equal(noDirectory.status, 400);
  assert.equal(noDirectory.payload.code, 'TARGET_DIRECTORY_REQUIRED');
  const inside = await call('/plugins/dsh-environment-packer/cold-backup', 'POST', { directory: home, folderName: 'inside-backup', authorized: true });
  assert.equal(inside.status, 400);
  assert.equal(inside.payload.code, 'TARGET_INSIDE_SOURCE');
  assert.equal(fs.existsSync(path.join(home, '.packer-cold', 'active.lock')), false, 'rejected requests must not create a lock or task');
  assert.equal(fs.existsSync(path.join(home, '.packer-cold')), false, 'rejected requests must not create the task area');

  // Preflight neither takes nor waits for the global busy lock: while a slow-body
  // non-preflight POST holds busy, preflight returns 200 quickly and other POSTs get 429.
  {
    let releaseChunk;
    const slowGate = new Promise(resolve => { releaseChunk = resolve; });
    const stream = Readable.from((async function* () { await slowGate; yield Buffer.from('{"taskId":"' + 'a'.repeat(32) + '"}'); })());
    stream.url = '/plugins/dsh-environment-packer/open-folder';
    stream.method = 'POST';
    stream.headers = { host: '127.0.0.1:45123', origin: 'http://127.0.0.1:45123' };
    let slowStatus = 0;
    const slowResponse = { writeHead(code) { slowStatus = code; }, end() {} };
    const slowDone = handler(stream, slowResponse);
    await new Promise(resolve => setTimeout(resolve, 20));
    const t0 = performance.now();
    const during = await call('/plugins/dsh-environment-packer/preflight', 'POST', { directory: out, folderName });
    const duringMs = performance.now() - t0;
    assert.equal(during.status, 200, 'preflight is not rejected with 429 while busy lock is held');
    assert.equal(during.payload.preflight.ok, true);
    assert.ok(duringMs < 2000, `preflight while busy took ${duringMs}ms`);
    const other = await call('/plugins/dsh-environment-packer/recover-cold-task', 'POST', {});
    assert.equal(other.status, 429, 'non-preflight POST routes still enforce busy lock');
    releaseChunk();
    await slowDone;
    assert.equal(slowStatus, 404, 'slow request completes normally after releasing body');
  }

  const open = await call('/plugins/dsh-environment-packer/open-folder', 'POST', { taskId: 'a'.repeat(32) });
  assert.equal(open.status, 404);
  assert.equal(open.payload.code, 'BACKUP_FOLDER_MISSING');
  const recover = await call('/plugins/dsh-environment-packer/recover-cold-task', 'POST', {});
  assert.equal(recover.status, 200);
  assert.equal(recover.payload.code, 'COLD_NO_TASK');

  // The old MessageBox confirmation script must not ship; the modern folder
  // picker compiles under Windows PowerShell 5.1.
  const bin = path.resolve(import.meta.dirname, '..', 'bin');
  assert.equal(fs.existsSync(path.join(bin, 'confirm-cold.ps1')), false, 'legacy confirm dialog removed');
  const selfTest = spawnSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', path.join(bin, 'pick-folder.ps1'), '-SelfTest'], { encoding: 'utf8', timeout: 60000 });
  assert.equal(selfTest.status, 0, selfTest.stderr);
  assert.equal(selfTest.stdout.trim(), 'SELFTEST_OK');
  const dialogSource = fs.readFileSync(path.join(bin, 'pick-folder.ps1'), 'utf8');
  assert.match(dialogSource, /IFileOpenDialog|FileOpenDialog/, 'folder picker uses the modern shell dialog');
  assert.ok(!/FolderBrowserDialog/.test(dialogSource), 'legacy FolderBrowserDialog removed');

  const source = fs.readFileSync(path.resolve(import.meta.dirname, '..', 'index.js'), 'utf8');
  assert.ok(!/confirmColdBackup/.test(source), 'legacy confirmation call removed');
  assert.match(source, /AUTHORIZATION_REQUIRED/);

  console.log(JSON.stringify({ status: 'PASS', checks: 24, version: defaults.payload.version, target: preflight.payload.preflight.target }));
} finally {
  try { cleanup?.(); } catch {}
  for (const [key, value] of Object.entries(previous)) {
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
  fs.rmSync(root, { recursive: true, force: true });
}
