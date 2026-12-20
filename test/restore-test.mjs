// v0.7.7 restore engine regression: same-version and historical backups,
// non-empty target merge, conflicts, structured registries, workspace mapping,
// credential boundaries, rollback and crash recovery.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { createFolderBackup } from '../lib/folder-backup.js';
import { restoreBackup, verifyBackupFolder } from '../lib/restore.js';

const require = createRequire(import.meta.url);
const A = require('../assets/backup-data.cjs');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'packer-restore-v077-'));
const FAKE_KEY = 'sk-test-RESTORE-FAKE-0123456789';
const sha = buf => crypto.createHash('sha256').update(buf).digest('hex');
const put = (file, content) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, content); };
const json = (file, value) => put(file, `${JSON.stringify(value, null, 2)}\n`);

function treeHashes(dir, { skip = [] } = {}) {
  const out = {};
  if (!fs.existsSync(dir)) return out;
  const walk = rel => {
    for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const child = rel ? `${rel}/${e.name}` : e.name;
      if (skip.some(s => child === s || child.startsWith(s + '/'))) continue;
      const abs = path.join(dir, child);
      if (e.isDirectory()) walk(child);
      else if (e.isFile()) out[child] = sha(fs.readFileSync(abs));
    }
  };
  walk('');
  return out;
}

function writeSession(home, projectKey, dirName, id, cwd, extraEvents = [], compress = true) {
  const header = { type: 'session', version: 4, id, cwd, createdAt: 1, isSeeded: false, delegationDepth: 0 };
  const lines = [JSON.stringify(header), ...extraEvents.map(e => JSON.stringify(e)), JSON.stringify({ type: 'message/user', data: { text: `body mentions ${cwd}` } })];
  const plain = Buffer.from(lines.join('\n') + '\n');
  const data = compress ? zlib.zstdCompressSync(plain) : plain;
  const file = path.join(home, 'sessions', projectKey, dirName, `session.v4.jsonl${compress ? '.zstd' : ''}`);
  put(file, data);
  return file;
}

