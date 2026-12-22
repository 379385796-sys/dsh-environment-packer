// Release packaging: repository -> dsh-environment-packer-<version>.tgz
//
// The archive layout is the npm convention (`package/...`), because DSH installs
// the file through its package manager. Only `package.json#files` is packed:
// release allowlist (patterns) minus `!` exclusions. Development-only docs,
// historical release notes, build tools and tests must not match the allowlist.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { packToTgz } from '../lib/tgz.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const outDir = path.join(root, 'dist');
const outPath = path.join(outDir, `dsh-environment-packer-${pkg.version}.tgz`);

function globToRegExp(pattern) {
  // `*` matches inside one segment, `**` matches across segments.
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  const body = escaped.replace(/\*\*/g, '\u0000').replace(/\*/g, '[^/]*').replace(/\u0000/g, '.*');
  return new RegExp(`^${body}$`);
}

const allowPatterns = pkg.files.filter(pattern => !pattern.startsWith('!')).map(globToRegExp);
const excludePatterns = pkg.files.filter(pattern => pattern.startsWith('!')).map(pattern => globToRegExp(pattern.slice(1)));
const matches = rel => allowPatterns.some(matcher => matcher.test(rel)) && !excludePatterns.some(matcher => matcher.test(rel));
const included = [];
const skipped = [];

function addDir(relative) {
  const abs = path.join(root, relative);
  for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
    const rel = relative ? `${relative}/${entry.name}` : entry.name;
    if (entry.isDirectory()) { addDir(rel); continue; }
    if (!entry.isFile()) { skipped.push({ path: rel, reason: 'NOT_A_FILE' }); continue; }
    if (matches(rel)) included.push(rel);
    else skipped.push({ path: rel, reason: excludePatterns.some(matcher => matcher.test(rel)) ? 'EXCLUDED_BY_RELEASE_RULE' : 'NOT_IN_FILES_WHITELIST' });
  }
}

addDir('');
// package.json is always part of the package, whether or not it is listed.
if (!included.includes('package.json')) included.push('package.json');
included.sort();

// The plugin must never ship these, whatever the whitelist says.
const FORBIDDEN = [/^test\//, /^evidence\//, /^dist\//, /^\.git/, /\.zip$/, /\.log$/, /^private-audit\//, /^artifacts\//];
const dangerous = included.filter(rel => FORBIDDEN.some(re => re.test(rel)));
if (dangerous.length) {
  console.error('refusing to package: ' + dangerous.join(', '));
  process.exit(1);
}

const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'packer-tgz-'));
const packageRoot = path.join(staging, 'package');
try {
  for (const rel of included) {
    const destination = path.join(packageRoot, rel.split('/').join(path.sep));
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.copyFileSync(path.join(root, rel.split('/').join(path.sep)), destination);
  }
  fs.mkdirSync(outDir, { recursive: true });
  if (fs.existsSync(outPath)) throw new Error(`already exists: ${outPath}`);
  const result = await packToTgz(staging, outPath);
  const hash = crypto.createHash('sha256').update(fs.readFileSync(outPath)).digest('hex');
  fs.writeFileSync(path.join(outDir, 'SHA256SUMS.txt'), `${hash}  ${path.basename(outPath)}\n`, 'utf8');
  console.log(JSON.stringify({
    status: 'PASS',
    archive: outPath,
    bytes: result.bytes,
    sha256: hash,
    files: included.length,
    skippedFromWhitelist: skipped.length,
    entries: (await import('node:zlib')).gzipSync ? undefined : undefined,
  }));
} finally {
  fs.rmSync(staging, { recursive: true, force: true });
}
