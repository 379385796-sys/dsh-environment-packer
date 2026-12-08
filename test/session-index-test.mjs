// Session indexing: what a target Agent needs to relink sessions after a move.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { createFolderBackup } from '../lib/folder-backup.js';

const { projectKey } = createRequire(import.meta.url)('../assets/backup-data.cjs');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'packer-sessions-'));
const home = path.join(root, 'home');
const profile = path.join(home, 'profiles', 'desktop');
const workspaceA = path.join(root, '工作区 A');
const workspaceB = path.join(root, 'other', 'workspace-b');
const output = path.join(root, 'out');

const put = (file, content) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, content); };
fs.mkdirSync(output, { recursive: true });
put(path.join(profile, 'package.json'), JSON.stringify({ name: 'p', dependencies: {}, dsh: { profile: { bundles: [] } } }));
put(path.join(profile, 'cordis.patch.yml'), '- id: nothing\n');
fs.mkdirSync(workspaceA, { recursive: true });
fs.mkdirSync(workspaceB, { recursive: true });
put(path.join(workspaceA, 'AGENTS.md'), '# A\n');
put(path.join(workspaceB, 'AGENTS.md'), '# B\n');

function writeSession({ dirKey, id, cwd, cwdChanges = [], compress = true, version = 4 }) {
  const header = { type: 'session', version, id, ...(cwd ? { cwd } : {}), createdAt: '2026-12-01T00:00:00Z' };
  const events = [
    { type: 'message/user', data: { text: `cwd is ${cwd ?? 'unknown'} in prose` } },
    ...cwdChanges.map(t => ({ type: 'working-directory/change', data: { cwd: t } })),
  ];
  const plain = Buffer.concat([Buffer.from(`${JSON.stringify(header)}\n`), ...events.map(e => Buffer.from(`${JSON.stringify(e)}\n`))]);
  const data = compress ? zlib.zstdCompressSync(plain) : plain;
  const file = path.join(home, 'sessions', dirKey, id, `session.v4.jsonl${compress ? '.zstd' : ''}`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
  return { file, data, id, cwd };
}

const keyA = projectKey(workspaceA);
const keyB = projectKey(workspaceB);
// A: correct directory for its cwd.
const a = writeSession({ dirKey: keyA, id: 'session-AAA', cwd: workspaceA });
// B: right cwd, wrong directory (a workspace that was moved and never relinked).
const b = writeSession({ dirKey: '--E-old-place--', id: 'session-BBB', cwd: workspaceB });
// C: uncompressed variant, with a historical cwd change inside the body.
const c = writeSession({ dirKey: keyB, id: 'session-CCC', cwd: workspaceB, cwdChanges: [workspaceA], compress: false });
// D: older schema without cwd.
const d = writeSession({ dirKey: keyA, id: 'session-DDD', cwd: null, version: 3 });

put(path.join(home, 'storages', 'workspace.json'), JSON.stringify({
  unit: { name: 'workspace', version: 2 },
  global: { defaultWorkspaceId: 'w-a', workspaceIds: ['w-a', 'w-b'], archivedSessionIds: ['session-DDD'], pinnedSessionIds: [] },
  tables: {
    workspaces: {
      [workspaceA.toLowerCase()]: { path: workspaceA, title: 'A', sessionIds: ['session-AAA', 'session-DDD'] },
      [workspaceB.toLowerCase()]: { path: workspaceB, title: 'B', sessionIds: ['session-BBB', 'session-CCC'] },
    },
  },
}));

const target = path.join(output, 'DSH-Backup-20261208-120000');
const result = await createFolderBackup({
  homeDir: home, profileDir: profile, profileName: 'desktop', target, dshVersion: '1.0.0',
  confirmPrivate: true, sourceQuiescent: true,
});

const index = JSON.parse(fs.readFileSync(path.join(target, 'index/sessions.json'), 'utf8'));
assert.equal(index.count, 4, 'all four sessions are indexed');
assert.equal(index.unindexedCount, 0);

const row = id => index.sessions.find(s => s.sessionId === id);
const rowA = row('session-AAA'), rowB = row('session-BBB'), rowC = row('session-CCC'), rowD = row('session-DDD');
assert.ok(rowA && rowB && rowC && rowD, 'every synthetic session appears');

// 1. A directory that matches its cwd is reported as consistent.
assert.equal(rowA.projectKey, keyA);
assert.equal(rowA.projectKeyMatchesCwd, true);
assert.equal(rowA.cwd, workspaceA);

// 2. A moved workspace is visible as an inconsistency, with the expected key.
assert.equal(rowB.projectKey, '--E-old-place--');
assert.equal(rowB.projectKeyMatchesCwd, false, 'a stale directory must be visible as such');
assert.equal(rowB.expectedProjectKey, keyB);
assert.equal(rowB.cwd, workspaceB);

// 3. An uncompressed session is indexed the same way as a compressed one.
assert.equal(rowC.projectKeyMatchesCwd, true);
assert.ok(rowC.path.endsWith('session.v4.jsonl'), 'uncompressed sessions are recognised');

// 4. An older schema without cwd is still listed, with an explicit null.
assert.equal(rowD.cwd, null);
assert.equal(rowD.version, 3);
assert.equal(rowD.expectedProjectKey, null);

// 5. Session bytes are copied verbatim: no rewriting, no path substitution,
//    including the absolute path that only exists in the message body.
for (const session of [a, b, c, d]) {
  const relative = session.file.slice(home.length + 1).split(path.sep).join('/');
  const copied = fs.readFileSync(path.join(target, 'data/home', relative));
  assert.deepEqual(copied, session.data, `session bytes must be identical: ${session.id}`);
}

// 6. The workspace registry is preserved and cross-referenced.
const workspaces = JSON.parse(fs.readFileSync(path.join(target, 'index/workspaces.json'), 'utf8'));
assert.equal(workspaces.registry.workspaces.length, 2);
const workspaceRow = workspaces.registry.workspaces.find(w => w.title === 'A');
assert.equal(workspaceRow.sessionCount, 2);
assert.equal(workspaceRow.pathDiffersFromKey, false, 'path and key agree in the source environment');
assert.equal(workspaces.registry.archivedSessionCount, 1);
assert.ok(workspaces.roots.some(r => r.kind === 'workspace'), 'discovered workspace roots are reported');

// 7. The session guide explains the derivation with real data.
const guide = fs.readFileSync(path.join(target, 'docs/03-sessions.md'), 'utf8');
assert.ok(guide.includes(keyA), 'the guide shows a real project-key example');
assert.ok(guide.includes('projectKeyMatchesCwd') || guide.includes('expectedProjectKey'), 'the guide points at the index fields');
assert.ok(guide.includes('4'), 'the guide states how many sessions were indexed');

console.log(JSON.stringify({ status: 'PASS', sessions: index.count, mismatched: 1, checks: 7, files: result.files }));