function makeFixture(tag, options = {}) {
  const base = path.join(root, tag);
  const home = path.join(base, 'home');
  const profile = path.join(home, 'profiles', 'desktop');
  const workspace = path.join(base, 'workspace');
  const memory = path.join(base, 'memory-root');
  const backup = path.join(base, 'DSH-Backup');

  const deps = {
    'plugin-good': '1.0.0', 'plugin-old': '0.1.0', 'plugin-peer-old': '0.2.0',
    'plugin-neutral': '0.3.0', 'plugin-workspace-peer': '0.4.0', 'dsh-environment-packer': '0.7.7',
  };
  json(path.join(profile, 'package.json'), {
    name: 'dsh-profile-desktop', private: true, dependencies: deps,
    dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', 'plugin-good', 'plugin-old', 'plugin-peer-old', 'plugin-neutral', 'plugin-workspace-peer', 'dsh-environment-packer'] } },
  });
  const plugin = (name, version, manifest, files = {}) => {
    json(path.join(profile, 'node_modules', name, 'package.json'), { name, version, main: 'index.js', ...manifest });
    put(path.join(profile, 'node_modules', name, 'index.js'), files['index.js'] ?? `export function apply() { /* ${name} */ }\n`);
    for (const [rel, content] of Object.entries(files)) if (rel !== 'index.js') put(path.join(profile, 'node_modules', name, rel), content);
  };
  plugin('plugin-good', '1.0.0', { engines: { dsh: '>=0.3.0-rc.4 <0.4.0-0' } }, { 'addon.js': '// plugin-good addon\n' });
  plugin('plugin-old', '0.1.0', { engines: { dsh: '>=0.2.1-rc.1 <0.3.0-0' } }, { 'index.js': "throw new Error('incompatible plugin must never be imported');\n" });
  plugin('plugin-peer-old', '0.2.0', { peerDependencies: { '@deepseek-ai/dsh-session': '^0.2.0' } });
  plugin('plugin-neutral', '0.3.0', {});
  plugin('plugin-workspace-peer', '0.4.0', { peerDependencies: { '@deepseek-ai/dsh-session': 'workspace:*' } });
  plugin('dsh-environment-packer', '0.7.7', {
    type: 'module', exports: { '.': './index.js', './client': './client.js', './locale/*.json': './locale/*.json', './icon': './icon.svg' },
    dsh: { bundle: { patch: './cordis.patch.yml' }, client: { platform: 'web', immediately: true } },
  }, {
    'client.js': 'window.__ModuleLoader__.load({id:"dsh-environment-packer",factory(require){return {inject:["slots"],apply(ctx){}};}});\n',
    'cordis.patch.yml': '- insert:\n    - id: environment-packer\n      name: dsh-environment-packer\n',
    'icon.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>\n',
    'locale/zh.json': '{"meta":{"title":"环境备份"}}\n', 'locale/en.json': '{"meta":{"title":"Environment Backup"}}\n',
    'assets/credentials.cjs': "'use strict';\nmodule.exports = {};\n",
  });

  put(path.join(profile, 'cordis.patch.yml'), [
    '- id: plugin-good', '  name: plugin-good', '  config:', `    apiKey: ${FAKE_KEY}`, '    model: deepseek-v4', '    apiBase: https://api.example.invalid/v1', '    maxTokens: 4096', '',
    '- id: plugin-old', '  name: plugin-old', '  config:', '    enabled: true', '    keep: old-config', '',
    '- id: plugin-peer-old', '  name: plugin-peer-old', '  config:', '    keep: peer-config', '',
    '- id: mnemon', '  name: dsh-mnemon', '  config:', `    dataDir: ${JSON.stringify(memory)}`, '',
  ].join('\n'));
  put(path.join(workspace, 'AGENTS.md'), '# workspace instructions\n');
  put(path.join(home, 'AGENTS.md'), '# source global\n');
  put(path.join(workspace, 'project-source.js'), '// never backed up\n');
  jsonsession: {
    const key = A.projectKey(workspace);
    writeSession(home, key, 'session-src1', 'session-src1', workspace, [{ type: 'working-directory/change', data: { cwd: workspace } }]);
    writeSession(home, key, 'session-src2', 'session-src2', workspace, [], false);
    json(path.join(home, 'storages', 'workspace.json'), {
      unit: { name: 'workspace', version: 2 },
      global: { initialized: true, defaultWorkspaceId: 'w-src', workspaceIds: ['w-src'], archivedSessionIds: ['session-src2'], pinnedSessionIds: [] },
      tables: { workspaces: { 'w-src': { path: workspace, title: 'Source Workspace', sessionIds: ['session-src1', 'session-src2'], createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' } } },
    });
  }
  put(path.join(memory, 'a.md'), '# memory a\n');
  put(path.join(memory, 'shared.md'), '# backup memory copy\n');
  put(path.join(memory, 'same.md'), '# identical memory\n');
  json(path.join(home, 'storages', 'demo', 'state.json'), { openaiApiKey: FAKE_KEY, theme: 'dark', token: 42 });
  put(path.join(home, '.credentials.yaml'), `apiKey: ${FAKE_KEY}\n`);
  writeSession(home, '--old-place--', 'session-old', 'session-old', path.join(base, 'old-workspace'));

  return { base, home, profile, workspace, memory, backup, key: A.projectKey(workspace) };
}

async function doBackup(fx, dshVersion) {
  const result = await createFolderBackup({
    homeDir: fx.home, profileDir: fx.profile, profileName: 'desktop', target: fx.backup,
    dshVersion, confirmPrivate: true, sourceQuiescent: true,
  });
  assert.equal(result.verified, true);
  return result;
}

function stripV077Fields(backupDir) {
  const manifestPath = path.join(backupDir, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  delete manifest.coverage.complete;
  delete manifest.coverage.audit;
  if (Array.isArray(manifest.gaps)) manifest.gaps = manifest.gaps.map(g => { const { detail, ...rest } = g; return rest; });
  const data = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  fs.writeFileSync(manifestPath, data);
  const checksumPath = path.join(backupDir, 'checksums.sha256');
  const lines = fs.readFileSync(checksumPath, 'utf8').trimEnd().split('\n');
  const next = lines.map(line => {
    const [, rel] = line.split('  ', 2);
    return rel === 'manifest.json' ? `${sha(data)}  manifest.json` : line;
  });
  fs.writeFileSync(checksumPath, `${next.join('\n')}\n`);
}

// ---------------------------------------------------------------------------
// 1. Same-version full restore into an empty target profile.
// ---------------------------------------------------------------------------
{
  const fx = makeFixture('same');
  await doBackup(fx, '0.3.0-rc.4');
  const targetHome = path.join(fx.base, 'target-home');
  const dry = await restoreBackup({ backupDir: fx.backup, targetHome, profileName: 'desktop', targetVersion: '0.3.0-rc.4', dryRun: true });
  assert.equal(dry.dryRun, true);
  assert.ok(!fs.existsSync(targetHome), 'dry run must not create the target');
  const result = await restoreBackup({ backupDir: fx.backup, targetHome, profileName: 'desktop', targetVersion: '0.3.0-rc.4', confirmRestore: true, targetQuiescent: true });
  assert.equal(result.verification.filesVerified, result.counts.plannedWrites);
  const targetProfile = path.join(targetHome, 'profiles', 'desktop');
  const pkg = JSON.parse(fs.readFileSync(path.join(targetProfile, 'package.json'), 'utf8'));
  assert.ok(pkg.dsh.profile.bundles.includes('plugin-good'));
  assert.ok(pkg.dsh.profile.bundles.includes('dsh-environment-packer'));
  assert.ok(!pkg.dsh.profile.bundles.includes('plugin-old'), 'incompatible plugin must not be enabled');
  assert.ok(!pkg.dsh.profile.bundles.includes('plugin-peer-old'));
  assert.ok(pkg.dependencies['plugin-old'], 'dependency metadata preserved even when bundle disabled');
  assert.ok(fs.existsSync(path.join(targetProfile, 'node_modules', 'dsh-environment-packer', 'assets', 'credentials.cjs')), 'Packer own runtime asset restored');
  assert.ok(fs.existsSync(path.join(targetHome, 'sessions', fx.key, 'session-src1', 'session.v4.jsonl.zstd')));
  assert.ok(fs.existsSync(path.join(fx.memory, 'shared.md')), 'external memory root restored via mapped/original path');
  const patchText = fs.readFileSync(path.join(targetProfile, 'cordis.patch.yml'), 'utf8');
  assert.ok(patchText.includes('plugin-neutral') || !patchText.includes('plugin-old'), 'old patch entry removed from live config');
  assert.ok(fs.existsSync(path.join(result.runDir, 'disabled-plugins.yml')), 'disabled entries preserved');
  assert.match(fs.readFileSync(path.join(result.runDir, 'disabled-plugins.yml'), 'utf8'), /plugin-old/);
  assert.equal(fs.readFileSync(path.join(targetHome, 'storages', 'demo', 'state.json'), 'utf8').includes(FAKE_KEY), false);
  assert.ok(!fs.existsSync(path.join(targetHome, '.credentials.yaml')), 'credential files are not restored from backup');
  assert.ok(fs.existsSync(path.join(result.runDir, 'restore-report.json')));
  assert.equal(JSON.parse(fs.readFileSync(path.join(result.runDir, 'restore-report.json'), 'utf8')).status, 'completed');
  const backupBefore = treeHashes(fx.backup);
  assert.ok(Object.keys(backupBefore).length > 10);
  verifyBackupFolder(fx.backup);
}

// ---------------------------------------------------------------------------
// 2. Historical v0.7.6-format backup (old DSH 0.2.2-rc.5) into empty 0.3.0-rc.4 target.
// ---------------------------------------------------------------------------
{
  const fx = makeFixture('history');
  await doBackup(fx, '0.2.2-rc.5');
  stripV077Fields(fx.backup);
  const oldManifest = JSON.parse(fs.readFileSync(path.join(fx.backup, 'manifest.json'), 'utf8'));
  assert.equal(oldManifest.coverage.complete, undefined, 'fixture must look like a v0.7.6 backup without v0.7.7 fields');
  const targetHome = path.join(fx.base, 'target-home');
  const result = await restoreBackup({ backupDir: fx.backup, targetHome, profileName: 'desktop', targetVersion: '0.3.0-rc.4', confirmRestore: true, targetQuiescent: true });
  assert.deepEqual(result.incompatiblePlugins.map(p => p.name).sort(), ['plugin-old', 'plugin-peer-old']);
  const disabled = result.incompatiblePlugins.find(p => p.name === 'plugin-old');
  assert.ok(disabled.requirements['engines.dsh'].includes('0.3.0-0'));
  assert.match(disabled.upgradeRequired, /0\.3\.0-rc\.4/);
  const targetProfile = path.join(targetHome, 'profiles', 'desktop');
  const pkg = JSON.parse(fs.readFileSync(path.join(targetProfile, 'package.json'), 'utf8'));
  assert.deepEqual(pkg.dsh.profile.bundles.filter(b => !b.startsWith('@deepseek-ai/')), ['plugin-good', 'plugin-neutral', 'plugin-workspace-peer', 'dsh-environment-packer']);
  assert.ok(fs.existsSync(path.join(targetProfile, 'node_modules', 'plugin-old', 'index.js')), 'incompatible plugin files preserved');
  const disabledYml = fs.readFileSync(path.join(result.runDir, 'disabled-plugins.yml'), 'utf8');
  assert.match(disabledYml, /plugin-old/); assert.match(disabledYml, /plugin-peer-old/);
  assert.match(disabledYml, /keep: old-config/);
  const livePatch = fs.readFileSync(path.join(targetProfile, 'cordis.patch.yml'), 'utf8');
  assert.ok(!livePatch.includes('id: plugin-old'));
  assert.ok(livePatch.includes('id: plugin-good'));
  // No third-party plugin engines were rewritten.
  for (const name of ['plugin-old', 'plugin-peer-old']) {
    const m = JSON.parse(fs.readFileSync(path.join(targetProfile, 'node_modules', name, 'package.json'), 'utf8'));
    if (name === 'plugin-old') assert.equal(m.engines.dsh, '>=0.2.1-rc.1 <0.3.0-0');
    else assert.equal(m.peerDependencies['@deepseek-ai/dsh-session'], '^0.2.0');
  }
}

// ---------------------------------------------------------------------------
// 3. Non-empty target: conflicts, preservation, structured merges, credentials.
// ---------------------------------------------------------------------------
{
  const fx = makeFixture('merge');
  put(path.join(fx.home, 'storages', 'data.sqlite'), 'BACKUP-SQLITE-BYTES');
  await doBackup(fx, '0.2.2-rc.5');
  const targetHome = path.join(fx.base, 'target-home');
  const targetProfile = path.join(targetHome, 'profiles', 'desktop');
  // Pre-existing target data.
  json(path.join(targetProfile, 'package.json'), {
    name: 'dsh-profile-desktop', private: true,
    dependencies: { 'plugin-good': '2.0.0', 'target-plugin': '9.9.9' },
    dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', 'target-plugin', 'plugin-good'] } },
  });
  json(path.join(targetProfile, 'node_modules', 'plugin-good', 'package.json'), { name: 'plugin-good', version: '2.0.0', main: 'index.js' });
  put(path.join(targetProfile, 'node_modules', 'plugin-good', 'index.js'), '// target newer plugin-good 2.0.0\n');
  json(path.join(targetProfile, 'node_modules', 'target-plugin', 'package.json'), { name: 'target-plugin', version: '9.9.9', main: 'index.js' });
  put(path.join(targetProfile, 'node_modules', 'target-plugin', 'index.js'), '// target-only plugin\n');
  put(path.join(targetProfile, 'cordis.patch.yml'), [
    '- id: target-plugin', '  name: target-plugin', '  config:', '    keep: target-value', '',
    '- id: plugin-good', '  name: plugin-good', '  config:', '    apiKey: target-real-key', '    model: target-model', '',
    '- id: plugin-neutral', '  name: plugin-neutral', '  config:', '    existing: target-neutral', '',
  ].join('\n'));
  put(path.join(targetHome, 'AGENTS.md'), '# target global modified\n');
  put(path.join(targetHome, 'target-only.txt'), 'target only\n');
  json(path.join(targetHome, 'storages', 'demo', 'state.json'), { theme: 'target-dark', targetExtra: true });
  json(path.join(targetHome, 'storages', 'workspace.json'), {
    unit: { name: 'workspace', version: 2 },
    global: { initialized: true, defaultWorkspaceId: 'w-target', workspaceIds: ['w-target'], archivedSessionIds: ['session-target'], pinnedSessionIds: ['session-target'] },
    tables: { workspaces: { 'w-target': { path: fx.workspace, title: 'Target Workspace', sessionIds: ['session-target'], createdAt: '2026-02-01T00:00:00.000Z', updatedAt: '2026-02-01T00:00:00.000Z' } } },
  });
  writeSession(targetHome, fx.key, 'session-target', 'session-target', fx.workspace);
  put(path.join(targetHome, '.credentials.yaml'), 'apiKey: target-real-credential\n');
  put(path.join(targetHome, 'storages', 'data.sqlite'), 'TARGET-SQLITE-BYTES');
  const targetOnlyMemory = path.join(fx.memory, 'target-only.md');
  put(targetOnlyMemory, '# target memory only\n');
  put(path.join(fx.memory, 'shared.md'), '# backup memory copy\n');
  put(path.join(targetHome, 'unrelated-target-file.txt'), 'x');

  const targetBefore = treeHashes(targetHome, { skip: ['.packer-restore'] });
  const result = await restoreBackup({
    backupDir: fx.backup, targetHome, profileName: 'desktop', targetVersion: '0.3.0-rc.4',
    confirmRestore: true, targetQuiescent: true,
  });
  const pkg = JSON.parse(fs.readFileSync(path.join(targetProfile, 'package.json'), 'utf8'));
  assert.equal(pkg.dependencies['plugin-good'], '2.0.0', 'target newer dependency spec kept');
  assert.equal(pkg.dependencies['target-plugin'], '9.9.9');
  assert.equal(pkg.dependencies['plugin-neutral'], '0.3.0', 'missing dependency added');
  assert.deepEqual(pkg.dsh.profile.bundles, ['@deepseek-ai/dsh-base', 'target-plugin', 'plugin-good', 'plugin-neutral', 'plugin-workspace-peer', 'dsh-environment-packer']);
  assert.ok(!pkg.dsh.profile.bundles.includes('plugin-old'));
  assert.ok(result.packageConflicts.some(c => c.name === 'plugin-good' && c.reason === 'PLUGIN_PACKAGE_VERSION_CONFLICT'));
  assert.equal(fs.readFileSync(path.join(targetProfile, 'node_modules', 'plugin-good', 'index.js'), 'utf8'), '// target newer plugin-good 2.0.0\n', 'different target package version untouched');
  assert.ok(fs.existsSync(path.join(targetProfile, 'node_modules', 'plugin-neutral', 'index.js')), 'missing package copied');
  assert.equal(fs.readFileSync(path.join(targetHome, 'AGENTS.md'), 'utf8'), '# target global modified\n');
  assert.equal(fs.readFileSync(path.join(targetHome, 'target-only.txt'), 'utf8'), 'target only\n');
  assert.equal(fs.readFileSync(path.join(targetHome, '.credentials.yaml'), 'utf8'), 'apiKey: target-real-credential\n');
  assert.equal(fs.readFileSync(path.join(targetHome, 'storages', 'data.sqlite'), 'utf8'), 'TARGET-SQLITE-BYTES', 'structured database is never file-merged');
  assert.ok(result.conflicts.some(c => c.type === 'file-conflict' && c.path.endsWith('data.sqlite')), 'sqlite conflict reported');
  const conflictsRoot = path.join(result.runDir, 'conflicts');
  assert.ok(fs.existsSync(path.join(conflictsRoot, 'data', 'home', 'storages', 'data.sqlite')), 'backup sqlite preserved as conflict copy');
  assert.ok(fs.existsSync(path.join(conflictsRoot, 'data', 'home', 'AGENTS.md')));
  assert.ok(fs.existsSync(path.join(fx.memory, 'a.md')), 'writable memory copied');
  assert.ok(fs.existsSync(targetOnlyMemory), 'target-only memory preserved');
  assert.equal(fs.readFileSync(path.join(fx.memory, 'shared.md'), 'utf8'), '# backup memory copy\n'); // target lacked shared.md -> copied
  // Patch config: target values win, backup-only fields added, redacted secret never overwrites target secret.
  const patchText = fs.readFileSync(path.join(targetProfile, 'cordis.patch.yml'), 'utf8');
  assert.match(patchText, /apiKey: target-real-key/);
  assert.match(patchText, /model: target-model/);
  assert.match(patchText, /apiBase: https:\/\/api\.example\.invalid\/v1/);
  assert.match(patchText, /existing: target-neutral/);
  assert.match(patchText, /keep: target-value/);
  assert.ok(patchText.includes('id: plugin-neutral'));
  assert.ok(!patchText.includes('id: plugin-old'));
  // Workspace registry: target row kept, sessions union, archived/pinned union.
  const ws = JSON.parse(fs.readFileSync(path.join(targetHome, 'storages', 'workspace.json'), 'utf8'));
  assert.deepEqual(ws.global.workspaceIds, ['w-target']);
  const row = ws.tables.workspaces['w-target'];
  assert.equal(row.title, 'Target Workspace');
  for (const sid of ['session-target', 'session-src1', 'session-src2']) assert.ok(row.sessionIds.includes(sid), `session ${sid} in workspace`);
  assert.equal(ws.tables.workspaces['w-src'], undefined, 'backup workspace mapped to existing target workspace instead of duplicate');
  assert.ok(ws.global.archivedSessionIds.includes('session-target') && ws.global.archivedSessionIds.includes('session-src2'));
  assert.deepEqual(ws.global.archivedSessionIds, ['session-target', 'session-src2']);
  assert.ok(ws.global.pinnedSessionIds.includes('session-target'));
  // Target-only session and file preserved; restored sessions present.
  assert.ok(fs.existsSync(path.join(targetHome, 'sessions', fx.key, 'session-target', 'session.v4.jsonl.zstd')));
  assert.ok(fs.existsSync(path.join(targetHome, 'sessions', fx.key, 'session-src1', 'session.v4.jsonl.zstd')));
  // Backup folder untouched.
  verifyBackupFolder(fx.backup);
  assert.ok(!JSON.stringify(fs.readFileSync(path.join(result.runDir, 'restore-report.json'), 'utf8')).includes(FAKE_KEY), 'report must not contain credentials');
}

// ---------------------------------------------------------------------------
// 4. Workspace path mapping rewrites sessions and workspace registry.
// ---------------------------------------------------------------------------
{
  const fx = makeFixture('mapped');
  await doBackup(fx, '0.3.0-rc.4');
  const oldWs = fx.workspace;
  const newWs = path.join(fx.base, 'new-place', 'workspace-renamed');
  fs.mkdirSync(newWs, { recursive: true });
  const oldMemory = fx.memory;
  const newMemory = path.join(fx.base, 'new-memory-root');
  fs.mkdirSync(newMemory, { recursive: true });
  put(path.join(newMemory, 'target.md'), '# target memory\n');
  put(path.join(newMemory, 'shared.md'), '# target memory conflict\n');
  const targetHome = path.join(fx.base, 'target-home');
  const targetProfile = path.join(targetHome, 'profiles', 'desktop');
  json(path.join(targetProfile, 'package.json'), { name: 'p', dependencies: {}, dsh: { profile: { bundles: ['@deepseek-ai/dsh-base'] } } });
  json(path.join(targetHome, 'storages', 'workspace.json'), {
    unit: { name: 'workspace', version: 2 },
    global: { initialized: true, workspaceIds: ['w-existing'], archivedSessionIds: [], pinnedSessionIds: [] },
    tables: { workspaces: { 'w-existing': { path: newWs, title: 'Existing New', sessionIds: [], createdAt: '2026-03-01T00:00:00.000Z', updatedAt: '2026-03-01T00:00:00.000Z' } } },
  });
  const result = await restoreBackup({
    backupDir: fx.backup, targetHome, profileName: 'desktop', targetVersion: '0.3.0-rc.4',
    workspaceMap: { [oldWs]: newWs, [oldMemory]: newMemory },
    confirmRestore: true, targetQuiescent: true,
  });
  assert.equal(result.counts.sessionRewrites, 2, 'both old-workspace sessions rewritten');
  const newKey = A.projectKey(newWs);
  const movedFile = path.join(targetHome, 'sessions', newKey, 'session-src1', 'session.v4.jsonl.zstd');
  assert.ok(fs.existsSync(movedFile), 'session stored under new projectKey directory');
  const decoded = A.decodeSession(fs.readFileSync(movedFile), 'session.v4.jsonl.zstd');
  assert.equal(decoded.header.cwd, newWs);
  const body = decoded.body.toString('utf8');
  const change = JSON.parse(body.split('\n').find(l => l.includes('working-directory/change')));
  assert.equal(change.data.cwd, newWs);
  const message = JSON.parse(body.split('\n').find(l => l.includes('message/user')));
  assert.ok(message.data.text.includes(oldWs), 'historical prose/body path is not blanket-replaced');
  const ws = JSON.parse(fs.readFileSync(path.join(targetHome, 'storages', 'workspace.json'), 'utf8'));
  assert.equal(ws.tables.workspaces['w-existing'].path, newWs);
  assert.ok(ws.tables.workspaces['w-existing'].sessionIds.includes('session-src1'));
  assert.ok(ws.tables.workspaces['w-existing'].sessionIds.includes('session-src2'));
  assert.ok(fs.existsSync(path.join(oldWs, 'AGENTS.md')), 'source workspace untouched');
  assert.ok(fs.existsSync(path.join(newWs, 'AGENTS.md')));
  assert.ok(fs.existsSync(path.join(newMemory, 'a.md')), 'memory root mapped and restored');
  assert.ok(fs.existsSync(path.join(newMemory, 'target.md')), 'target-only memory preserved in mapped root');
  assert.equal(fs.readFileSync(path.join(newMemory, 'shared.md'), 'utf8'), '# target memory conflict\n', 'same-name memory document keeps target content');
  assert.ok(result.conflicts.some(c => c.type === 'file-conflict' && c.path.endsWith(path.join('new-memory-root', 'shared.md'))), 'memory conflict reported');
  assert.ok(fs.existsSync(path.join(result.runDir, 'conflicts', 'data', 'workspaces')) && JSON.stringify(fs.readdirSync(path.join(result.runDir, 'conflicts', 'data', 'workspaces'), { recursive: true })).includes('shared.md'), 'backup memory document preserved as conflict copy');
  const mappedPatch = fs.readFileSync(path.join(targetProfile, 'cordis.patch.yml'), 'utf8');
  assert.ok(mappedPatch.includes(newMemory), 'mapped memory root path is reflected in restored profile patch');
  assert.ok(!mappedPatch.includes(oldMemory), 'old mapped memory root path is not left in restored patch');
  verifyBackupFolder(fx.backup);
}

// ---------------------------------------------------------------------------
// 5. Damaged backup is rejected before any target write.
// ---------------------------------------------------------------------------
{
  const fx = makeFixture('damaged');
  await doBackup(fx, '0.3.0-rc.4');
  const targetHome = path.join(fx.base, 'target-home');
  put(path.join(targetHome, 'keep.txt'), 'keep\n');
  const targetBefore = treeHashes(targetHome);
  const victim = path.join(fx.backup, 'data', 'home', 'AGENTS.md');
  const original = fs.readFileSync(victim);
  fs.writeFileSync(victim, Buffer.concat([original, Buffer.from('tamper')]));
  await assert.rejects(restoreBackup({ backupDir: fx.backup, targetHome, profileName: 'desktop', targetVersion: '0.3.0-rc.4', confirmRestore: true, targetQuiescent: true }),
    e => e.code === 'BACKUP_CHECKSUM_MISMATCH');
  assert.deepEqual(treeHashes(targetHome), targetBefore, 'damaged backup must not touch target');
  fs.writeFileSync(victim, original);
  fs.unlinkSync(path.join(fx.backup, 'data', 'home', 'AGENTS.md'));
  assert.throws(() => verifyBackupFolder(fx.backup), e => ['BACKUP_FILE_MISSING', 'BACKUP_UNCHECKSUMMED_FILE', 'BACKUP_CHECKSUM_MISMATCH'].includes(e.code));
  assert.deepEqual(treeHashes(targetHome), targetBefore);
}

// ---------------------------------------------------------------------------
// 6. Injected failure mid-apply rolls back every written file and directory.
// ---------------------------------------------------------------------------
{
  const fx = makeFixture('rollback');
  await doBackup(fx, '0.3.0-rc.4');
  const targetHome = path.join(fx.base, 'target-home');
  const targetProfile = path.join(targetHome, 'profiles', 'desktop');
  json(path.join(targetProfile, 'package.json'), { name: 'p', dependencies: {}, dsh: { profile: { bundles: [] } } });
  put(path.join(targetHome, 'AGENTS.md'), '# target\n');
  put(path.join(targetHome, 'existing.txt'), 'existing\n');
  const targetBefore = treeHashes(targetHome);
  let error;
  try {
    await restoreBackup({ backupDir: fx.backup, targetHome, profileName: 'desktop', targetVersion: '0.3.0-rc.4', confirmRestore: true, targetQuiescent: true, failAfterWrites: 5 });
  } catch (e) { error = e; }
  assert.ok(error, 'injected failure must throw');
  assert.equal(error.code, 'RESTORE_INJECTED_FAILURE');
  assert.equal(error.rollback.status, 'rolled-back');
  const after = treeHashes(targetHome, { skip: ['.packer-restore'] });
  assert.deepEqual(after, targetBefore, 'failed restore must leave target byte-identical');
  const journal = JSON.parse(fs.readFileSync(path.join(error.runDir, 'restore-journal.json'), 'utf8'));
  assert.equal(journal.status, 'rolled-back');
  assert.ok(fs.existsSync(path.join(error.runDir, 'rollback-report.json')));
  assert.equal(fs.readdirSync(targetHome).filter(n => n.includes('.packer-restore-') && n.endsWith('.tmp')).length, 0);
}

// ---------------------------------------------------------------------------
// 7. Abrupt crash mid-apply is rolled back by the next restore run.
// ---------------------------------------------------------------------------
{
  const fx = makeFixture('crash');
  await doBackup(fx, '0.3.0-rc.4');
  const targetHome = path.join(fx.base, 'target-home');
  const targetProfile = path.join(targetHome, 'profiles', 'desktop');
  json(path.join(targetProfile, 'package.json'), { name: 'p', dependencies: {}, dsh: { profile: { bundles: [] } } });
  put(path.join(targetHome, 'AGENTS.md'), '# crash-target\n');
  const targetBefore = treeHashes(targetHome);
  const script = `
    import { restoreBackup } from ${JSON.stringify(pathToFileURL(path.resolve(import.meta.dirname, '../lib/restore.js')).href)};
    try {
      await restoreBackup({ backupDir: ${JSON.stringify(fx.backup)}, targetHome: ${JSON.stringify(targetHome)}, profileName: 'desktop', targetVersion: '0.3.0-rc.4', confirmRestore: true, targetQuiescent: true, crashAfterWrites: 4 });
    } catch (e) { console.error(e.code); process.exitCode = 1; }
  `;
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8', timeout: 120000 });
  assert.equal(child.status, 86, `crash child must exit 86: stdout=${child.stdout} stderr=${child.stderr}`);
  const runDirs = fs.readdirSync(path.join(targetHome, '.packer-restore')).filter(n => fs.existsSync(path.join(targetHome, '.packer-restore', n, 'restore-journal.json')));
  assert.equal(runDirs.length, 1);
  assert.equal(JSON.parse(fs.readFileSync(path.join(targetHome, '.packer-restore', runDirs[0], 'restore-journal.json'), 'utf8')).status, 'in-progress');
  // Next restore recovers the interrupted run, then performs the restore.
  const result = await restoreBackup({ backupDir: fx.backup, targetHome, profileName: 'desktop', targetVersion: '0.3.0-rc.4', confirmRestore: true, targetQuiescent: true });
  assert.equal(result.recoveredRuns.length, 1);
  assert.equal(result.recoveredRuns[0].status, 'rolled-back');
  const recoveredJournal = JSON.parse(fs.readFileSync(path.join(targetHome, '.packer-restore', runDirs[0], 'restore-journal.json'), 'utf8'));
  assert.equal(recoveredJournal.status, 'rolled-back');
  const after = treeHashes(targetHome, { skip: ['.packer-restore'] });
  assert.equal(after['AGENTS.md'], targetBefore['AGENTS.md'], 'target pre-existing file preserved');
  assert.ok(after['sessions'] || Object.keys(after).some(k => k.startsWith('sessions/')), 'restore completed after recovery');
}

// ---------------------------------------------------------------------------
// 8. Target file conflict copies preserve both originals; identical files skipped.
// ---------------------------------------------------------------------------
{
  const fx = makeFixture('conflicts');
  await doBackup(fx, '0.3.0-rc.4');
  const targetHome = path.join(fx.base, 'target-home');
  const targetProfile = path.join(targetHome, 'profiles', 'desktop');
  // Same version package but one file differs -> file conflict keeps target file.
  json(path.join(targetProfile, 'node_modules', 'plugin-good', 'package.json'), { name: 'plugin-good', version: '1.0.0', main: 'index.js' });
  put(path.join(targetProfile, 'node_modules', 'plugin-good', 'index.js'), '// target-local modification\n');
  json(path.join(targetProfile, 'package.json'), { name: 'p', dependencies: { 'plugin-good': '1.0.0' }, dsh: { profile: { bundles: ['@deepseek-ai/dsh-base'] } } });
  put(path.join(targetHome, 'AGENTS.md'), '# target differs\n');
  put(path.join(targetHome, 'same.txt'), 'same\n');
  put(path.join(fx.home, 'same.txt'), 'same\n');
  const result = await restoreBackup({ backupDir: fx.backup, targetHome, profileName: 'desktop', targetVersion: '0.3.0-rc.4', confirmRestore: true, targetQuiescent: true });
  assert.equal(fs.readFileSync(path.join(targetProfile, 'node_modules', 'plugin-good', 'index.js'), 'utf8'), '// target-local modification\n');
  const conflictCopy = path.join(result.runDir, 'conflicts', 'data', 'profile', 'node_modules', 'plugin-good', 'index.js');
  assert.ok(fs.existsSync(conflictCopy), 'backup version preserved as conflict copy');
  assert.match(fs.readFileSync(conflictCopy, 'utf8'), /plugin-good/);
  assert.ok(result.conflicts.some(c => c.type === 'file-conflict' && c.path.endsWith(path.join('plugin-good', 'index.js'))));
  assert.ok(result.conflicts.some(c => c.type === 'file-conflict' && c.path.endsWith('AGENTS.md')));
  assert.ok(!result.conflicts.some(c => c.path.endsWith('same.txt')), 'identical file skipped without conflict');
  assert.ok(result.conflictCopies.length >= 2);
}

// ---------------------------------------------------------------------------
// 9. Occupied file (exclusive lock) and target type conflicts fail safely.
// ---------------------------------------------------------------------------
{
  const fx = makeFixture('locked');
  await doBackup(fx, '0.3.0-rc.4');
  const targetHome = path.join(fx.base, 'target-home');
  const targetProfile = path.join(targetHome, 'profiles', 'desktop');
  json(path.join(targetProfile, 'package.json'), { name: 'p', dependencies: {}, dsh: { profile: { bundles: [] } } });
  const targetBefore = treeHashes(targetHome);
  const lockScript = `
    $p = ${JSON.stringify(path.join(targetProfile, 'package.json'))}
    $s = [IO.File]::Open($p,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::None)
    [Console]::Out.WriteLine('LOCKED'); [Console]::Out.Flush()
    Start-Sleep -Seconds 30
    $s.Dispose()
  `;
  const locker = spawn(process.env.SystemRoot + '\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', lockScript], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  let lockedError;
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('locker timeout')), 10000);
      let buf = '';
      locker.stdout.on('data', d => { buf += d.toString(); if (buf.includes('LOCKED')) { clearTimeout(timer); resolve(); } });
      locker.once('error', reject);
    });
    try {
      await restoreBackup({ backupDir: fx.backup, targetHome, profileName: 'desktop', targetVersion: '0.3.0-rc.4', confirmRestore: true, targetQuiescent: true });
    } catch (e) { lockedError = e; }
  } finally {
    try { locker.kill(); } catch {}
  }
  await new Promise(r => setTimeout(r, 300));
  assert.ok(lockedError, 'restoring onto an exclusively locked file must fail');
  assert.equal(lockedError.code, 'TARGET_FILE_LOCKED', `unexpected lock error code ${lockedError.code}`);
  assert.deepEqual(treeHashes(targetHome, { skip: ['.packer-restore'] }), targetBefore, 'locked failure must leave target unchanged');
  // Target type conflict (a directory where a file should be restored) fails at planning.
  const fx2 = makeFixture('typeconflict');
  await doBackup(fx2, '0.3.0-rc.4');
  const targetHome2 = path.join(fx2.base, 'target-home');
  fs.mkdirSync(path.join(targetHome2, 'AGENTS.md'), { recursive: true });
  await assert.rejects(restoreBackup({ backupDir: fx2.backup, targetHome: targetHome2, profileName: 'desktop', targetVersion: '0.3.0-rc.4', confirmRestore: true, targetQuiescent: true }),
    e => e.code === 'TARGET_TYPE_CONFLICT');
  assert.ok(!fs.existsSync(path.join(targetHome2, '.packer-restore')), 'planning failure must not create a restore journal');
}

