// Folder output, credential exclusion, index accuracy and no-overwrite semantics.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { createFolderBackup, inspectFolderTarget } from '../lib/folder-backup.js';

const { projectKey: deriveProjectKey } = createRequire(import.meta.url)('../assets/backup-data.cjs');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'packer-folder-'));
const home = path.join(root, 'home');
const profile = path.join(home, 'profiles', 'desktop');
const workspace = path.join(root, '工作区 A');
const output = path.join(root, 'output');

const FAKE_KEY = 'sk-test-0123456789abcdefFAKE';
const put = (file, content) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, content); };
const json = (file, value) => put(file, `${JSON.stringify(value, null, 2)}\n`);

function session(projectKey, id, cwd, extraPath) {
  const header = { type: 'session', version: 4, id, cwd, title: 'synthetic' };
  const events = [
    { type: 'session/start', data: { at: 1 } },
    ...(extraPath ? [{ type: 'working-directory/change', data: { cwd: extraPath } }] : []),
    { type: 'message/user', data: { text: 'hello' } },
  ];
  const plain = Buffer.concat([Buffer.from(`${JSON.stringify(header)}\n`), ...events.map(e => Buffer.from(`${JSON.stringify(e)}\n`))]);
  const file = path.join(home, 'sessions', projectKey, id, 'session.v4.jsonl.zstd');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, zlib.zstdCompressSync(plain));
  return { id, cwd };
}

const key = deriveProjectKey(workspace);

json(path.join(profile, 'package.json'), {
  name: 'dsh-profile-desktop',
  dependencies: { 'dsh-demo-plugin': '1.0.0' },
  dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', 'dsh-demo-plugin'] } },
});
put(path.join(profile, 'cordis.patch.yml'), [
  '- id: dsh-demo-plugin',
  '  name: dsh-demo-plugin',
  '  config:',
  '    apiKey: ' + FAKE_KEY,
  '    apiKeyEnv: DEMO_API_KEY',
  '    apiBase: https://api.example.invalid/v1',
  '    model: demo-large',
  '    maxTokens: 4096',
  '    nested:',
  '      token: ' + FAKE_KEY,
  '      keep: visible',
  '',
].join('\n'));
json(path.join(profile, 'node_modules', 'dsh-demo-plugin', 'package.json'), { name: 'dsh-demo-plugin', version: '1.0.0' });
put(path.join(profile, 'node_modules', 'dsh-demo-plugin', 'index.js'), 'export default {};\n');
put(path.join(profile, 'node_modules', '.pnpm', 'ignored.txt'), 'virtual store must not be copied\n');
json(path.join(home, '.credentials.yaml'), { records: { 'deepseek-account-platform/default': { token: FAKE_KEY } } });
json(path.join(home, 'storages', 'workspace.json'), {
  unit: { name: 'workspace', version: 2 },
  global: { initialized: true, defaultWorkspaceId: 'w1', workspaceIds: ['w1'], archivedSessionIds: [], pinnedSessionIds: [] },
  tables: { workspaces: { [workspace.toLowerCase()]: { path: workspace, title: '演示', sessionIds: ['session-AAA'] } } },
});
put(path.join(home, 'AGENTS.md'), '# global instructions\n');
fs.mkdirSync(workspace, { recursive: true });
put(path.join(workspace, 'AGENTS.md'), '# workspace instructions\n');
put(path.join(workspace, 'project-source.js'), '// must not be backed up\n');
const s1 = session(key, 'session-AAA', workspace);
const s2 = session(key, 'session-BBB', workspace, path.join(root, 'other'));
put(path.join(home, 'storages', 'demo', 'state.json'), JSON.stringify({ openaiApiKey: FAKE_KEY, theme: 'dark', token: 42 }));

fs.mkdirSync(output, { recursive: true });
const target = path.join(output, 'DSH-Backup-20261208-101010');

const phases = [];
const result = await createFolderBackup({
  homeDir: home,
  profileDir: profile,
  profileName: 'desktop',
  target,
  dshVersion: '1.0.0',
  confirmPrivate: true,
  sourceQuiescent: true,
  onPhase: phase => phases.push(phase),
});

// 1. The folder exists with the promised entry points.
for (const file of ['README.md', 'manifest.json', 'checksums.sha256', 'docs/01-restore.md', 'docs/02-data-map.md',
  'docs/03-sessions.md', 'docs/04-plugins.md', 'docs/05-limits.md', 'index/summary.json',
  'index/sessions.json', 'index/workspaces.json', 'index/plugins.json', 'meta/source.json', 'meta/coverage.json']) {
  assert.ok(fs.existsSync(path.join(target, file)), `missing ${file}`);
}
assert.deepEqual(phases, ['scanning', 'writing', 'verifying']);
assert.equal(result.verified, true);

// 2. Structure: profile tree copied, pnpm virtual store skipped, workspace source excluded.
assert.ok(fs.existsSync(path.join(target, 'data/profile/package.json')));
assert.ok(fs.existsSync(path.join(target, 'data/profile/node_modules/dsh-demo-plugin/index.js')));
assert.ok(!fs.existsSync(path.join(target, 'data/profile/node_modules/.pnpm')), '.pnpm must not be copied');
assert.ok(fs.existsSync(path.join(target, 'data/workspaces')));
assert.ok(!fs.existsSync(path.join(target, `data/workspaces/workspace-${'x'}`)));
assert.ok(!JSON.stringify(fs.readdirSync(path.join(target, 'data/workspaces'), { recursive: true })).includes('project-source.js'),
  'workspace project files must not be backed up');

