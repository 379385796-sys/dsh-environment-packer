// v0.8.0 Agent-layer integration: data-specific README, enriched indexes,
// relationships, verification assertions, and the local-package audit fix.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { createFolderBackup } from '../lib/folder-backup.js';
import { packToTgz } from '../lib/tgz.js';

const { projectKey } = createRequire(import.meta.url)('../assets/backup-data.cjs');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'packer-v080-agent-'));
const home = path.join(root, 'home');
const profile = path.join(home, 'profiles', 'desktop');
const wsA = path.join(root, 'workspace-a');
const wsB = path.join(root, 'workspace-b');
const out = path.join(root, 'out');
const FAKE = 'sk-v080-0123456789abcdef-FAKE';

const put = (file, content) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, content); };
const json = (file, value) => put(file, `${JSON.stringify(value, null, 2)}\n`);

function writeSession({ dirKey, id, cwd, title, userText = 'hello', compress = true }) {
  const header = { type: 'session', version: 4, id, cwd, ...(title ? { title } : {}) };
  const events = [
    { type: 'session/start', data: { at: 1 } },
    { type: 'message/user', data: { text: userText } },
    { type: 'message/assistant', data: { text: 'reply' } },
  ];
  const plain = Buffer.concat([Buffer.from(`${JSON.stringify(header)}\n`), ...events.map(e => Buffer.from(`${JSON.stringify(e)}\n`))]);
  const file = path.join(home, 'sessions', dirKey, id, `session.v4.jsonl${compress ? '.zstd' : ''}`);
  put(file, compress ? zlib.zstdCompressSync(plain) : plain);
  return { id, cwd };
}

const UUID_A = '11111111-1111-4111-8111-111111111111';
const UUID_B = '22222222-2222-4222-8222-222222222222';
const keyA = projectKey(wsA), keyB = projectKey(wsB);

fs.mkdirSync(out, { recursive: true });
fs.mkdirSync(wsA, { recursive: true });
fs.mkdirSync(wsB, { recursive: true });
put(path.join(wsA, 'AGENTS.md'), '# A\n');
put(path.join(wsA, '.dsh/skills/demo/SKILL.md'), '# demo\n');
put(path.join(wsA, '.dsh/dsh-memory/sessions/a.jsonl'), '{"v":1,"d":1,"e":[]}\n');
put(path.join(wsA, '.dsh-memory/scope.json'), '{"scope":"a"}\n');
put(path.join(wsB, 'AGENTS.md'), '# B\n');

// Local package with a normal npm-style `package/` directory entry.
const localStage = path.join(root, 'local-stage');
put(path.join(localStage, 'package/package.json'), JSON.stringify({ name: 'plugin-local', version: '1.0.0', main: 'index.js' }));
put(path.join(localStage, 'package/index.js'), 'export default {};\n');
put(path.join(localStage, 'package/cordis.patch.yml'), '- insert:\n    - id: plugin-local\n      name: plugin-local\n');
fs.mkdirSync(path.join(profile, 'local-packages'), { recursive: true });
const localTgz = path.join(profile, 'local-packages', 'plugin-local-1.0.0.tgz');
await packToTgz(localStage, localTgz);

