import fs from 'node:fs';
import path from 'node:path';

/**
 * Read the DSH version from the installed desktop application.
 *
 * Electron virtualises `.asar` as a directory, so a plain read of
 * `dsh/package.json` works inside the Host. A plain Node process falls back to
 * a bounded raw ASAR header read. Returning null is a real answer: the backup
 * records "version unknown" instead of inventing one.
 */
export function readAsarVersion(asarPath) {
  if (typeof asarPath !== 'string' || !asarPath) return null;
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(asarPath, 'dsh', 'package.json'), 'utf8'));
    if (typeof pkg.version === 'string') return pkg.version;
  } catch { /* plain Node falls back to the raw reader below */ }
  try {
    const fd = fs.openSync(asarPath, 'r');
    try {
      const head = Buffer.alloc(16);
      fs.readSync(fd, head, 0, 16, 0);
      if (head.readUInt32LE(0) !== 4) return null;
      const headerSize = head.readUInt32LE(4);
      const jsonSize = head.readUInt32LE(12);
      const headerBuffer = Buffer.alloc(jsonSize);
      fs.readSync(fd, headerBuffer, 0, jsonSize, 16);
      const header = JSON.parse(headerBuffer.toString('utf8'));
      const node = header.files?.dsh?.files?.['package.json'] ?? header.files?.['package.json'];
      if (!node || typeof node.offset !== 'string') return null;
      const data = Buffer.alloc(Number(node.size));
      fs.readSync(fd, data, 0, data.length, 8 + headerSize + Number(node.offset));
      const pkg = JSON.parse(data.toString('utf8'));
      return typeof pkg.version === 'string' ? pkg.version : null;
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return null;
  }
}

/**
 * Resolve the running DSH version from every available installation anchor:
 * an explicit Desktop root, the executable directory (Desktop/Electron), and
 * an `app.asar` path embedded in argv (a CLI launched from the installed
 * package). Returns null when none yields a readable manifest.
 */
export function resolveDshVersion({ appRoot, execPath = process.execPath, argv = process.argv } = {}) {
  const candidates = [];
  const add = p => { if (typeof p === 'string' && p && !candidates.includes(p)) candidates.push(p); };
  if (appRoot) add(path.join(appRoot, 'resources', 'app.asar'));
  if (typeof process.env.DSH_DESKTOP_ROOT === 'string' && process.env.DSH_DESKTOP_ROOT.trim()) {
    add(path.join(process.env.DSH_DESKTOP_ROOT.trim(), 'resources', 'app.asar'));
  }
  if (typeof execPath === 'string' && execPath) add(path.join(path.dirname(execPath), 'resources', 'app.asar'));
  for (const arg of argv) {
    if (typeof arg !== 'string') continue;
    const normalized = arg.replace(/\\/g, '/');
    const index = normalized.toLowerCase().indexOf('/resources/app.asar');
    if (index >= 0) add(path.resolve(arg.slice(0, index), 'resources', 'app.asar'));
  }
  for (const candidate of candidates) {
    const version = readAsarVersion(candidate);
    if (version) return version;
  }
  return null;
}