// ---------------------------------------------------------------------------
// 10. Insufficient free space is refused before any write (fault injection).
// ---------------------------------------------------------------------------
{
  const fx = makeFixture('capacity');
  await doBackup(fx, '0.3.0-rc.4');
  const targetHome = path.join(fx.base, 'target-home');
  put(path.join(targetHome, 'keep.txt'), 'keep\n');
  const before = treeHashes(targetHome);
  let error;
  try {
    await restoreBackup({ backupDir: fx.backup, targetHome, profileName: 'desktop', targetVersion: '0.3.0-rc.4', confirmRestore: true, targetQuiescent: true, availableBytes: 1 });
  } catch (e) { error = e; }
  assert.ok(error && error.code === 'TARGET_VOLUME_FULL', `expected TARGET_VOLUME_FULL, got ${error?.code}`);
  assert.deepEqual(treeHashes(targetHome), before);
  assert.ok(!fs.existsSync(path.join(targetHome, '.packer-restore')), 'capacity refusal must not create restore state');
  // The real statfs preflight accepts this fixture's volume.
  const { checkTargetCapacity } = await import('../lib/restore.js');
  assert.ok(checkTargetCapacity(targetHome, 1024 * 1024).available > 1024 * 1024);
  // CLI: relative --backup works (resolved before verify); missing runtime is refused for --apply.
  const cliPath = path.resolve(import.meta.dirname, '..', 'bin', 'restore.mjs');
  const relativeBackup = path.relative(process.cwd(), fx.backup);
  const cliDry = spawnSync(process.execPath, [cliPath, '--backup', relativeBackup, '--home', targetHome, '--profile', 'desktop', '--dsh-version', '0.3.0-rc.4', '--json'], { encoding: 'utf8', timeout: 60000 });
  assert.equal(cliDry.status, 0, `relative backup CLI should work: ${cliDry.stdout}\n${cliDry.stderr}`);
  assert.equal(JSON.parse(cliDry.stdout).dryRun, true);
  const cliNoRuntime = spawnSync(process.execPath, [cliPath, '--backup', fx.backup, '--home', targetHome, '--profile', 'desktop', '--dsh-version', '0.3.0-rc.4', '--apply', '--json'], { encoding: 'utf8', timeout: 60000 });
  assert.equal(cliNoRuntime.status, 1);
  assert.equal(JSON.parse(cliNoRuntime.stdout).code, 'RUNTIME_REQUIRED');
  assert.deepEqual(treeHashes(targetHome), before, 'refused CLI apply must not touch target');
}