json(path.join(profile, 'package.json'), {
  name: 'dsh-profile-desktop', private: true,
  dependencies: {
    'plugin-good': '1.0.0', 'plugin-bad': '1.0.0', 'plugin-disabled': '2.0.0', 'plugin-local': 'file:./local-packages/plugin-local-1.0.0.tgz',
  },
  dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', 'plugin-good', 'plugin-bad', 'plugin-disabled', 'plugin-local'] } },
});
const plugin = (name, extra = {}) => ({
  name, version: extra.version ?? '1.0.0', type: 'module', main: 'index.js',
  dsh: { bundle: { patch: './cordis.patch.yml' } }, ...extra,
});
json(path.join(profile, 'node_modules/plugin-good/package.json'), plugin('plugin-good', { engines: { dsh: '>=0.3.0-rc.1 <0.4.0-0' }, exports: { '.': './index.js', './src/*': './src/*' } }));
put(path.join(profile, 'node_modules/plugin-good/index.js'), 'export default {};\n');
put(path.join(profile, 'node_modules/plugin-good/cordis.patch.yml'), '- insert:\n    - id: plugin-good\n      name: plugin-good\n');
json(path.join(profile, 'node_modules/plugin-bad/package.json'), plugin('plugin-bad', { engines: { dsh: '>=0.2.1-rc.1 <0.3.0-0' } }));
put(path.join(profile, 'node_modules/plugin-bad/index.js'), 'export default {};\n');
put(path.join(profile, 'node_modules/plugin-bad/cordis.patch.yml'), '- insert:\n    - id: plugin-bad\n      name: plugin-bad\n');
json(path.join(profile, 'node_modules/plugin-disabled/package.json'), plugin('plugin-disabled', { version: '2.0.0', peerDependencies: { '@deepseek-ai/dsh-core': '>=0.3.0-rc.4 <0.4.0-0' } }));
put(path.join(profile, 'node_modules/plugin-disabled/index.js'), 'export default {};\n');
put(path.join(profile, 'node_modules/plugin-disabled/cordis.patch.yml'), '- insert:\n    - id: plugin-disabled\n      name: plugin-disabled\n');
json(path.join(profile, 'node_modules/plugin-local/package.json'), { name: 'plugin-local', version: '1.0.0', main: 'index.js' });
put(path.join(profile, 'node_modules/plugin-local/index.js'), 'export default {};\n');
put(path.join(profile, 'node_modules/plugin-local/cordis.patch.yml'), '- insert:\n    - id: plugin-local\n      name: plugin-local\n');
put(path.join(profile, 'cordis.patch.yml'), [
  // A preset-scoped nested entry (disabled there) must not mark the profile-wide plugin as disabled.
  '- insert:', '    - id: preset-demo', '      name: "@deepseek-ai/dsh-agent-preset"', '      config:', '        plugins:',
  '          - id: plugin-good', '            name: plugin-good', '            disabled: true', '',
  '- id: plugin-good', '  name: plugin-good', '  config:', '    apiKey: ' + FAKE, '    model: keep-model', '',
  '- id: plugin-bad', '  name: plugin-bad', '  config:', '    legacy: true', '',
  '- id: plugin-disabled', '  name: plugin-disabled', '  disabled: true', '  config:', '    theme: ocean', '',
  '- id: plugin-local', '  name: plugin-local', '  config:', '    workspace: default', '',
  '- id: ghost', '  name: ghost-plugin', '  config:', '    note: not installed', '',
].join('\n'));
// Historical config copies must be redacted/excluded like their originals.
put(path.join(profile, 'cordis.patch.yml.bak-20261114-194433'), `- id: plugin-good\n  config:\n    apiKey: ${FAKE}\n    model: bak-model\n`);
put(path.join(home, '.credentials.yaml.bak-20261114'), `token: ${FAKE}\n`);

