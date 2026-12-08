'use strict';
// Shared filesystem primitives for the folder-based environment backup.
// Deliberately contains no archive reader/writer and no archive-wide capacity
// limits: the backup writes a directory tree, so the only bound left is the
// in-memory decode budget used for session files that must be parsed.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

/** Bytes a single file may occupy in memory when it must be decoded. */
const MAX_IN_MEMORY = 512 * 1024 * 1024;
const COPY_CHUNK = 1024 * 1024;

const fail = code => { throw Object.assign(new Error(code), { code }); };
const sha = data => crypto.createHash('sha256').update(data).digest('hex');

function safeName(name) {
  if (typeof name !== 'string' || !name || name.length > 2048 || name.includes('\\')) fail('UNSAFE_ARCHIVE_PATH');
  for (const part of name.split('/')) {
    if (!part || part === '.' || part === '..' || /[<>:"|?*\x00-\x1f\x7f]/.test(part) || /[. ]$/.test(part)
      || /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(part)) fail('UNSAFE_ARCHIVE_PATH');
  }
  return name;
}

function noLinks(target) {
  if (!path.isAbsolute(target)) fail('ABSOLUTE_PATH_REQUIRED');
  let current = path.parse(target).root;
  for (const part of target.slice(current.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    let st;
    try { st = fs.lstatSync(current); } catch (e) { if (e.code === 'ENOENT') return; throw e; }
    if (st.isSymbolicLink() || fs.realpathSync.native(current).toLowerCase() !== path.resolve(current).toLowerCase()) fail('REPARSE_REFUSED');
  }
}

function exists(p) { try { fs.lstatSync(p); return true; } catch (e) { if (e.code === 'ENOENT') return false; throw e; } }

function privateAccess(target, directory = false) {
  if (process.platform !== 'win32') { fs.chmodSync(target, directory ? 0o700 : 0o600); return; }
  const who = spawnSync('whoami.exe', ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf8', windowsHide: true });
  const sid = who.status === 0 && who.stdout.match(/S-1-5-\d+(?:-\d+)+/i)?.[0];
  if (!sid) fail('PRIVATE_ACL_FAILED');
  const inherit = directory ? '(OI)(CI)' : '';
  const result = spawnSync('icacls.exe', [target, '/inheritance:r', '/grant:r', `*${sid}:${inherit}F`, `*S-1-5-18:${inherit}F`], { encoding: 'utf8', windowsHide: true });
  if (result.status !== 0) fail('PRIVATE_ACL_FAILED');
}

// Preflight the destination volume before a long scan: a read-only share, a
// FAT stick or a policy-locked folder should fail immediately and with a code
// the UI can explain, not halfway through several gigabytes of copying.
function probeVolume(directory) {
  const base = path.join(directory, '.packer-volume-probe-' + process.pid + '-' + Date.now().toString(36));
  try { fs.writeFileSync(base, Buffer.from('probe'), { mode: 0o600, flag: 'wx' }); }
  catch (e) { return e.code === 'ENOSPC' ? 'TARGET_VOLUME_FULL' : 'TARGET_VOLUME_NOT_WRITABLE'; }
  try {
    try { privateAccess(base); } catch { return 'TARGET_VOLUME_NO_ACL'; }
    return null;
  } finally {
    try { fs.unlinkSync(base); } catch { /* best effort */ }
  }
}

function identity(st) { return `${st.dev}:${st.ino}`; }

// NTFS file ids are 64-bit and routinely exceed 2^53, where a double stops being
// lossless. identity() is only safe against itself; comparisons between two
// different objects must use the bigint form.
function identityExact(target) {
  const st = fs.lstatSync(target, { bigint: true });
  return `${st.dev}:${st.ino}`;
}

function readStable(file, maxBytes = MAX_IN_MEMORY) {
  const before = fs.lstatSync(file);
  if (!before.isFile() || before.isSymbolicLink() || before.size > maxBytes) fail('SOURCE_TYPE_OR_SIZE');
  const fd = fs.openSync(file, 'r');
  try {
    if (identity(fs.fstatSync(fd)) !== identity(before)) fail('SOURCE_CHANGED');
    const data = fs.readFileSync(fd), after = fs.fstatSync(fd);
    if (data.length !== before.size || before.mtimeMs !== after.mtimeMs || before.ctimeMs !== after.ctimeMs) fail('SOURCE_CHANGED');
    return data;
  } finally { fs.closeSync(fd); }
}

/**
 * Copy one regular file to an exact destination, hashing while streaming.
 *
 * Never loads the whole file: a single 4 GiB file is copied in 1 MiB chunks,
 * which is what removes the old 128 MiB entry limit. The source is held open
 * for the whole copy and its identity, size and timestamps are compared before
 * and after, so a writer that modifies it mid-copy fails the backup instead of
 * producing a silently inconsistent backup.
 */
function copyFileStable(source, destination, options = {}) {
  const before = fs.lstatSync(source);
  if (!before.isFile() || before.isSymbolicLink()) fail('SOURCE_TYPE_OR_SIZE');
  const inFd = fs.openSync(source, 'r');
  let outFd = null;
  try {
    if (identity(fs.fstatSync(inFd)) !== identity(before)) fail('SOURCE_CHANGED');
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    outFd = fs.openSync(destination, 'wx', 0o600);
    const hash = crypto.createHash('sha256');
    const chunk = Buffer.allocUnsafe(COPY_CHUNK);
    let total = 0, n;
    while ((n = fs.readSync(inFd, chunk, 0, chunk.length, null)) > 0) {
      if (options.aborted?.()) fail('BACKUP_ABORTED');
      hash.update(chunk.subarray(0, n));
      let written = 0;
      while (written < n) written += fs.writeSync(outFd, chunk, written, n - written);
      total += n;
      options.onProgress?.(total);
    }
    // No per-file fsync: on a 60k-file environment it dominates the runtime and
    // still cannot make the directory entries durable. The commit step closes
    // every handle before the tree is renamed, and the verification pass
    // re-reads the published tree, which is the guarantee this tool offers.
    const after = fs.fstatSync(inFd);
    if (total !== before.size || before.mtimeMs !== after.mtimeMs || before.ctimeMs !== after.ctimeMs) fail('SOURCE_CHANGED');
    return { bytes: total, sha256: hash.digest('hex') };
  } catch (e) {
    if (e?.code === 'ENOSPC') fail('ENOSPC');
    throw e;
  } finally {
    if (outFd !== null) { try { fs.closeSync(outFd); } catch { /* ignore */ } }
    fs.closeSync(inFd);
  }
}

function writeFileAtomic(file, data, mode = 0o600) {
  const temp = file + '.' + crypto.randomBytes(6).toString('hex') + '.tmp';
  fs.mkdirSync(path.dirname(file), { recursive: true });
  try {
    fs.writeFileSync(temp, data, { flag: 'wx', mode });
    fs.renameSync(temp, file);
  } finally {
    if (exists(temp)) { try { fs.unlinkSync(temp); } catch { /* ignore */ } }
  }
}

/** Remove one directory tree, but only the tree whose identity we recorded. */
function removeOwnedTree(dir, expectedIdentity) {
  if (!exists(dir)) return true;
  try {
    if (expectedIdentity && identityExact(dir) !== expectedIdentity) return false;
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 120 });
    return !exists(dir);
  } catch { return !exists(dir); }
}

module.exports = {
  MAX_IN_MEMORY,
  COPY_CHUNK,
  fail,
  sha,
  safeName,
  noLinks,
  exists,
  privateAccess,
  probeVolume,
  identity,
  identityExact,
  readStable,
  copyFileStable,
  writeFileAtomic,
  removeOwnedTree,
};
