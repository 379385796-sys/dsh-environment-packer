// Lightweight read-only preflight (v0.8.4): never runs the full inventory, never
// writes, gives directory-counted sessions + unknown size/file totals, and the
// formal backup on the same fixture still performs its complete verified scan.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { runPreflight } from '../lib/preflight.js';
import { createFolderBackup } from '../lib/folder-backup.js';

if (!process.env.DSH_PACKER_TEST_ROOT) throw Error('Explicit isolated test root required');
const SCAN = createRequire(import.meta.url)('../assets/backup-scan.cjs');
const root = fs.mkdtempSync(path.join(process.env.DSH_PACKER_TEST_ROOT, 'preflight-'));
const home = path.join(root, 'home');
const profile = path.join(home, 'profiles', 'desktop');
const out = path.join(root, 'out');
const put = (file, content) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, content); };
const json = (file, value) => put(file, `${JSON.stringify(value, null, 2)}\n`);

json(path.join(profile, 'package.json'), {
  name: 'dsh-profile-desktop', private: true,
  dependencies: { 'demo-plugin': '1.0.0' },
  dsh: { profile: { bundles: ['demo-plugin'] } },
});
json(path.join(profile, 'node_modules/demo-plugin/package.json'), {
  name: 'demo-plugin', version: '1.0.0', type: 'module', main: 'index.js',
});
put(path.join(profile, 'node_modules/demo-plugin/index.js'), 'export default {};\n');
put(path.join(profile, 'cordis.patch.yml'), '- id: demo-plugin\n  name: demo-plugin\n  config:\n    apiKey: ""\n    theme: plain\n');
json(path.join(home, 'storages/workspace.json'), {
  tables: { workspaces: { 'E:/project': { path: 'E:/project', title: 'Project', sessionIds: ['session-a'] } } },
});
put(path.join(home, 'storages/settings.json'), '{"theme":"plain"}\n');
put(path.join(home, 'sessions/proj/session-1/session.v4.jsonl'), '{"type":"session","id":"session-a","version":4,"cwd":"E:/project"}\n');
const zstd = await import('node:zlib');
const sessionB = '{"type":"session","id":"session-b","version":4,"cwd":"E:/project"}\n';
put(path.join(home, 'sessions/proj/session-2/session.v4.jsonl.zstd'),
  typeof zstd.zstdCompressSync === 'function' ? zstd.zstdCompressSync(Buffer.from(sessionB)) : sessionB);
if (typeof zstd.zstdCompressSync !== 'function') {
  fs.renameSync(path.join(home, 'sessions/proj/session-2/session.v4.jsonl.zstd'), path.join(home, 'sessions/proj/session-2/session.v4.jsonl'));
}
put(path.join(home, 'attachments/note.txt'), 'synthetic attachment\n');
put(path.join(home, 'skills/demo/SKILL.md'), '# demo\n');
put(path.join(home, 'llm-deepseek/state.json'), '{"model":"demo"}\n');
put(path.join(home, '.credentials.yaml'), 'token: sk-FAKE-PREFLIGHT-00000000000000000000\n');
put(path.join(home, 'unclassified-entry/data.txt'), 'x'.repeat(1024));
fs.mkdirSync(out, { recursive: true });

