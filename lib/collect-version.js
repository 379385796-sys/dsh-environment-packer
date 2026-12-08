import fs from 'node:fs';
import path from 'node:path';

/**
 * Read the DSH version from the installed desktop application.
 *
 * Electron virtualises `.asar` as a directory, so a plain read of
 * `dsh/package.json` works inside the Host. A plain Node process falls back to a
 * bounded raw ASAR header read. Returning null is a real answer: the backup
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
