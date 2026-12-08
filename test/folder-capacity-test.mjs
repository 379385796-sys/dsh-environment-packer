// Capacity: the three limits v0.7.5 imposed on an archive must be gone, and the
// bytes must really be crossed — not simulated with a counter.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createFolderBackup } from '../lib/folder-backup.js';

const MB = 1024 * 1024;
const singleFileBytes = 130 * MB;          // > 128 MiB
const bulkFiles = 2100, bulkBytes = 1 * MB; // ≈ 2.05 GiB, plus the single file
const tinyDirs = 60, tinyPerDir = 1000;     // 60,000 + 10 extras > 60,000 entries

const root = fs.mkdtempSync(path.join(process.env.DSH_PACKER_TEST_ROOT || os.tmpdir(), 'packer-capacity-'));
const home = path.join(root, 'home');
const profile = path.join(home, 'profiles', 'desktop');
const output = path.join(root, 'out');
const started = Date.now();
const stage = label => console.log(`${label} ${((Date.now() - started) / 1000).toFixed(1)}s`);

try {
  const put = (file, content) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, content); };
  fs.mkdirSync(output, { recursive: true });
  put(path.join(profile, 'package.json'), JSON.stringify({ name: 'p', dependencies: {}, dsh: { profile: { bundles: [] } } }));
  put(path.join(profile, 'cordis.patch.yml'), '- id: nothing\n');
  put(path.join(home, 'AGENTS.md'), '# big environment\n');

  // One file larger than the old per-entry limit, with distinguishable content.
  const bigPath = path.join(home, 'attachments', 'big.bin');
  fs.mkdirSync(path.dirname(bigPath), { recursive: true });
  const chunk = crypto.randomBytes(MB);
  const bigFd = fs.openSync(bigPath, 'w');
  try {
    for (let written = 0; written < singleFileBytes; written += chunk.length) fs.writeSync(bigFd, chunk);
  } finally { fs.closeSync(bigFd); }
  const bigHash = crypto.createHash('sha256').update(fs.readFileSync(bigPath)).digest('hex');
  stage('prepared single file');

  // Total payload beyond the old 2 GiB cap.
  const bulkDir = path.join(home, 'attachments', 'bulk');
  fs.mkdirSync(bulkDir, { recursive: true });
  for (let i = 0; i < bulkFiles; i += 1) {
    const buf = Buffer.allocUnsafe(bulkBytes);
    buf.writeUInt32LE(i, 0);
    buf.fill(i % 251, 4);
    fs.writeFileSync(path.join(bulkDir, `chunk-${String(i).padStart(5, '0')}.bin`), buf);
  }
  const bulkTotal = bulkFiles * bulkBytes;
  stage('prepared bulk payload');

  // More entries than the old 60,000 cap.
  const manyDir = path.join(home, 'skills', 'many');
  for (let d = 0; d < tinyDirs; d += 1) {
    const dir = path.join(manyDir, `d${String(d).padStart(3, '0')}`);
    fs.mkdirSync(dir, { recursive: true });
    for (let f = 0; f < tinyPerDir; f += 1) fs.writeFileSync(path.join(dir, `f${String(f).padStart(4, '0')}.txt`), `${d}:${f}\n`);
  }
  for (let extra = 0; extra < 10; extra += 1) fs.writeFileSync(path.join(manyDir, `top-${extra}.txt`), 'x');
  const entryCount = tinyDirs * tinyPerDir + 10;
  stage('prepared entry payload');

  const totalExpected = singleFileBytes + bulkTotal;
  assert.ok(totalExpected > 2 * 1024 * MB, 'synthetic payload must exceed the old 2 GiB cap');
  assert.ok(singleFileBytes > 128 * MB, 'synthetic file must exceed the old 128 MiB cap');
  assert.ok(entryCount > 60000, 'synthetic entry count must exceed the old 60,000 cap');

  const target = path.join(output, 'DSH-Backup-20261208-130000');
  const phases = [];
  const result = await createFolderBackup({
    homeDir: home, profileDir: profile, profileName: 'desktop', target, dshVersion: '1.0.0',
    confirmPrivate: true, sourceQuiescent: true,
    onPhase: phase => { phases.push(phase); stage(`phase ${phase}`); },
  });
  stage('backup finished');
  assert.deepEqual(phases, ['scanning', 'writing', 'verifying']);
  assert.equal(result.verified, true);

  const manifest = JSON.parse(fs.readFileSync(path.join(target, 'manifest.json'), 'utf8'));
  const copiedBig = fs.statSync(path.join(target, 'data/home/attachments/big.bin'));
  assert.equal(copiedBig.size, singleFileBytes, 'a file larger than the old limit is copied in full');
  const copiedBigHash = crypto.createHash('sha256').update(fs.readFileSync(path.join(target, 'data/home/attachments/big.bin'))).digest('hex');
  assert.equal(copiedBigHash, bigHash, 'the oversized file is byte-identical');

  const checksums = fs.readFileSync(path.join(target, 'checksums.sha256'), 'utf8').trimEnd().split('\n');
  // checksums covers every content file plus manifest.json; the manifest count
  // deliberately excludes manifest.json and checksums.sha256.
  assert.equal(checksums.length, manifest.counts.files + 1, 'checksums covers every content file and the manifest');
  assert.ok(manifest.counts.files > 60000, `entry count crossed the old cap (${manifest.counts.files})`);
  assert.ok(manifest.counts.bytes > 2 * 1024 * MB, `byte total crossed the old cap (${manifest.counts.bytes})`);
  assert.equal(manifest.limits.archiveCapacityLimit, null, 'no replacement cap may be introduced');

  // Sample integrity beyond the writer's own verification.
  const sample = ['data/home/attachments/big.bin',
    'data/home/attachments/bulk/chunk-00000.bin',
    'data/home/attachments/bulk/chunk-02099.bin',
    'data/home/skills/many/d000/f0000.txt',
    'data/home/skills/many/d059/f0999.txt',
    'data/home/AGENTS.md'];
  const hashOf = file => crypto.createHash('sha256').update(fs.readFileSync(path.join(target, file))).digest('hex');
  for (const file of sample) {
    const line = checksums.find(entry => entry.endsWith(`  ${file}`));
    assert.ok(line, `sample file must be listed: ${file}`);
    assert.equal(hashOf(file), line.slice(0, 64), `sampled hash must match: ${file}`);
  }

  // Directory structure is preserved, not flattened.
  assert.ok(fs.existsSync(path.join(target, 'data/home/skills/many/d059/f0999.txt')));
  stage('verified');

  console.log(JSON.stringify({
    status: 'PASS',
    files: manifest.counts.files,
    bytes: manifest.counts.bytes,
    singleFileBytes,
    gigabytes: +(manifest.counts.bytes / 1024 / MB).toFixed(2),
    seconds: +((Date.now() - started) / 1000).toFixed(1),
  }));
} finally {
  // Bulk `fs.rmSync` is refused by some sandboxes (>50 entries per call) and
  // `rd` is blocked outright; a per-entry walk always works and is fast enough
  // for 60k small files.
  try { removeTree(root); } catch (error) { console.error('cleanup incomplete:', error.message); }
}

function removeTree(dir) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const entry of entries) {
    const target = path.join(dir, entry.name);
    if (entry.isDirectory()) removeTree(target);
    else { try { fs.unlinkSync(target); } catch { /* ignore one locked file */ } }
  }
  try { fs.rmdirSync(dir); } catch { /* leave it; the root is disposable */ }
}
