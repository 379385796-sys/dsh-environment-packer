// Task-record projection: bounded, read-only, never fabricates success.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { readUiOverview, findBackupFolder } from '../lib/ui-overview.js';

if (!process.env.DSH_PACKER_TEST_ROOT) throw Error('Explicit isolated test root required');
const home = fs.mkdtempSync(path.join(process.env.DSH_PACKER_TEST_ROOT, 'ui-overview-'));
const root = path.join(home, '.packer-cold');
const id = 'a'.repeat(32), other = 'b'.repeat(32);

assert.equal(readUiOverview(home).state, 'no-records');
assert.deepEqual(fs.readdirSync(home), []);

fs.mkdirSync(path.join(root, id), { recursive: true });
fs.mkdirSync(path.join(root, other));
const lock = path.join(root, 'active.lock'), status = path.join(root, id, 'status.json');
fs.writeFileSync(lock, id);
fs.writeFileSync(status, JSON.stringify({ id, phase: 'failed', files: 21064, error: 'BACKUP_ABORTED', privateValue: 'DO_NOT_EXPOSE' }));
fs.writeFileSync(path.join(root, other, 'terminal.json'), JSON.stringify({ id: other, phase: 'success', files: 69 }));

const fingerprint = () => fs.readdirSync(root, { recursive: true }).sort().map(name => {
  const file = path.join(root, name), s = fs.statSync(file);
  return [name, s.mtimeMs, s.isFile() ? fs.readFileSync(file).toString('base64') : null];
});

const before = fingerprint();
const snapshot = readUiOverview(home);
assert.equal(snapshot.state, 'lock-present');
assert.equal(snapshot.displayOnly, true);
assert.equal(snapshot.current.phase, 'failed');
assert.equal(snapshot.current.result.outcome, 'cancelled', 'BACKUP_ABORTED is reported as cancelled, not failed');
assert.equal(snapshot.history[0].id, other);
assert(!JSON.stringify(snapshot).includes('DO_NOT_EXPOSE'));
assert.deepEqual(fingerprint(), before, 'reading the overview must not write anything');

// A foreign path in the lock is corruption, never a path to read.
fs.writeFileSync(lock, '../../private.json');
assert.equal(readUiOverview(home).state, 'corrupt');
assert.equal(fs.readFileSync(lock, 'utf8'), '../../private.json');

fs.writeFileSync(lock, id);
fs.writeFileSync(status, '{broken');
assert.equal(readUiOverview(home).current.record, 'corrupt');
fs.writeFileSync(status, JSON.stringify({ id: other, phase: 'success' }));
assert.equal(readUiOverview(home).current.record, 'corrupt');
fs.writeFileSync(status, 'x'.repeat(65537));
assert.equal(readUiOverview(home).current.record, 'corrupt');

// An assistant receipt can explain an exit but can never upgrade a record.
const receipt = path.join(root, id, 'ui-result.json');
fs.writeFileSync(status, JSON.stringify({ id, phase: 'waiting', files: 12 }));
fs.writeFileSync(receipt, `\uFEFF${JSON.stringify({ id, outcome: 'unknown', code: 'ASSISTANT_COORDINATOR_EXITED', workerExited: true, privateValue: 'DO_NOT_EXPOSE' })}`);
const receiptBefore = fingerprint();
const unknown = readUiOverview(home);
assert.equal(unknown.current.phase, 'unknown');
assert.equal(unknown.current.error, 'ASSISTANT_COORDINATOR_EXITED');
assert(!JSON.stringify(unknown).includes('DO_NOT_EXPOSE'));
assert.deepEqual(fingerprint(), receiptBefore);
assert.equal(fs.readFileSync(lock, 'utf8'), id);

// A verified success exposes bounded details read from the backup manifest.
const otherDir = path.join(root, other);
const folder = path.join(home, 'DSH-Backup-20261208-101010');
fs.mkdirSync(folder, { recursive: true });
fs.writeFileSync(path.join(folder, 'manifest.json'), JSON.stringify({
  format: 'dsh-environment-backup/1',
  counts: { files: 120, bytes: 4096, sessions: 3 },
  domains: [{ id: 'home/sessions', files: 3, bytes: 900 }, { id: 'profile', files: 40, bytes: 2048 }],
  gaps: [{ code: 'SESSION_NOT_INDEXED', critical: false }],
  credentials: { excludedFiles: 1, redactedFiles: 2 },
  verification: { verified: true },
  privateValue: 'DO_NOT_EXPOSE',
}));
fs.writeFileSync(path.join(otherDir, 'job.json'), JSON.stringify({ id: other, target: folder, homeDir: 'C:\\PRIVATE_HOME' }));
fs.writeFileSync(path.join(otherDir, 'terminal.json'), JSON.stringify({ id: other, phase: 'success', files: 120, bytes: 4096, verified: true, cleanup: true, sessions: 3, at: Date.now() }));
fs.writeFileSync(lock, other);
const success = readUiOverview(home).current;
assert.equal(success.result.outcome, 'success');
assert.equal(success.result.integrity, 'verified');
assert.equal(success.result.details.verified, true);
assert.equal(success.result.details.sessions, 3);
assert.deepEqual(success.result.details.domains.map(d => d.id).sort(), ['home/sessions', 'profile']);
assert.equal(success.result.details.gaps[0].code, 'SESSION_NOT_INDEXED');
assert(!JSON.stringify(success).includes('DO_NOT_EXPOSE'), 'manifest extras must be projected, not forwarded');
assert(!JSON.stringify(success).includes('PRIVATE_HOME'));

// Success without a verified terminal record stays 'unknown'.
fs.writeFileSync(path.join(otherDir, 'terminal.json'), JSON.stringify({ id: other, phase: 'success', files: 120, verified: false, cleanup: true }));
fs.writeFileSync(path.join(otherDir, 'ui-result.json'), JSON.stringify({ id: other, outcome: 'success', workerExited: true, verified: true, integrity: 'folder-hash-verified', files: 120 }));
assert.equal(readUiOverview(home).current.result.outcome, 'unknown', 'a receipt may not upgrade an unverified terminal record');

// Open-folder targets are limited to a recorded task target that still exists.
assert.equal(findBackupFolder(home, other)?.target, folder);
assert.equal(findBackupFolder(home, id), null, 'a task without a recorded folder resolves to nothing');
assert.equal(findBackupFolder(home, '../../etc'), null, 'ids are validated before any path is built');
fs.rmSync(folder, { recursive: true, force: true });
assert.equal(findBackupFolder(home, other), null, 'a moved or deleted folder is not offered');

// UI projection keeps at most the five newest records (display cap).
fs.utimesSync(path.join(root, id), new Date(0), new Date(0));
const extra = [];
for (let i = 0; i < 7; i += 1) {
  const taskId = (i + 10).toString(16).padStart(32, '0');
  const dir = path.join(root, taskId);
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'terminal.json'), JSON.stringify({ id: taskId, phase: 'failed', error: 'BACKUP_ABORTED', at: Date.now() + i }));
  fs.utimesSync(dir, new Date(1000 + i * 1000), new Date(1000 + i * 1000));
  extra.push(taskId);
}
const capped = readUiOverview(home).history;
assert.equal(capped.length, 5, 'history display is capped at five records');
assert.deepEqual(capped.map(t => t.id), extra.slice(-5).reverse(), 'the five newest records are shown first');

console.log(JSON.stringify({ status: 'PASS', checks: 24 }));
