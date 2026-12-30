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
// Shipped docs must not keep relative links to files trimmed from the package.
{
  const shipped = new Set(files);
  const missing = [];
  for (const entry of files.filter(e => e.endsWith('.md'))) {
    const rel = entry.slice('package/'.length);
    const text = fs.readFileSync(path.join(root, rel.split('/').join(path.sep)), 'utf8');
    for (const match of text.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
      const target = match[1].trim();
      if (!target || /^(?:https?:|#|mailto:)/.test(target)) continue;
      const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(rel), target.split('#')[0]));
      if (!shipped.has(`package/${resolved}`)) missing.push({ from: rel, target });
    }
  }
  assert.equal(missing.length, 0, `shipped docs link to files outside the package: ${JSON.stringify(missing.slice(0, 5))}`);
  // HTML <img> references must use remote URLs or files actually in the package.
  const missingImages = [];
  for (const entry of files.filter(e => e.endsWith('.md'))) {
    const rel = entry.slice('package/'.length);
    const text = fs.readFileSync(path.join(root, rel.split('/').join(path.sep)), 'utf8');
    for (const match of text.matchAll(/<img\b[^>]*\bsrc=["']([^"']+)["']/gi)) {
      const target = match[1].trim();
      if (!target || /^(?:https?:|data:)/i.test(target)) continue;
      const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(rel), target.split('#')[0]));
      if (!shipped.has(`package/${resolved}`)) missingImages.push({ from: rel, src: target });
    }
  }
  assert.equal(missingImages.length, 0, `shipped docs reference images outside the package: ${JSON.stringify(missingImages.slice(0, 5))}`);
}
for (const req of ['package/AGENTS.md', 'package/package.json', 'package/index.js', 'package/client.js', 'package/CHANGELOG.md', 'package/LICENSE', 'package/README.md', 'package/README.en.md', 'package/THIRD_PARTY_NOTICES.md', 'package/cordis.patch.yml', 'package/icon.svg', 'package/bin/cold-backup.mjs', 'package/bin/pick-folder.ps1', 'package/lib/folder-backup.js', 'package/lib/backup-docs.js', 'package/lib/compat.js', 'package/lib/preflight.js', 'package/vendor/semver.mjs', 'package/vendor/semver.LICENSE', 'package/vendor/js-yaml.mjs', 'package/vendor/js-yaml.LICENSE', 'package/assets/credentials.cjs', 'package/assets/backup-scan.cjs', 'package/locale/zh.json', 'package/locale/en.json', 'package/docs/AGENT-RECOVERY.md', 'package/docs/BACKUP-FORMAT.md', 'package/docs/CLEANUP.md', 'package/docs/COMPATIBILITY.md', 'package/docs/PROVENANCE.md', 'package/docs/RELEASE-0.8.5.md', 'package/docs/UPGRADE-ROLLBACK.md']) {
  assert.ok(files.includes(req), `missing required file in TGZ: ${req}`);
}
// Release allowlist: only the v0.8.5 release notes ship from docs/, and
// development-only docs/tools never ship (see package.json#files).
const shippedDocs = files.filter(entry => entry.startsWith('package/docs/'));
assert.deepEqual(shippedDocs, [
  'package/docs/AGENT-RECOVERY.md', 'package/docs/BACKUP-FORMAT.md', 'package/docs/CLEANUP.md',
  'package/docs/COMPATIBILITY.md', 'package/docs/PROVENANCE.md', 'package/docs/RELEASE-0.8.5.md',
  'package/docs/UPGRADE-ROLLBACK.md',
], 'docs/ in the TGZ must be exactly the release allowlist');
for (const forbidden of [
  'package/bin/restore.mjs', 'package/lib/restore.js', 'package/lib/semver-lite.js',
  'package/bin/build-tgz.mjs', 'package/lib/tgz.js', 'package/DESIGN.md',
  'package/lib/preflight-worker.js', 'package/docs/BUILD-TEST.md', 'package/docs/ui-design.md', 'package/docs/RELEASE-0.8.0.md',
]) {
  assert.equal(files.includes(forbidden), false, `non-release file shipped: ${forbidden}`);
}
assert.equal(files.some(entry => /^package\/docs\/RELEASE-0\.(?:6|7|8\.[01])\./i.test(entry) || /^package\/docs\/history\//.test(entry)), false, 'historical release notes/history must stay in the repository only');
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
  assert.equal(pkg.engines?.dsh, '0.4.0-rc.1');
  assert.equal(pkg.exports?.['./package.json'], './package.json');
  assert.equal(pkg.exports?.['./client'], './client.js');
  console.log(JSON.stringify({ status: 'PASS', bytes: tgzBuf.length, sha256: tgzSha, files: files.length, checks: 11 }));
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
