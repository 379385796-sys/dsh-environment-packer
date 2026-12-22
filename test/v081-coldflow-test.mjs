// v0.8.1 backup flow: real phase/count/verification progress, abort during
// verification cleanup and a verified historical-format folder still readable.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createFolderBackup } from '../lib/folder-backup.js';
import { readUiOverview } from '../lib/ui-overview.js';

if (!process.env.DSH_PACKER_TEST_ROOT) throw Error('Explicit isolated test root required');
const root = fs.mkdtempSync(path.join(process.env.DSH_PACKER_TEST_ROOT, 'coldflow-'));
const home = path.join(root, 'home');
const profile = path.join(home, 'profiles', 'desktop');
const out = path.join(root, 'out');
const put = (file, content) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, content); };
const json = (file, value) => put(file, `${JSON.stringify(value, null, 2)}\n`);

json(path.join(profile, 'package.json'), { name: 'dsh-profile-desktop', private: true, dependencies: {} });
put(path.join(profile, 'cordis.patch.yml'), '- id: nothing\n');
for (let i = 0; i < 30; i += 1) put(path.join(home, `storages/data/item-${String(i).padStart(2, '0')}.txt`), `synthetic ${i}\n`);
put(path.join(home, 'sessions/proj/session-1/session.v4.jsonl'), '{"type":"session","id":"session-a","version":4,"cwd":"E:/project"}\n');
fs.mkdirSync(out, { recursive: true });

const target = path.join(out, 'DSH-Backup-20261222-170000');
const phases = [];
const verifyEvents = [];
const fileCounts = [];
const result = await createFolderBackup({
  homeDir: home, profileDir: profile, profileName: 'desktop', target, dshVersion: '0.3.0-rc.4',
  confirmPrivate: true, sourceQuiescent: true,
  onPhase: phase => phases.push(phase),
  onFile: (files, bytes) => { fileCounts.push([files, bytes]); },
  onVerify: (verified, total) => { verifyEvents.push([verified, total]); },
});
assert.equal(result.verified, true);
assert.deepEqual(phases, ['scanning', 'writing', 'verifying']);
assert.ok(fileCounts.length >= 30, 'every copied file reports a real running count');
assert.equal(fileCounts.at(-1)[0], fileCounts.length);
assert.ok(fileCounts.every(([count], index) => count === index + 1), 'copy counts are monotonic and never skip');
assert.equal(verifyEvents[0][0], 0, 'verification starts at zero');
assert.equal(verifyEvents.at(-1)[0], verifyEvents.at(-1)[1], 'verification ends at the real total');
assert.ok(verifyEvents.every(([done, total], index) => done >= (verifyEvents[index - 1]?.[0] ?? 0) && total === verifyEvents.at(-1)[1]));
assert.ok(verifyEvents.at(-1)[1] >= 36, 'verification covers written content plus generated documents');
assert.equal(result.files, verifyEvents.at(-1)[1]);

// Manifest remains the v1 folder contract and every historical entry point exists.
const manifest = JSON.parse(fs.readFileSync(path.join(target, 'manifest.json'), 'utf8'));
assert.equal(manifest.format, 'dsh-environment-backup/1');
assert.equal(manifest.verification.verified, true);
assert.equal(manifest.counts.files, result.files - 1, 'manifest file count excludes manifest.json and checksums.sha256');
for (const entry of ['README.md', 'manifest.json', 'checksums.sha256', 'docs/01-restore.md', 'docs/05-limits.md', 'index/summary.json', 'index/verification.json', 'index/relationships.json']) {
  assert.ok(fs.existsSync(path.join(target, entry)), `historical entry point missing: ${entry}`);
}

// Abort during verification cleans the temp tree and publishes nothing.
const abortedTarget = path.join(out, 'DSH-Backup-aborted-verify');
let abortNow = false;
let verifyCalls = 0;
await assert.rejects(
  createFolderBackup({
    homeDir: home, profileDir: profile, profileName: 'desktop', target: abortedTarget, dshVersion: '0.3.0-rc.4',
    confirmPrivate: true, sourceQuiescent: true,
    signal: { get aborted() { return abortNow; } },
    onPhase: () => {},
    onFile: () => {},
    onVerify: () => { verifyCalls += 1; if (verifyCalls >= 1) abortNow = true; },
  }),
  error => error.code === 'BACKUP_ABORTED',
);
assert.equal(fs.existsSync(abortedTarget), false, 'aborted verification must not publish');
assert.deepEqual(fs.readdirSync(out).filter(name => name.includes('.packer-')), [], 'no temp folder survives abort');
assert.ok(fs.readdirSync(out).includes('DSH-Backup-20261222-170000'), 'completed earlier backup stays untouched');

// A failed target still reports a clear blocking code and writes nothing.
await assert.rejects(
  createFolderBackup({
    homeDir: home, profileDir: profile, profileName: 'desktop', target: path.join(out, 'DSH-Backup-20261222-170000'),
    dshVersion: '0.3.0-rc.4', confirmPrivate: true, sourceQuiescent: true,
  }),
  error => error.code === 'TARGET_EXISTS',
);
await assert.rejects(
  createFolderBackup({
    homeDir: home, profileDir: profile, profileName: 'desktop', target: path.join(home, 'inside-backup'),
    dshVersion: '0.3.0-rc.4', confirmPrivate: true, sourceQuiescent: true,
  }),
  error => error.code === 'TARGET_INSIDE_SOURCE',
);
assert.equal(fs.existsSync(path.join(home, 'inside-backup')), false);

// Historical v0.7.6-style task record remains readable without rewriting it.
const historicalHome = path.join(root, 'historical-home');
const taskId = 'c'.repeat(32);
const taskDir = path.join(historicalHome, '.packer-cold', taskId);
fs.mkdirSync(taskDir, { recursive: true });
fs.writeFileSync(path.join(taskDir, 'status.json'), JSON.stringify({ id: taskId, phase: 'failed', files: 21064, error: 'BACKUP_ABORTED' }));
fs.writeFileSync(path.join(historicalHome, '.packer-cold', 'active.lock'), taskId);
const overview = readUiOverview(historicalHome);
assert.equal(overview.current.phase, 'failed');
assert.equal(overview.current.result.outcome, 'cancelled');
assert.equal(overview.current.files, 21064);

console.log(JSON.stringify({ status: 'PASS', checks: 14, phases, copied: fileCounts.length, verified: verifyEvents.at(-1)[1] }));