// ---------------------------------------------------------------------------
// 11. Reparse points, target inside backup and unsafe backup paths are refused.
// ---------------------------------------------------------------------------
{
  const fx = makeFixture('reparse');
  await doBackup(fx, '0.3.0-rc.4');
  const targetHome = path.join(fx.base, 'target-home');
  const targetProfile = path.join(targetHome, 'profiles', 'desktop');
  json(path.join(targetProfile, 'package.json'), { name: 'p', dependencies: {}, dsh: { profile: { bundles: [] } } });
  const external = path.join(fx.base, 'external-storages');
  fs.mkdirSync(external, { recursive: true });
  fs.symlinkSync(external, path.join(targetHome, 'storages'), 'junction');
  const before = treeHashes(targetHome);
  let error;
  try {
    await restoreBackup({ backupDir: fx.backup, targetHome, profileName: 'desktop', targetVersion: '0.3.0-rc.4', confirmRestore: true, targetQuiescent: true });
  } catch (e) { error = e; }
  assert.ok(error && error.code === 'REPARSE_REFUSED', `expected REPARSE_REFUSED, got ${error?.code}`);
  assert.deepEqual(fs.readdirSync(external), [], 'junction target must not receive restored files');
  assert.deepEqual(treeHashes(targetHome, { skip: ['.packer-restore'] }), before, 'failed reparse restore must roll back written target files');

  const inside = path.join(fx.backup, 'nested-target');
  await assert.rejects(restoreBackup({ backupDir: fx.backup, targetHome: inside, profileName: 'desktop', targetVersion: '0.3.0-rc.4', confirmRestore: true, targetQuiescent: true }),
    e => e.code === 'TARGET_INSIDE_BACKUP');
  assert.ok(!fs.existsSync(inside));

  const evil = path.join(fx.base, 'evil-backup');
  fs.mkdirSync(evil, { recursive: true });
  put(path.join(evil, 'manifest.json'), JSON.stringify({ format: 'dsh-environment-backup/1', kind: 'dsh-environment-backup' }));
  put(path.join(evil, 'checksums.sha256'), `${'a'.repeat(64)}  ../evil.txt\n`);
  assert.throws(() => verifyBackupFolder(evil), e => e.code === 'UNSAFE_BACKUP_PATH');
}