json(path.join(home, 'storages/workspace.json'), {
  unit: { name: 'workspace', version: 2 },
  global: { initialized: true, defaultWorkspaceId: UUID_A, workspaceIds: [UUID_A, UUID_B], archivedSessionIds: ['session-3'], pinnedSessionIds: ['session-1'] },
  tables: {
    workspaces: {
      [UUID_A]: { path: wsA, title: 'Workspace A', sessionIds: ['session-1', 'session-2', 'session-6'], createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-02T00:00:00Z' },
      [wsB.toLowerCase()]: { path: wsB, title: 'Workspace B', sessionIds: ['session-3', 'session-4', 'session-8'], createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-02T00:00:00Z' },
    },
  },
});
// Session 1: projcache title, pinned, workspace UUID, attachments + rewind + projcache.
writeSession({ dirKey: keyA, id: 'session-1', cwd: wsA, title: 'Header fallback', userText: 'first' });
json(path.join(home, 'storages/session_projcache/sessions/session-1.json'), { sessionId: 'session-1', title: 'Projcache Title', updatedAt: '2026-12-01T00:00:00Z' });
put(path.join(home, 'attachments/session-1/outline.md'), '# outline\n');
json(path.join(home, 'rewind-snapshots/session-1/001.json'), { at: 1 });
// Session 2: header title, no projcache.
writeSession({ dirKey: keyA, id: 'session-2', cwd: wsA, title: 'Header Title' });
// Session 3: no title anywhere -> null (Packer never derives titles from message text), archived.
writeSession({ dirKey: keyB, id: 'session-3', cwd: wsB, userText: 'First user message title' });
// Session 4: physical projectKey mismatch.
writeSession({ dirKey: '--E-old-place--', id: 'session-4', cwd: wsB, title: 'Moved Session' });
// Session 5: unassigned workspace.
writeSession({ dirKey: projectKey(path.join(root, 'orphan')), id: 'session-5', cwd: path.join(root, 'orphan'), title: 'Orphan' });
// Session 6: real DSH 0.3 projection-cache v7 schema (record.rows.title.val).
writeSession({ dirKey: keyA, id: 'session-6', cwd: wsA });
json(path.join(home, 'storages/session_projcache/sessions/session-6.json'), { version: 7, record: { identity: { cwd: wsA }, rows: { title: { ver: 1, seq: 3, val: 'V7 Projcache Title' }, sessionListMetadata: { ver: 1, seq: 3, val: { blank: false, lastPromptAt: 1797084546822 } } } } });
// Session 7: a hostile header id must not read a projection cache outside sessions/.
writeSession({ dirKey: keyA, id: 'session-7', cwd: wsA });
const s7file = path.join(home, 'sessions', keyA, 'session-7', 'session.v4.jsonl.zstd');
{
  const plain = Buffer.from(`${JSON.stringify({ type: 'session', version: 4, id: '../evil', cwd: wsA })}\n{"type":"session/start","data":{}}\n`);
  put(s7file, zlib.zstdCompressSync(plain));
}
json(path.join(home, 'storages/session_projcache/evil.json'), { title: 'ESCAPED TITLE', updatedAt: '2026-01-01T00:00:00Z' });
// Session 8: Windows case-only path difference (same directory, different spelling).
const wsBCase = wsB.replace(/workspace-b$/i, 'WORKSPACE-B');
writeSession({ dirKey: keyB, id: 'session-8', cwd: wsBCase, title: 'Case Only' });
put(path.join(home, 'memory/writing-notes.md'), '# notes\n');
json(path.join(home, 'storages/plugin-good/state.json'), { apiKey: FAKE, theme: 'dark' });
json(path.join(home, 'storages/plugin-good-state/x.json'), { theme: 'light' });
put(path.join(home, 'storages/session_projcache/sessions/notes.txt'), 'not json\n');

const target = path.join(out, 'DSH-Backup-v080');
const result = await createFolderBackup({
  homeDir: home, profileDir: profile, profileName: 'desktop', target, dshVersion: '0.3.0-rc.4',
  confirmPrivate: true, sourceQuiescent: true,
});
assert.equal(result.verified, true);
const p = rel => path.join(target, rel.split('/').join(path.sep));
const readJson = rel => JSON.parse(fs.readFileSync(p(rel), 'utf8'));

// 1. Old contract still present; new additive files exist.
for (const rel of ['README.md', 'manifest.json', 'checksums.sha256', 'docs/01-restore.md', 'docs/02-data-map.md', 'docs/03-sessions.md', 'docs/04-plugins.md', 'docs/05-limits.md', 'index/summary.json', 'index/sessions.json', 'index/workspaces.json', 'index/plugins.json', 'index/relationships.json', 'index/verification.json', 'meta/source.json', 'meta/coverage.json']) {
  assert.ok(fs.existsSync(p(rel)), `missing ${rel}`);
}
const manifest = readJson('manifest.json');
assert.equal(manifest.format, 'dsh-environment-backup/1');
assert.equal(manifest.packer.version, '0.8.2');
assert.equal(manifest.counts.files + 2, manifest.counts.totalFiles);
assert.equal(manifest.counts.checksumEntries, manifest.counts.files + 1);
assert.equal(manifest.gapsSummary.total, manifest.gaps.length);
assert.equal(manifest.agentInterface.entry, 'README.md');
assert.equal(manifest.entryPoints.verification, 'index/verification.json');
assert.ok(!manifest.gaps.some(g => g.code === 'PLUGIN_RUNTIME_FILE_MISSING'), 'unshipped wildcard exports must not be a coverage gap');

// 2. README is data-specific, short, and points at the new layer.
const readme = fs.readFileSync(p('README.md'), 'utf8');
assert.ok(readme.length < 6000, `README too long: ${readme.length}`);
for (const phrase of ['manifest.json', 'docs/01-restore.md', 'API Key', 'index/plugins.json', 'index/verification.json', 'index/relationships.json', 'plugin-bad', 'incompatible', 'plugin-disabled', '源配置 disabled']) {
  assert.ok(readme.includes(phrase), `README missing: ${phrase}`);
}

// 3. Plugins: compatibility verdicts, disabled state, runtime gap, local tgz, audit false positive fixed.
const plugins = readJson('index/plugins.json');
assert.equal(plugins.testedAgainst, '0.3.0-rc.4');
assert.equal(plugins.compatibilitySummary.compatible, 3);
assert.equal(plugins.compatibilitySummary.incompatible, 1);
assert.equal(plugins.compatibilitySummary.disabledInSource, 1);
const byName = name => plugins.declared.find(x => x.name === name);
assert.equal(byName('plugin-good').compatibility.verdict, 'compatible');
assert.equal(byName('plugin-bad').compatibility.verdict, 'incompatible');
assert.match(byName('plugin-bad').compatibility.evidence, /excludes/);
assert.equal(byName('plugin-disabled').compatibility.verdict, 'compatible');
assert.equal(byName('plugin-disabled').disabledInSourceConfig, true);
assert.equal(byName('plugin-good').inSourceBundles, true);
assert.equal(byName('plugin-good').sourceActivation, 'enabled');
assert.equal(byName('plugin-disabled').sourceActivation, 'disabled');
assert.equal(byName('plugin-bad').sourceActivation, 'enabled');
assert.equal(plugins.compatibilitySummary.notInBundles, 0);
assert.equal(plugins.compatibilitySummary.bundlesKnown, true);
assert.equal(byName('plugin-good').disabledInSourceConfig, false, 'preset-scoped nested disabled entry is not profile-wide');
assert.equal(byName('plugin-good').dshPeers['@deepseek-ai/dsh-core'], undefined);
assert.equal(plugins.compatibilitySummary.unresolvedPatchEntries, 1);
assert.deepEqual(plugins.unresolvedPatchEntries, [{ id: 'ghost', name: 'ghost-plugin' }]);
assert.ok(readme.includes('ghost-plugin'), 'README discloses the unresolved patch entry');
assert.equal(byName('plugin-disabled').dshPeers['@deepseek-ai/dsh-core'], '>=0.3.0-rc.4 <0.4.0-0');
assert.equal(byName('plugin-local').compatibility.verdict, 'compatible');
assert.ok(byName('plugin-local').localTgz.archivePath.endsWith('plugin-local-1.0.0.tgz'));
assert.equal(byName('plugin-local').localTgz.sha256.length, 64);
assert.deepEqual(byName('plugin-local').sourceAuditIssues ?? [], [], 'normal package/ directory entry must not be flagged');
assert.ok(!plugins.configFiles.some(f => f.endsWith('.tgz')), 'local tgz is not a config file');

// 4. Workspaces: UUID key is not a path mismatch; path key still compares; IDs exposed.
const workspaces = readJson('index/workspaces.json');
const wsRows = workspaces.registry.workspaces;
const rowA = wsRows.find(w => w.workspaceId === UUID_A);
const rowB = wsRows.find(w => w.title === 'Workspace B');
assert.equal(rowA.keyKind, 'workspace-id');
assert.equal(rowA.pathMatchesKey, null);
assert.equal(rowA.pathDiffersFromKey, null);
assert.equal(rowA.pathExistsAtSource, true);
assert.equal(rowB.keyKind, 'path');
assert.equal(rowB.pathMatchesKey, true);
assert.equal(rowB.pathDiffersFromKey, false);
assert.deepEqual(workspaces.registry.archivedSessionIds, ['session-3']);
assert.deepEqual(workspaces.registry.pinnedSessionIds, ['session-1']);

// 5. Sessions: titles/source, workspace, archived/pinned, event count, mismatch.
const sessions = readJson('index/sessions.json');
assert.equal(sessions.count, 8);
const s = id => sessions.sessions.find(x => x.sessionId === id);
assert.equal(s('session-1').title, 'Projcache Title');
assert.equal(s('session-1').titleSource, 'projcache');
assert.equal(s('session-1').workspaceId, UUID_A);
assert.equal(s('session-1').workspaceTitle, 'Workspace A');
assert.equal(s('session-1').pinned, true);
assert.equal(s('session-1').archived, false);
assert.equal(s('session-1').eventCount, 3);
assert.equal(s('session-2').title, 'Header Title');
assert.equal(s('session-2').titleSource, 'header');
assert.equal(s('session-3').title, null);
assert.equal(s('session-3').titleSource, 'none');
assert.equal(s('session-3').archived, true);
assert.equal(s('session-3').workspaceTitle, 'Workspace B');
assert.equal(s('session-4').projectKeyMatchesCwd, false);
assert.equal(s('session-4').expectedProjectKey, keyB);
assert.equal(s('session-5').workspaceId, null);
assert.equal(s('session-5').workspaceTitle, null);
assert.equal(s('session-6').title, 'V7 Projcache Title');
assert.equal(s('session-6').titleSource, 'projcache');
assert.equal(s('session-6').updatedAt, new Date(1797084546822).toISOString());
assert.equal(sessions.sessions.find(x => x.directoryName === 'session-7').title, null, 'hostile header id must not read outside the projcache directory');
assert.equal(s('session-8').projectKeyCaseOnlyDifference, true);
assert.equal(s('session-8').projectKeyMatchesCwd, process.platform === 'win32');

// 6. Relationships: related files and scope hints.
const rel = readJson('index/relationships.json');
const rel1 = rel.sessions.find(x => x.sessionId === 'session-1');
assert.equal(rel1.projcache, 'data/home/storages/session_projcache/sessions/session-1.json');
assert.deepEqual(rel1.attachments, ['data/home/attachments/session-1/outline.md']);
assert.deepEqual(rel1.rewindSnapshots, ['data/home/rewind-snapshots/session-1/001.json']);
const relWsA = rel.workspaces.find(w => w.workspaceId === UUID_A);
assert.ok(relWsA.configFiles.some(f => /^data\/workspaces\/workspace-[0-9a-f]{16}\/config\/AGENTS\.md$/.test(f)));
assert.ok(relWsA.configFiles.some(f => f.includes('skills/demo/SKILL.md')));
assert.ok(relWsA.configFiles.some(f => f.includes('.dsh/dsh-memory/sessions/a.jsonl')), 'workspace .dsh plugin data is captured');
assert.ok(manifest.gaps.some(g => g.code === 'WORKSPACE_PLUGIN_DATA_NOT_CAPTURED' && g.critical === false && g.detail.includes('.dsh-memory')), 'other workspace .dsh* entries are disclosed');
assert.equal(manifest.coverage.complete, true, 'disclosure is non-critical');
assert.deepEqual(rel.unassignedSessionIds, ['session-5', '../evil']);
assert.ok(rel.plugins.find(x => x.name === 'plugin-good').storages.includes('data/home/storages/plugin-good/state.json'));
assert.ok(rel.plugins.find(x => x.name === 'plugin-good').relatedPaths.includes('data/home/storages/plugin-good-state/x.json'));
const rel6 = rel.sessions.find(x => x.sessionId === 'session-6');
assert.equal(rel6.projcache, 'data/home/storages/session_projcache/sessions/session-6.json');

// 7. Verification contract: checks and target candidates.
const verification = readJson('index/verification.json');
const checkIds = verification.checks.map(c => c.id);
for (const id of ['backup-checksums', 'restored-files', 'sessions-decodable', 'workspace-registry', 'plugins-active', 'incompatible-not-active', 'source-disabled-stays-disabled', 'not-bundled-not-enabled', 'target-credentials-preserved', 'target-only-data-preserved']) {
  assert.ok(checkIds.includes(id), `missing verification check: ${id}`);
}
assert.deepEqual(verification.checks.find(c => c.id === 'incompatible-not-active').plugins, ['plugin-bad']);
assert.deepEqual(verification.checks.find(c => c.id === 'source-disabled-stays-disabled').plugins, ['plugin-disabled']);
const active = verification.checks.find(c => c.id === 'plugins-active').plugins;
assert.equal(active.find(x => x.name === 'plugin-bad').expected, 'absent-or-disabled');
assert.equal(active.find(x => x.name === 'plugin-disabled').expected, 'disabled');
assert.equal(active.find(x => x.name === 'plugin-good').expected, 'load');
assert.ok(verification.targetChecks.candidates.some(c => c.path === 'data/home/memory/writing-notes.md'));
assert.equal(verification.targetChecks.candidates[0].path, 'data/profile/package.json', 'high-value merge targets come first');
assert.ok(verification.targetChecks.candidates.some(c => c.path === 'data/profile/cordis.patch.yml'));
assert.ok(verification.targetChecks.candidates.some(c => c.path === 'data/home/storages/workspace.json'));
assert.equal(verification.scopeHints.sessionsWithRelatedFiles, 2);
assert.ok(rel.sessions.some(x => x.sessionId === 'session-1' && x.projcache));
assert.equal(verification.checks.find(c => c.id === 'backup-checksums').expect.checksumEntries, manifest.counts.checksumEntries);

// 8. Summary pointers + checksums + credentials unchanged.
const summary = readJson('index/summary.json');
assert.equal(summary.keys.verification, 'index/verification.json');
assert.equal(summary.keys.relationships, 'index/relationships.json');
assert.equal(summary.compatibilitySummary.incompatible[0], 'plugin-bad');
const lines = fs.readFileSync(p('checksums.sha256'), 'utf8').trimEnd().split('\n');
assert.equal(lines.length, manifest.counts.checksumEntries);
for (const line of lines) {
  const [hash, relative] = line.split('  ', 2);
  const actual = crypto.createHash('sha256').update(fs.readFileSync(p(relative))).digest('hex');
  assert.equal(actual, hash, `checksum mismatch: ${relative}`);
}
const allFiles = fs.readdirSync(target, { recursive: true }).filter(name => fs.statSync(path.join(target, name)).isFile());
for (const file of allFiles) assert.ok(!fs.readFileSync(path.join(target, file)).includes(Buffer.from(FAKE)), `fake key leaked into ${file}`);

console.log(JSON.stringify({ status: 'PASS', checks: 8, files: allFiles.length, readmeBytes: readme.length }));