// 3. Credentials: the file is excluded and the fake key appears nowhere.
const allFiles = fs.readdirSync(target, { recursive: true }).filter(name => fs.statSync(path.join(target, name)).isFile());
assert.ok(!allFiles.includes('data/home/.credentials.yaml'), 'credentials file must be excluded');
for (const file of allFiles) {
  const bytes = fs.readFileSync(path.join(target, file));
  assert.ok(!bytes.includes(Buffer.from(FAKE_KEY)), `fake key leaked into ${file}`);
}
const patch = fs.readFileSync(path.join(target, 'data/profile/cordis.patch.yml'), 'utf8');
assert.match(patch, /apiKey: ""/, 'apiKey value must be cleared');
assert.match(patch, /apiKeyEnv: DEMO_API_KEY/, 'env var name is not a secret and must survive');
assert.match(patch, /apiBase: https:\/\/api\.example\.invalid\/v1/, 'base URL must survive');
assert.match(patch, /model: demo-large/, 'model name must survive');
assert.match(patch, /maxTokens: 4096/, 'maxTokens must not be mistaken for a token');
assert.match(patch, /keep: visible/, 'non-secret nested values must survive');
const state = JSON.parse(fs.readFileSync(path.join(target, 'data/home/storages/demo/state.json'), 'utf8'));
assert.equal(state.openaiApiKey, '', 'secret JSON string must be cleared');
assert.equal(state.token, 42, 'numeric counters must not be cleared');
assert.equal(state.theme, 'dark');

// 4. Index accuracy: sessions carry a real cwd and a matching projectKey.
const sessions = JSON.parse(fs.readFileSync(path.join(target, 'index/sessions.json'), 'utf8'));
assert.equal(sessions.count, 2);
const rowA = sessions.sessions.find(r => r.sessionId === s1.id);
assert.ok(rowA, 'session A must be indexed');
assert.equal(rowA.cwd, s1.cwd);
assert.equal(rowA.projectKey, key);
assert.equal(rowA.projectKeyMatchesCwd, true);
const rowB = sessions.sessions.find(r => r.sessionId === s2.id);
assert.equal(rowB.projectKeyMatchesCwd, true);

const workspaces = JSON.parse(fs.readFileSync(path.join(target, 'index/workspaces.json'), 'utf8'));
assert.equal(workspaces.registry.workspaces.length, 1);
assert.equal(workspaces.registry.workspaces[0].sessionCount, 1);

// 5. Manifest counts match the files that actually exist.
const manifest = JSON.parse(fs.readFileSync(path.join(target, 'manifest.json'), 'utf8'));
assert.equal(manifest.format, 'dsh-environment-backup/1');
assert.equal(manifest.counts.files + 2, allFiles.length, 'manifest counts every file except manifest.json and checksums.sha256');
assert.equal(manifest.credentials.policy, 'api-keys-not-backed-up');
assert.ok(manifest.credentials.redactedFiles >= 2, 'both the patch and the plugin state must be redacted');
assert.equal(manifest.limits.archiveCapacityLimit, null);

// 6. checksums.sha256 covers exactly the tree and every hash matches.
const lines = fs.readFileSync(path.join(target, 'checksums.sha256'), 'utf8').trimEnd().split('\n');
assert.equal(lines.length + 1, allFiles.length, 'checksums covers every file except itself');
for (const line of lines) {
  const [hash, relative] = line.split('  ', 2);
  const actual = (await import('node:crypto')).createHash('sha256').update(fs.readFileSync(path.join(target, relative))).digest('hex');
  assert.equal(actual, hash, `checksum mismatch for ${relative}`);
}

// 7. README is an entry point, not a manual.
const readme = fs.readFileSync(path.join(target, 'README.md'), 'utf8');
assert.ok(readme.length < 6000, 'README must stay short');
assert.match(readme, /manifest\.json/);
assert.match(readme, /docs\/01-restore\.md/);
assert.match(readme, /API Key/);

// 8. No overwrite: a second run refuses the same folder and leaves it untouched.
const before = fs.readdirSync(target).sort();
await assert.rejects(
  createFolderBackup({ homeDir: home, profileDir: profile, target, dshVersion: '1.0.0', confirmPrivate: true, sourceQuiescent: true }),
  error => error.code === 'TARGET_EXISTS',
);
assert.deepEqual(fs.readdirSync(target).sort(), before);
assert.equal(inspectFolderTarget(target).exists, true);

// 9. Confirmation is mandatory.
await assert.rejects(
  createFolderBackup({ homeDir: home, profileDir: profile, target: path.join(output, 'no-confirm'), dshVersion: '1.0.0', sourceQuiescent: true }),
  error => error.code === 'PRIVATE_CONFIRMATION_REQUIRED',
);
assert.ok(!fs.existsSync(path.join(output, 'no-confirm')));

// 10. An interrupted run leaves no published folder and no temp directory.
const abortTarget = path.join(output, 'DSH-Backup-aborted');
let seen = 0;
await assert.rejects(
  createFolderBackup({
    homeDir: home, profileDir: profile, target: abortTarget, dshVersion: '1.0.0',
    confirmPrivate: true, sourceQuiescent: true,
    signal: { get aborted() { return ++seen > 2; } },
    onFile: () => {},
  }),
  error => ['BACKUP_ABORTED', 'BACKUP_FAILED'].includes(error.code),
);
assert.ok(!fs.existsSync(abortTarget), 'aborted run must not publish a folder');
assert.deepEqual(fs.readdirSync(output).filter(name => name.includes('packer-')), [], 'no temp directory may survive');

console.log(JSON.stringify({ status: 'PASS', files: allFiles.length, bytes: manifest.counts.bytes, sessions: sessions.count, redacted: manifest.credentials.redactedFiles, checks: 10 }));