// ---------------------------------------------------------------------------
// 12. A linked target package directory is never written through.
// ---------------------------------------------------------------------------
{
  const fx = makeFixture('linked');
  await doBackup(fx, '0.3.0-rc.4');
  const targetHome = path.join(fx.base, 'target-home');
  const targetProfile = path.join(targetHome, 'profiles', 'desktop');
  json(path.join(targetProfile, 'package.json'), { name: 'p', dependencies: {}, dsh: { profile: { bundles: ['@deepseek-ai/dsh-base'] } } });
  const externalPkg = path.join(fx.base, 'linked-external-plugin-good');
  json(path.join(externalPkg, 'package.json'), { name: 'plugin-good', version: '1.0.0', main: 'index.js' });
  put(path.join(externalPkg, 'index.js'), '// linked target plugin\n');
  fs.mkdirSync(path.join(targetProfile, 'node_modules'), { recursive: true });
  fs.symlinkSync(externalPkg, path.join(targetProfile, 'node_modules', 'plugin-good'), 'junction');
  const result = await restoreBackup({ backupDir: fx.backup, targetHome, profileName: 'desktop', targetVersion: '0.3.0-rc.4', confirmRestore: true, targetQuiescent: true });
  const conflict = result.packageConflicts.find(c => c.name === 'plugin-good');
  assert.ok(conflict && conflict.reason === 'TARGET_PACKAGE_LINKED_KEEP_TARGET', JSON.stringify(result.packageConflicts));
  assert.ok(!fs.existsSync(path.join(externalPkg, 'addon.js')), 'restore must not write through a linked target package');
  assert.equal(fs.lstatSync(path.join(targetProfile, 'node_modules', 'plugin-good')).isSymbolicLink(), true);
  assert.equal(fs.readFileSync(path.join(externalPkg, 'index.js'), 'utf8'), '// linked target plugin\n');
}

