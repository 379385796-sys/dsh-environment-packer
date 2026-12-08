import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Destination folder selection, independent of any UI.
 *
 * v0.7.6 writes a folder, so the destination is a parent directory plus a
 * generated folder name. The name is never reused and an existing folder is
 * never overwritten: uniqueness is checked here and enforced again at commit.
 */

export class TargetDirectoryError extends Error {
  constructor(code) {
    super(code);
    this.name = 'TargetDirectoryError';
    this.code = code;
  }
}

function stamp(date = new Date()) {
  const p = n => String(n).padStart(2, '0');
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`;
}

export function defaultFolderName(date) {
  return `DSH-Backup-${stamp(date)}`;
}

/** Reduce arbitrary text to a single safe folder name (no separators, no dots). */
export function safeFolderName(value) {
  const base = typeof value === 'string'
    ? path.win32.basename(value.trim()).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '')
    : '';
  if (!base || base === '.' || base === '..') return defaultFolderName();
  return base.slice(0, 120);
}

/** A destination directory the operator can actually write to. */
export function defaultDirectory() {
  const home = process.env.USERPROFILE || os.homedir();
  if (!home) return process.cwd();
  for (const name of ['Documents', '文档']) {
    const candidate = path.join(home, name);
    try {
      if (fs.statSync(candidate, { throwIfNoEntry: false })?.isDirectory()) return candidate;
    } catch { /* keep looking */ }
  }
  return home;
}

export function resolveDirectory(directory) {
  if (typeof directory !== 'string' || directory.trim() === '') throw new TargetDirectoryError('TARGET_DIRECTORY_REQUIRED');
  // A pasted Explorer path arrives quoted often enough to be worth unwrapping.
  const unwrapped = directory.trim().replace(/^"(.*)"$/, '$1').trim();
  if (!path.isAbsolute(unwrapped)) throw new TargetDirectoryError('TARGET_DIRECTORY_NOT_ABSOLUTE');
  const parent = path.resolve(unwrapped);
  const stat = fs.statSync(parent, { throwIfNoEntry: false });
  if (!stat) throw new TargetDirectoryError('TARGET_DIRECTORY_MISSING');
  if (!stat.isDirectory()) throw new TargetDirectoryError('TARGET_DIRECTORY_NOT_FOLDER');
  return parent;
}

/**
 * The first free folder name for `base` inside `parent`.
 *
 * Two backups started in the same second must not collide, and an existing
 * folder is never reused — the name simply gets a suffix.
 */
export function nextAvailableFolder(parent, base = defaultFolderName()) {
  const parentPath = path.resolve(parent);
  const name = safeFolderName(base);
  let candidate = path.join(parentPath, name);
  for (let i = 2; i < 1000 && fs.existsSync(candidate); i += 1) candidate = path.join(parentPath, `${name}-${i}`);
  if (fs.existsSync(candidate)) throw new TargetDirectoryError('TARGET_NAME_EXHAUSTED');
  return candidate;
}