const fingerprint = dir => {
  const rows = [];
  const walk = rel => {
    for (const entry of fs.readdirSync(rel ? path.join(dir, rel) : dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const child = rel ? `${rel}/${entry.name}` : entry.name;
      const abs = path.join(dir, child);
      if (entry.isDirectory()) walk(child);
      else if (entry.isFile()) {
        const s = fs.statSync(abs);
        rows.push([child, s.size, s.mtimeMs]);
      }
    }
  };
  walk('');
  return rows;
};

// Prove preflight never invokes the formal inventory via call counting, while
// the real formal inventory + backup still run on the same fixture afterwards.
const originalInventory = SCAN.inventory;
let fullScanCalls = 0;
SCAN.inventory = (...args) => { fullScanCalls += 1; return originalInventory(...args); };

const target = path.join(out, 'DSH-Backup-20261222-120000');
const before = fingerprint(root);
const t0 = performance.now();
const result = await runPreflight({ homeDir: home, profileDir: profile, target, dshVersion: '0.4.0-rc.1' });
const preflightMs = Math.round((performance.now() - t0) * 100) / 100;
const after = fingerprint(root);
SCAN.inventory = originalInventory;

assert.equal(fullScanCalls, 0, 'preflight must not call SCAN.inventory');
assert.ok(preflightMs < 2000, `lightweight preflight should complete quickly, took ${preflightMs}ms`);
assert.deepEqual(after, before, 'preflight must not create, delete or modify any file');
assert.equal(fs.existsSync(target), false, 'preflight must not create the backup folder');
assert.equal(result.readOnly, true);
assert.equal(result.ok, true, JSON.stringify(result.blocking));
assert.equal(result.estimate.known, false);
assert.equal(result.estimate.bytes, null);
assert.equal(result.estimate.files, null);
assert.equal(result.estimate.sessions, 2, 'session count comes from directory names, not file contents');
assert.equal(result.target, target);
assert.deepEqual(result.checks.filter(c => c.status === 'ok').map(c => c.label), ['源目录可访问', '目标目录可写入', '磁盘空间充足', '未发现目录冲突']);
assert.ok(result.warnings.some(w => w.code === 'CREDENTIALS_EXCLUDED'));
assert.ok(result.warnings.some(w => w.code === 'HOME_UNCLASSIFIED'));
assert.ok(!result.warnings.some(w => w.code === 'DISK_SPACE_UNKNOWN'), 'readable statfs free space is not reported as unknown');
assert.ok(result.freeBytes > 0);

// Formal backup still runs the untouched full inventory and integrity pipeline.
const scan = await originalInventory({ homeDir: home, profileDir: profile });
const backup = await createFolderBackup({
  homeDir: home, profileDir: profile, profileName: 'desktop', target,
  dshVersion: '0.4.0-rc.1', confirmPrivate: true, sourceQuiescent: true,
});
assert.equal(backup.verified, true);
assert.equal(backup.sessions, result.estimate.sessions, 'real backup session count matches preflight directory count');
assert.ok(backup.files >= scan.files.length);
assert.ok(backup.bytes >= scan.files.reduce((n, f) => n + f.bytes, 0));

// Conflict is blocking and still read-only; size/files stay unknown by design.
const conflict = await runPreflight({ homeDir: home, profileDir: profile, target });
assert.equal(conflict.ok, false);
assert.ok(conflict.blocking.some(b => b.code === 'TARGET_EXISTS'));
assert.equal(conflict.checks.find(c => c.id === 'conflict').status, 'error');
assert.equal(conflict.checks.find(c => c.id === 'target-writable').status, 'ok');
assert.equal(conflict.estimate.known, false);
assert.equal(conflict.estimate.sessions, 2, 'session count still cheap when target conflicts');

// Target inside the source tree is blocking.
const insideTarget = path.join(home, 'backup-inside');
const inside = await runPreflight({ homeDir: home, profileDir: profile, target: insideTarget });
assert.equal(inside.ok, false);
assert.ok(inside.blocking.some(b => b.code === 'TARGET_INSIDE_SOURCE'));
assert.equal(fs.existsSync(insideTarget), false);

// Long path is blocking.
const longTarget = path.join(out, 'x'.repeat(241));
const long = await runPreflight({ homeDir: home, profileDir: profile, target: longTarget });
assert.equal(long.ok, false);
assert.ok(long.blocking.some(b => b.code === 'TARGET_PATH_TOO_LONG'));

// Missing profile is an inaccessible source and leaves session count unknown.
const missing = await runPreflight({ homeDir: home, profileDir: path.join(root, 'nope'), target: path.join(out, 'NOPE') });
assert.equal(missing.ok, false);
assert.ok(missing.blocking.some(b => b.code === 'SOURCE_UNAVAILABLE'));
assert.equal(missing.estimate.known, false);
assert.equal(missing.estimate.files, null);
assert.equal(missing.estimate.sessions, null);
assert.ok(missing.categories.every(c => c.known === false && c.files === null));
assert.ok(missing.checks.find(c => c.id === 'source').status === 'error');

// No files were added outside the real backup we intentionally created.
assert.deepEqual(fingerprint(home), before.filter(([name]) => name.startsWith('home/')).map(([name, size, mtime]) => [name.slice('home/'.length), size, mtime]));

console.log(JSON.stringify({
  status: 'PASS', preflightMs,
  estimate: result.estimate,
  backupFiles: backup.files,
  backupBytes: backup.bytes,
}));