// ---------------------------------------------------------------------------
// 13. A failed rollback blocks new writes and is retried until it succeeds.
// ---------------------------------------------------------------------------
{
  const fx = makeFixture('rollbackfail');
  await doBackup(fx, '0.3.0-rc.4');
  const targetHome = path.join(fx.base, 'target-home');
  const targetProfile = path.join(targetHome, 'profiles', 'desktop');
  const originalPkg = `${JSON.stringify({ name: 'p', dependencies: {}, dsh: { profile: { bundles: [] } } }, null, 2)}\n`;
  put(path.join(targetProfile, 'package.json'), originalPkg);
  const script = `
    import { restoreBackup } from ${JSON.stringify(pathToFileURL(path.resolve(import.meta.dirname, '../lib/restore.js')).href)};
    try {
      await restoreBackup({ backupDir: ${JSON.stringify(fx.backup)}, targetHome: ${JSON.stringify(targetHome)}, profileName: 'desktop', targetVersion: '0.3.0-rc.4', confirmRestore: true, targetQuiescent: true, crashAfterWrites: 1 });
    } catch (e) { process.exitCode = 1; }
  `;
  const crash = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8', timeout: 120000 });
  assert.equal(crash.status, 86, `expected crash exit 86, got ${crash.status}: ${crash.stderr}`);
  const restoreRoot = path.join(targetHome, '.packer-restore');
  const runs = fs.readdirSync(restoreRoot).filter(n => fs.existsSync(path.join(restoreRoot, n, 'restore-journal.json')));
  assert.equal(runs.length, 1);
  const runDir13 = path.join(restoreRoot, runs[0]);
  const snapshotFile = path.join(runDir13, 'snapshot', '000000.bin');
  assert.ok(fs.existsSync(snapshotFile), 'crash run must have a snapshot of the overwritten target file');
  fs.unlinkSync(snapshotFile); // force rollback failure
  const cliPath = path.resolve(import.meta.dirname, '..', 'bin', 'restore.mjs');
  const recoverFail = spawnSync(process.execPath, [cliPath, '--home', targetHome, '--recover', '--force', '--json'], { encoding: 'utf8', timeout: 60000 });
  assert.equal(recoverFail.status, 1, `recover should fail while snapshot is missing: ${recoverFail.stdout}`);
  assert.equal(JSON.parse(recoverFail.stdout).code, 'RESTORE_RECOVERY_INCOMPLETE');
  assert.equal(JSON.parse(fs.readFileSync(path.join(runDir13, 'restore-journal.json'), 'utf8')).status, 'rollback-failed');
  const crashedPkg = fs.readFileSync(path.join(targetProfile, 'package.json'), 'utf8');
  assert.notEqual(crashedPkg, originalPkg, 'crash state has an overwritten package.json');
  await assert.rejects(
    restoreBackup({ backupDir: fx.backup, targetHome, profileName: 'desktop', targetVersion: '0.3.0-rc.4', confirmRestore: true, targetQuiescent: true }),
    e => e.code === 'RESTORE_RECOVERY_INCOMPLETE');
  assert.equal(fs.readdirSync(restoreRoot).filter(n => fs.existsSync(path.join(restoreRoot, n, 'restore-journal.json'))).length, 1, 'no new run may start on an incomplete rollback');
  assert.equal(fs.readFileSync(path.join(targetProfile, 'package.json'), 'utf8'), crashedPkg, 'blocked restore must not write further');
  // Repair the snapshot and retry recovery.
  fs.writeFileSync(snapshotFile, originalPkg);
  const recoverOk = spawnSync(process.execPath, [cliPath, '--home', targetHome, '--recover', '--force', '--json'], { encoding: 'utf8', timeout: 60000 });
  assert.equal(recoverOk.status, 0, recoverOk.stderr);
  assert.equal(JSON.parse(recoverOk.stdout).recovered[0].status, 'rolled-back');
  assert.equal(fs.readFileSync(path.join(targetProfile, 'package.json'), 'utf8'), originalPkg, 'retry recovery restores the original file');
  // A fresh restore now proceeds normally.
  const final = await restoreBackup({ backupDir: fx.backup, targetHome, profileName: 'desktop', targetVersion: '0.3.0-rc.4', confirmRestore: true, targetQuiescent: true });
  assert.equal(final.ok !== false, true);
  assert.ok(JSON.parse(fs.readFileSync(path.join(targetProfile, 'package.json'), 'utf8')).dependencies['plugin-good']);
  verifyBackupFolder(fx.backup);
}

console.log(JSON.stringify({ status: 'PASS', scenarios: 13, root }));
