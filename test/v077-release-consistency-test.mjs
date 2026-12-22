// Verify a built release TGZ matches the working tree and SHA256SUMS. Skips
// when no local build artifact exists (release build runs this before tagging).
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const root = path.resolve(import.meta.dirname, '..');
const pkgMeta = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = pkgMeta.version;
const tgz = path.join(root, 'dist', `dsh-environment-packer-${version}.tgz`);
if (!fs.existsSync(tgz)) {
  console.log(JSON.stringify({ status: 'SKIP', reason: 'dist tgz not built' }));
  process.exit(0);
}
const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const tgzBuf = fs.readFileSync(tgz);
const tgzSha = sha(tgz);
const sums = fs.readFileSync(path.join(root, 'dist', 'SHA256SUMS.txt'), 'utf8').trim();
assert.ok(sums.startsWith(`${tgzSha}  dsh-environment-packer-${version}.tgz`), 'SHA256SUMS.txt must match built TGZ');

const tar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
const list = spawnSync(tar, ['-tzf', tgz], { encoding: 'utf8' });
assert.equal(list.status, 0, list.stderr);
const entries = list.stdout.split(/\r?\n/).filter(Boolean).sort();
const files = entries.filter(e => !e.endsWith('/'));
assert.ok(files.every(e => e.startsWith('package/')), 'all entries under package/');
assert.equal(files.filter(e => /^package\/(test|evidence|dist|\.research|\.git|private-audit|artifacts)\//.test(e)).length, 0, 'no non-release files');
assert.equal(files.filter(e => /\.(tgz|zip|log|exe|dll|node)$/i.test(e)).length, 0, 'no archives/binaries/logs in package');
for (const req of ['package/AGENTS.md', 'package/package.json', 'package/index.js', 'package/client.js', 'package/bin/build-tgz.mjs', 'package/lib/folder-backup.js', 'package/lib/backup-docs.js', 'package/lib/compat.js', 'package/vendor/semver.mjs', 'package/vendor/semver.LICENSE', 'package/assets/credentials.cjs', 'package/assets/backup-scan.cjs', 'package/docs/AGENT-RECOVERY.md', 'package/docs/RELEASE-0.8.1.md', 'package/lib/preflight.js', 'package/bin/pick-folder.ps1']) {
  assert.ok(files.includes(req), `missing required file in TGZ: ${req}`);
}
for (const forbidden of ['package/bin/restore.mjs', 'package/lib/restore.js', 'package/lib/semver-lite.js']) {
  assert.equal(files.includes(forbidden), false, `unauthorized restore execution file shipped: ${forbidden}`);
}
const temp = fs.mkdtempSync(path.join(process.env.DSH_PACKER_TEST_ROOT || os.tmpdir(), 'tgz-consistency-'));
try {
  const x = spawnSync(tar, ['-xzf', tgz, '-C', temp], { encoding: 'utf8' });
  assert.equal(x.status, 0, x.stderr);
  for (const entry of files) {
    const rel = entry.slice('package/'.length);
    const inTgz = path.join(temp, entry.split('/').join(path.sep));
    const inRepo = path.join(root, rel.split('/').join(path.sep));
    assert.ok(fs.existsSync(inRepo), `TGZ file absent from worktree: ${rel}`);
    assert.equal(sha(inTgz), sha(inRepo), `TGZ differs from worktree source: ${rel}`);
  }
  const pkg = JSON.parse(fs.readFileSync(path.join(temp, 'package', 'package.json'), 'utf8'));
  assert.equal(pkg.version, version);
  assert.equal(pkg.engines?.dsh, '0.3.0-rc.4');
  assert.equal(pkg.exports?.['./package.json'], './package.json');
  assert.equal(pkg.exports?.['./client'], './client.js');
  console.log(JSON.stringify({ status: 'PASS', bytes: tgzBuf.length, sha256: tgzSha, files: files.length, checks: 7 }));
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
