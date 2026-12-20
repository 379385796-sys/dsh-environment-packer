/**
 * Packer restore engine (v0.7.7).
 *
 * The backup folder stays read-only. Restore validates the whole backup first,
 * then merges into a target DSH environment without silently overwriting
 * target data:
 *   - missing files/directories are copied;
 *   - identical files are skipped;
 *   - differing files keep the target copy and preserve the backup copy as a
 *     reported conflict under <targetHome>/.packer-restore/<run>/conflicts/;
 *   - profile package.json, cordis.patch.yml and workspace.json are merged
 *     structurally with target values winning conflicts;
 *   - incompatible plugin bundles are not enabled; their files, dependencies
 *     and config entries are preserved and reported for upgrade/reinstall;
 *   - every mutation is snapshotted and journaled so a failure or crash can
 *     be rolled back.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { isDeepStrictEqual } from 'node:util';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { satisfies, validRange } from './semver-lite.js';
import { readAsarVersion } from './collect-version.js';

const C = createRequire(import.meta.url)('../assets/backup-core.cjs');
const A = createRequire(import.meta.url)('../assets/backup-data.cjs');
const CR = createRequire(import.meta.url)('../assets/credentials.cjs');

export const FORMAT = 'dsh-environment-backup/1';
export const RESTORE_ROOT = '.packer-restore';
const INDEXED_SESSION_LIMIT = 32 * 1024 * 1024;
const COPY_CHUNK = 1024 * 1024;

const fail = (code, extra = {}) => { throw Object.assign(new Error(code), { code, ...extra }); };
const sha = data => crypto.createHash('sha256').update(data).digest('hex');
const toPosix = p => p.split(path.sep).join('/');
const canonical = p => A.canonical(p);
const isPlainObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)
  && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
const clone = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
const pathExists = p => { try { fs.lstatSync(p); return true; } catch (e) { if (e.code === 'ENOENT') return false; throw e; } };

function hashFile(file) {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(file, 'r');
  try {
    const chunk = Buffer.allocUnsafe(COPY_CHUNK);
    let n;
    while ((n = fs.readSync(fd, chunk, 0, chunk.length, null)) > 0) hash.update(chunk.subarray(0, n));
  } finally { fs.closeSync(fd); }
  return hash.digest('hex');
}

function walkFiles(root) {
  const out = [];
  const walk = rel => {
    const abs = rel ? path.join(root, rel) : root;
    for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
      const childRel = rel ? `${rel}/${entry.name}` : entry.name;
      const childAbs = path.join(abs, entry.name);
      const st = fs.lstatSync(childAbs);
      if (st.isSymbolicLink()) fail('BACKUP_TREE_LINK_REFUSED', { path: childRel });
      if (st.isDirectory()) walk(childRel);
      else if (st.isFile()) out.push({ path: childRel, abs: childAbs, size: st.size });
      else fail('BACKUP_TREE_UNEXPECTED_ENTRY', { path: childRel });
    }
  };
  walk('');
  return out.sort((a, b) => a.path.localeCompare(b.path, 'en'));
}

/** Validate a backup folder and re-hash every file before touching a target. */
export function verifyBackupFolder(backupDir, { signal } = {}) {
  if (typeof backupDir !== 'string' || !backupDir || !path.isAbsolute(backupDir)) fail('BACKUP_DIRECTORY_REQUIRED');
  C.noLinks(backupDir);
  const st = fs.statSync(backupDir, { throwIfNoEntry: false });
  if (!st) fail('BACKUP_DIRECTORY_MISSING');
  if (!st.isDirectory()) fail('BACKUP_DIRECTORY_NOT_FOLDER');

  let manifest;
  try { manifest = JSON.parse(fs.readFileSync(path.join(backupDir, 'manifest.json'), 'utf8').replace(/^\uFEFF/, '')); }
  catch { fail('BACKUP_MANIFEST_INVALID'); }
  if (!manifest || manifest.format !== FORMAT || manifest.kind !== 'dsh-environment-backup') fail('BACKUP_FORMAT_UNSUPPORTED');

  let checksumText;
  try { checksumText = fs.readFileSync(path.join(backupDir, 'checksums.sha256'), 'utf8'); }
  catch { fail('BACKUP_CHECKSUM_LIST_MISSING'); }
  const lines = checksumText.replace(/^\uFEFF/, '').trimEnd().split(/\r?\n/).filter(Boolean);
  if (!lines.length) fail('BACKUP_CHECKSUM_LIST_EMPTY');
  const byPath = new Map(), byLower = new Map();
  for (const line of lines) {
    const split = line.indexOf('  ');
    if (split < 0) fail('BACKUP_CHECKSUM_FORMAT_INVALID');
    const hash = line.slice(0, split), rel = line.slice(split + 2);
    if (!/^[a-f0-9]{64}$/.test(hash) || !rel) fail('BACKUP_CHECKSUM_FORMAT_INVALID');
    try { C.safeName(rel); } catch { fail('UNSAFE_BACKUP_PATH', { path: rel }); }
    if (rel.includes('\\') || rel.startsWith('/') || rel.split('/').some(p => p === '.' || p === '..' || !p)) fail('UNSAFE_BACKUP_PATH', { path: rel });
    const key = rel.toLowerCase();
    if (byLower.has(key)) fail('BACKUP_CHECKSUM_DUPLICATE', { path: rel });
    byPath.set(rel, hash); byLower.set(key, { hash, path: rel });
  }
  if (!byPath.has('manifest.json')) fail('BACKUP_MANIFEST_UNCHECKSUMMED');

  const files = walkFiles(backupDir);
  const seen = new Set();
  let bytes = 0;
  for (const file of files) {
    if (signal?.aborted) fail('RESTORE_ABORTED');
    if (file.path === 'checksums.sha256') continue;
    const entry = byLower.get(file.path.toLowerCase());
    if (!entry) fail('BACKUP_UNCHECKSUMMED_FILE', { path: file.path });
    if (seen.has(entry.path)) fail('BACKUP_CHECKSUM_DUPLICATE', { path: entry.path });
    seen.add(entry.path);
    const actual = hashFile(file.abs);
    if (actual !== entry.hash) fail('BACKUP_CHECKSUM_MISMATCH', { path: file.path });
    bytes += file.size;
  }
  for (const rel of byPath.keys()) if (rel !== 'checksums.sha256' && !seen.has(rel)) fail('BACKUP_FILE_MISSING', { path: rel });
  if (Number.isSafeInteger(manifest.counts?.files) && manifest.counts.files !== byPath.size - 1) {
    fail('BACKUP_MANIFEST_INCONSISTENT', { expected: manifest.counts.files, actual: byPath.size - 1 });
  }
  const readJson = rel => {
    const abs = path.join(backupDir, rel.split('/').join(path.sep));
    if (!pathExists(abs)) return null;
    try { return JSON.parse(fs.readFileSync(abs, 'utf8').replace(/^\uFEFF/, '')); } catch { fail('BACKUP_META_INVALID', { path: rel }); }
  };
  const source = readJson('meta/source.json');
  const pluginsIndex = readJson('index/plugins.json');
  const coverage = readJson('meta/coverage.json');
  return { backupDir, manifest, checksums: byPath, byLower, files: files.map(f => f.path), bytes, source, pluginsIndex, coverage };
}

// ---------------------------------------------------------------------------
// Target/tool helpers
// ---------------------------------------------------------------------------

function appVersionOf(appRoot) {
  if (!appRoot) return null;
  try { return readAsarVersion(path.join(appRoot, 'resources', 'app.asar')); } catch { return null; }
}

export function readDshVersion(appRoot) { return appVersionOf(appRoot); }

function freeBytesAt(targetHome) {
  let probe = path.resolve(targetHome);
  while (!pathExists(probe)) {
    const parent = path.dirname(probe);
    if (parent === probe) return null;
    probe = parent;
  }
  try {
    const stat = fs.statfsSync(probe);
    const free = Number(stat.bsize) * Number(stat.bavail);
    return Number.isFinite(free) && free >= 0 ? free : null;
  } catch { return null; }
}

/** Preflight a minimum free-space budget on the target volume before writing. */
export function checkTargetCapacity(targetHome, requiredBytes, availableBytesOverride) {
  const free = Number.isFinite(availableBytesOverride) ? availableBytesOverride : freeBytesAt(targetHome);
  if (free !== null && Number.isFinite(requiredBytes) && free < requiredBytes) {
    fail('TARGET_VOLUME_FULL', { required: requiredBytes, available: free });
  }
  return { required: Number.isFinite(requiredBytes) ? requiredBytes : null, available: free };
}

/** Peak extra bytes an apply will occupy before old temp names are replaced. */
function planPeakBytes(plan) {
  let writeBytes = 0, snapshotBytes = 0, conflictBytes = 0;
  for (const op of plan.ops) {
    if (op.kind === 'copy') {
      const st = fs.statSync(path.join(plan.backup.backupDir, op.backupRel.split('/').join(path.sep)));
      writeBytes += st.size;
      if (pathExists(op.dest)) snapshotBytes += fs.lstatSync(op.dest).size;
    } else if (op.kind === 'data') {
      writeBytes += op.data.length;
      if (pathExists(op.dest)) snapshotBytes += fs.lstatSync(op.dest).size;
    }
  }
  for (const copy of plan.conflictCopies) {
    conflictBytes += fs.statSync(path.join(plan.backup.backupDir, copy.backupRel.split('/').join(path.sep))).size;
  }
  return { required: writeBytes + snapshotBytes + conflictBytes, writeBytes, snapshotBytes, conflictBytes };
}

function powershellPath() {
  return path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
}

/** Detect live DSH/plugin processes that may write the target environment. */
export function detectTargetWriters({ homeDir, runtimePath, roots = [], excludePids = [] } = {}) {
  const script = fileURLToPath(new URL('../bin/cold-processes.ps1', import.meta.url));
  const roots64 = roots.length ? Buffer.from(JSON.stringify(roots), 'utf8').toString('base64') : '';
  const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script,
    '-HomePath', homeDir, '-RuntimePath', runtimePath || '', '-ExcludePids', excludePids.join(','), '-TrackedPids', ''];
  if (roots64) args.push('-Roots64', roots64);
  const r = spawnSync(powershellPath(), args, { encoding: 'utf8', windowsHide: true, timeout: 20000, maxBuffer: 1024 * 1024 });
  if (r.status !== 0 || r.error) fail('WRITER_QUERY_FAILED');
  try {
    const parsed = JSON.parse(r.stdout.replace(/^\uFEFF/, ''));
    if (parsed.uncertain === true) fail('WRITER_QUERY_UNCERTAIN');
    return Array.isArray(parsed.writers) ? parsed.writers : [];
  } catch (e) { if (e.code) throw e; fail('WRITER_QUERY_FAILED'); }
}

// ---------------------------------------------------------------------------
// Merge helpers
// ---------------------------------------------------------------------------

/** Evaluate a plugin manifest against a target DSH version (0.3.0 rules). */
export function evaluatePluginCompatibility(manifest, targetVersion) {
  if (!manifest || typeof manifest !== 'object') return { compatible: false, requirements: {}, reason: 'MANIFEST_MISSING' };
  const requirements = {};
  if (manifest.engines && Object.prototype.hasOwnProperty.call(manifest.engines, 'dsh')) {
    const range = manifest.engines.dsh;
    if (typeof range !== 'string' || !validRange(range) || !satisfies(targetVersion, range)) {
      requirements['engines.dsh'] = typeof range === 'string' ? range : String(range);
      return { compatible: false, requirements, reason: 'engines.dsh' };
    }
    return { compatible: true, requirements: {}, reason: null };
  }
  if (manifest.peerDependencies && typeof manifest.peerDependencies === 'object') {
    for (const [name, rawRange] of Object.entries(manifest.peerDependencies)) {
      if (name !== '@deepseek-ai/dsh' && !name.startsWith('@deepseek-ai/dsh-')) continue;
      const range = ['workspace:^', 'workspace:~', 'workspace:*'].includes(rawRange) ? targetVersion : rawRange;
      if (typeof range !== 'string' || !validRange(range) || !satisfies(targetVersion, range)) requirements[name] = String(rawRange);
    }
    if (Object.keys(requirements).length) return { compatible: false, requirements, reason: 'peerDependencies' };
  }
  return { compatible: true, requirements: {}, reason: null };
}

/** Merge JSON-like values; existing target values win, missing backup values are added. */
function mergeKeepTarget(target, backup, trail, conflicts, secretKept) {
  if (isPlainObject(target) && isPlainObject(backup)) {
    const result = clone(target);
    for (const [key, value] of Object.entries(backup)) {
      const where = trail ? `${trail}.${key}` : key;
      if (!Object.prototype.hasOwnProperty.call(result, key)) {
        result[key] = clone(value);
        continue;
      }
      if (isDeepStrictEqual(result[key], value)) continue;
      if (isPlainObject(result[key]) && isPlainObject(value)) {
        result[key] = mergeKeepTarget(result[key], value, where, conflicts, secretKept);
        continue;
      }
      if (CR.isSecretKey(key) && (value === '' || value === null) && typeof result[key] === 'string' && result[key] !== '') {
        secretKept.push(where);
        continue;
      }
      conflicts.push({ type: 'config-conflict', path: where, kept: 'target' });
    }
    return result;
  }
  return clone(target);
}

function baseNameOfSpecifier(name) {
  if (typeof name !== 'string' || !name) return null;
  const parts = name.split('/');
  return name.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
}

function findPatchEntries(tree) {
  const out = new Map();
  const visit = (value) => {
    if (Array.isArray(value)) { value.forEach(visit); return; }
    if (!isPlainObject(value)) return;
    if (typeof value.id === 'string' && !out.has(value.id)) out.set(value.id, value);
    if (Array.isArray(value.insert)) visit(value.insert);
    if (Array.isArray(value.config)) visit(value.config);
  };
  visit(tree);
  return out;
}

/** Map exact paths (object keys and string values) in a YAML tree to workspace mappings. */
function remapPathTree(value, map, onChange) {
  if (typeof value === 'string') {
    const mapped = map.get(canonical(value));
    if (mapped && mapped !== value) { onChange(); return mapped; }
    return value;
  }
  if (Array.isArray(value)) return value.map(item => remapPathTree(item, map, onChange));
  if (isPlainObject(value)) {
    const out = {};
    for (const [key, inner] of Object.entries(value)) {
      let nextKey = key;
      const mappedKey = map.get(canonical(key));
      if (mappedKey && mappedKey !== key) { nextKey = mappedKey; onChange(); }
      out[nextKey] = remapPathTree(inner, map, onChange);
    }
    return out;
  }
  return value; // preserves js-yaml Expression instances
}

function mergePatchLists(targetTree, backupTree, disabledNames, conflicts, secretKept) {
  const result = clone(Array.isArray(targetTree) ? targetTree : []);
  const byId = findPatchEntries(result);
  const disabled = [];
  const added = [];
  for (const entry of Array.isArray(backupTree) ? backupTree : []) {
    if (!isPlainObject(entry)) continue;
    const pkg = baseNameOfSpecifier(entry.name);
    if (pkg && disabledNames.has(pkg)) { disabled.push(clone(entry)); continue; }
    const id = typeof entry.id === 'string' ? entry.id : null;
    if (id && byId.has(id)) {
      const targetEntry = byId.get(id);
      for (const [key, value] of Object.entries(entry)) {
        if (key === 'config') continue;
        if (!Object.prototype.hasOwnProperty.call(targetEntry, key)) targetEntry[key] = clone(value);
        else if (!isDeepStrictEqual(targetEntry[key], value)) conflicts.push({ type: 'patch-field-conflict', path: `${id}.${key}`, kept: 'target' });
      }
      if (isPlainObject(entry.config)) {
        targetEntry.config = isPlainObject(targetEntry.config)
          ? mergeKeepTarget(targetEntry.config, entry.config, `${id}.config`, conflicts, secretKept)
          : clone(targetEntry.config ?? entry.config);
        if (!isPlainObject(targetEntry.config)) targetEntry.config = clone(entry.config);
      }
      continue;
    }
    const copy = clone(entry);
    result.push(copy);
    if (id) byId.set(id, copy);
    added.push(id ?? pkg ?? '(unnamed)');
  }
  return { result, disabled, added };
}

function mergeStringArray(target, backup) {
  const base = Array.isArray(target) ? [...target] : [];
  const seen = new Set(base);
  for (const item of Array.isArray(backup) ? backup : []) {
    if (seen.has(item)) continue;
    seen.add(item); base.push(item);
  }
  return base;
}

/** Merge the backup workspace registry into the target registry. */
function mergeWorkspaceRegistry(target, backup, { workspaceMap, conflicts }) {
  const result = isPlainObject(target) ? clone(target) : {
    unit: { name: 'workspace', version: 2 },
    global: { initialized: true, workspaceIds: [], archivedSessionIds: [], pinnedSessionIds: [] },
    tables: { workspaces: {} },
  };
  if (!isPlainObject(result.unit)) result.unit = { name: 'workspace', version: 2 };
  if (!isPlainObject(result.global)) result.global = {};
  if (!isPlainObject(result.tables)) result.tables = {};
  if (!isPlainObject(result.tables.workspaces)) result.tables.workspaces = {};
  const rows = result.tables.workspaces, global = result.global;
  const listKeys = ['workspaceIds', 'archivedSessionIds', 'pinnedSessionIds'];
  for (const key of listKeys) if (!Array.isArray(global[key])) global[key] = [];
  if (typeof global.initialized !== 'boolean') global.initialized = true;

  if (!isPlainObject(backup)) {
    // target only; ensure shape but do not invent changes
    return { result, changed: !isDeepStrictEqual(result, target), workspaceIdMap: {}, added: [] };
  }
  const backupGlobal = isPlainObject(backup.global) ? backup.global : {};
  const backupRows = isPlainObject(backup.tables?.workspaces) ? backup.tables.workspaces : {};
  const targetByPath = new Map();
  for (const [id, row] of Object.entries(rows)) if (isPlainObject(row) && typeof row.path === 'string') targetByPath.set(canonical(row.path), id);
  const mapPath = value => {
    if (!workspaceMap || typeof value !== 'string') return value;
    const mapped = workspaceMap.get(canonical(value));
    return typeof mapped === 'string' && mapped ? mapped : value;
  };
  const workspaceIdMap = {};
  const added = [];
  for (const [backupId, backupRow] of Object.entries(backupRows)) {
    if (!isPlainObject(backupRow) || typeof backupRow.path !== 'string') {
      conflicts.push({ type: 'workspace-entry-invalid', path: backupId, kept: 'backup-ignored' });
      continue;
    }
    const newPath = mapPath(backupRow.path);
    const existingId = targetByPath.get(canonical(newPath));
    if (existingId) {
      workspaceIdMap[backupId] = existingId;
      const row = rows[existingId];
      const sessionIds = Array.isArray(row.sessionIds) ? [...row.sessionIds] : [];
      const seen = new Set(sessionIds);
      for (const sid of Array.isArray(backupRow.sessionIds) ? backupRow.sessionIds : []) {
        if (typeof sid !== 'string' || seen.has(sid)) continue;
        seen.add(sid); sessionIds.push(sid);
      }
      row.sessionIds = sessionIds;
      if (!Array.isArray(row.sessionIds)) row.sessionIds = [];
      if (typeof backupRow.title === 'string' && typeof row.title === 'string' && backupRow.title !== row.title) {
        conflicts.push({ type: 'workspace-title-conflict', path: row.path ?? newPath, kept: 'target' });
      }
      if (!Array.isArray(global.workspaceIds) || !global.workspaceIds.includes(existingId)) global.workspaceIds.push(existingId);
      continue;
    }
    let newId = backupId;
    if (rows[newId] && canonical(String(rows[newId].path ?? '')) !== canonical(newPath)) newId = crypto.randomUUID();
    const row = clone(backupRow);
    row.path = newPath;
    if (!Array.isArray(row.sessionIds)) row.sessionIds = [];
    if (typeof row.title !== 'string') row.title = path.win32.basename(newPath) || newPath;
    rows[newId] = row;
    targetByPath.set(canonical(newPath), newId);
    workspaceIdMap[backupId] = newId;
    if (!global.workspaceIds.includes(newId)) global.workspaceIds.push(newId);
    added.push({ workspaceId: newId, path: newPath, backupPath: backupRow.path });
  }
  for (const key of ['archivedSessionIds', 'pinnedSessionIds']) {
    global[key] = mergeStringArray(global[key], backupGlobal[key]);
  }
  const backupDefault = typeof backupGlobal.defaultWorkspaceId === 'string' ? (workspaceIdMap[backupGlobal.defaultWorkspaceId] ?? backupGlobal.defaultWorkspaceId) : undefined;
  if ((!global.defaultWorkspaceId || !rows[global.defaultWorkspaceId]) && backupDefault && rows[backupDefault]) {
    global.defaultWorkspaceId = backupDefault;
  }
  if (typeof global.initialized !== 'boolean') global.initialized = backupGlobal.initialized === true;
  return { result, changed: !isDeepStrictEqual(result, target), workspaceIdMap, added };
}

function decompressZstdFrames(bytes, limit = C.MAX_IN_MEMORY) {
  const zlib = requireZlib();
  const chunks = []; let offset = 0, total = 0;
  while (offset < bytes.length) {
    const decoded = zlib.zstdDecompressSync(bytes.subarray(offset), { maxOutputLength: limit - total, info: true });
    const used = decoded.engine.bytesWritten;
    if (!Number.isSafeInteger(used) || used <= 0 || used > bytes.length - offset) fail('SESSION_DECODE_FAILED');
    total += decoded.buffer.length;
    if (total > limit) fail('SESSION_DECODE_FAILED');
    chunks.push(decoded.buffer);
    offset += used;
  }
  return Buffer.concat(chunks, total);
}

let zlibModule;
function requireZlib() { if (!zlibModule) zlibModule = createRequire(import.meta.url)('node:zlib'); return zlibModule; }

/** Rewrite only cwd-bearing header/events for an explicitly mapped workspace. */
function rewriteSessionCwd(buffer, name, mapPath) {
  const compressed = name.endsWith('.zstd');
  let plain;
  try { plain = compressed ? decompressZstdFrames(buffer) : buffer; }
  catch { fail('SESSION_DECODE_FAILED'); }
  const end = plain.indexOf(10);
  if (end < 0) fail('SESSION_HEADER_INVALID');
  let header;
  try { header = JSON.parse(plain.subarray(0, end).toString('utf8')); } catch { fail('SESSION_HEADER_INVALID'); }
  if (header.type !== 'session' || !Number.isSafeInteger(header.version) || typeof header.id !== 'string') fail('SESSION_HEADER_INVALID');
  let changed = false;
  if (typeof header.cwd === 'string') {
    const mapped = mapPath(header.cwd);
    if (mapped !== header.cwd) { header.cwd = mapped; changed = true; }
  }
  const bodyText = plain.subarray(end + 1).toString('utf8');
  const lines = bodyText.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].trim()) continue;
    let row;
    try { row = JSON.parse(lines[i]); } catch { continue; }
    if (row?.type === 'working-directory/change' && typeof row.data?.cwd === 'string') {
      const mapped = mapPath(row.data.cwd);
      if (mapped !== row.data.cwd) { row.data.cwd = mapped; lines[i] = JSON.stringify(row); changed = true; }
    }
  }
  if (!changed) return { buffer, changed: false, header };
  const nextPlain = Buffer.concat([Buffer.from(`${JSON.stringify(header)}\n`, 'utf8'), Buffer.from(lines.join('\n'), 'utf8')]);
  const nextBuffer = compressed ? requireZlib().zstdCompressSync(nextPlain) : nextPlain;
  return { buffer: nextBuffer, changed: true, header };
}

// ---------------------------------------------------------------------------
// Planning
// ---------------------------------------------------------------------------

async function buildPlan({ backup, targetHome, profileName, targetVersion, workspaceMap = {}, includeInbox = false }) {
  if (typeof targetHome !== 'string' || !path.isAbsolute(targetHome)) fail('TARGET_HOME_REQUIRED');
  if (pathExists(targetHome)) {
    C.noLinks(targetHome);
    if (!fs.statSync(targetHome).isDirectory()) fail('TARGET_HOME_NOT_FOLDER');
  }
  if (typeof targetVersion !== 'string' || !targetVersion) fail('DSH_VERSION_REQUIRED');
  const source = backup.source ?? {};
  const name = profileName || source.profile || 'desktop';
  if (typeof name !== 'string' || !name || /[\\/]/.test(name) || name === '.' || name === '..' || name === 'node_modules') fail('PROFILE_NAME_INVALID');
  const targetProfile = path.join(targetHome, 'profiles', name);
  const map = new Map();
  for (const [oldPath, newPath] of Object.entries(workspaceMap || {})) {
    if (typeof oldPath !== 'string' || !oldPath || typeof newPath !== 'string' || !newPath || !path.isAbsolute(newPath)) fail('WORKSPACE_MAP_INVALID');
    map.set(canonical(oldPath), path.resolve(newPath));
  }
  const mapPath = value => {
    if (typeof value !== 'string') return value;
    return map.get(canonical(value)) ?? value;
  };
  const roots = Array.isArray(backup.manifest.coverage?.roots) ? backup.manifest.coverage.roots : [];
  const rootById = new Map(roots.filter(r => r && typeof r.id === 'string').map(r => [r.id, r]));
  const allowedRoots = new Set([targetHome, targetProfile]);
  for (const r of roots) if (r && typeof r.path === 'string') allowedRoots.add(path.resolve(mapPath(r.path)));

  const plan = {
    backup, targetHome, targetProfile, profileName: name, targetVersion, workspaceMap: map,
    ops: [], conflictCopies: [], conflicts: [], incompatiblePlugins: [], missingPlugins: [],
    disabledPatchEntries: [], skipped: [], warnings: [], stats: {
      plannedFiles: 0, identical: 0, conflicts: 0, disabledPlugins: 0, skippedInbox: 0,
      skippedCompatibility: 0, unrestoredRoots: 0, unrestoredNativeTools: 0,
    },
    merges: { packageJson: false, patch: false, workspace: false },
    packageInfo: null, patchInfo: null, workspaceInfo: null, sessionRewrites: [],
    disabledPluginsFilePath: null, externalTargets: [], preservedSecretFields: [],
  };
  const noteExternal = p => {
    const rel = path.relative(path.resolve(targetHome), path.resolve(p));
    if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) return;
    const shown = path.resolve(p);
    if (!plan.externalTargets.includes(shown)) plan.externalTargets.push(shown);
  };
  const addConflict = (type, data) => { plan.conflicts.push({ type, ...data }); plan.stats.conflicts++; };
  const addConflictCopy = (backupRel) => {
    plan.conflictCopies.push({ backupRel, conflictRel: `conflicts/${backupRel}` });
  };
  const readBackupFile = rel => fs.readFileSync(path.join(backup.backupDir, rel.split('/').join(path.sep)));
  const readBackupJson = rel => {
    const abs = path.join(backup.backupDir, rel.split('/').join(path.sep));
    if (!pathExists(abs)) return null;
    try { return JSON.parse(fs.readFileSync(abs, 'utf8').replace(/^\uFEFF/, '')); } catch { fail('BACKUP_JSON_INVALID', { path: rel }); }
  };
  const checksumOf = rel => backup.byLower.get(rel.toLowerCase())?.hash;
  const targetStat = dest => {
    try { return fs.lstatSync(dest); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
  };
  const targetHash = dest => {
    try { return hashFile(dest); }
    catch (e) {
      if (['EBUSY', 'EACCES', 'EPERM'].includes(e.code)) fail('TARGET_FILE_LOCKED', { path: dest });
      throw e;
    }
  };
  const assertSafeDest = dest => {
    const resolved = path.resolve(dest);
    if (!allowedRoots.size) fail('TARGET_ROOT_UNPROVEN');
    let allowed = false;
    for (const root of allowedRoots) {
      const rel = path.relative(path.resolve(root), resolved);
      if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) { allowed = true; break; }
    }
    if (!allowed) fail('TARGET_PATH_OUTSIDE_ENVIRONMENT', { path: resolved });
    const inBackup = path.relative(path.resolve(backup.backupDir), resolved);
    if (inBackup === '' || (!inBackup.startsWith('..') && !path.isAbsolute(inBackup))) fail('TARGET_INSIDE_BACKUP', { path: resolved });
    return resolved;
  };
  const planRaw = (backupRel, dest, tag, extra = {}) => {
    const expected = checksumOf(backupRel);
    if (!expected) fail('BACKUP_FILE_UNINDEXED', { path: backupRel });
    if (!extra.destUnchecked) { dest = assertSafeDest(dest); }
    const st = targetStat(dest);
    if (!st) {
      plan.ops.push({ kind: 'copy', backupRel, dest, expectedSha: expected, tag, action: 'create', ...extra });
      plan.stats.plannedFiles++;
      return 'create';
    }
    if (st.isSymbolicLink()) fail('TARGET_REPARSE_REFUSED', { path: dest });
    if (!st.isFile()) fail('TARGET_TYPE_CONFLICT', { path: dest });
    const actual = targetHash(dest);
    if (actual === expected) {
      plan.stats.identical++;
      return 'identical';
    }
    addConflict('file-conflict', { path: dest, backupPath: backupRel, kept: 'target', backupPreserved: true });
    addConflictCopy(backupRel);
    return 'conflict';
  };

  const backupFiles = backup.files.filter(rel => rel.startsWith('data/'));
  const dataFiles = backupFiles;

  // ---- profile package analysis -------------------------------------------
  const backupProfilePkg = readBackupJson('data/profile/package.json');
  if (!backupProfilePkg) fail('BACKUP_PROFILE_PACKAGE_MISSING');
  const targetProfilePkgPath = path.join(targetProfile, 'package.json');
  let targetProfilePkg = null, targetProfilePkgRaw = null;
  if (pathExists(targetProfilePkgPath)) {
    try { targetProfilePkgRaw = fs.readFileSync(targetProfilePkgPath, 'utf8'); targetProfilePkg = JSON.parse(targetProfilePkgRaw.replace(/^\uFEFF/, '')); }
    catch (e) {
      if (['EBUSY', 'EACCES', 'EPERM'].includes(e?.code)) fail('TARGET_FILE_LOCKED', { path: targetProfilePkgPath });
      fail('TARGET_PROFILE_PACKAGE_INVALID');
    }
    if (!isPlainObject(targetProfilePkg)) fail('TARGET_PROFILE_PACKAGE_INVALID');
  }
  // Backup installed plugin manifests (only exact package roots).
  const backupManifestByPkg = new Map();
  for (const rel of dataFiles) {
    const m = rel.match(/^data\/profile\/node_modules\/((?:@[^/]+\/)?[^/]+)\/package\.json$/);
    if (!m) continue;
    const pkg = readBackupJson(rel);
    if (pkg && typeof pkg === 'object') backupManifestByPkg.set(m[1], pkg);
  }
  const targetManifestByPkg = new Map();
  const targetNodeModules = path.join(targetProfile, 'node_modules');
  const readTargetPkg = pkgName => {
    if (targetManifestByPkg.has(pkgName)) return targetManifestByPkg.get(pkgName);
    const file = path.join(targetNodeModules, ...pkgName.split('/'), 'package.json');
    let manifest = null;
    if (pathExists(file)) {
      try { manifest = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch { manifest = null; }
    }
    targetManifestByPkg.set(pkgName, manifest);
    return manifest;
  };
  const backupDeps = { ...(isPlainObject(backupProfilePkg.dependencies) ? backupProfilePkg.dependencies : {}),
    ...(isPlainObject(backupProfilePkg.optionalDependencies) ? backupProfilePkg.optionalDependencies : {}) };
  const backupBundles = Array.isArray(backupProfilePkg.dsh?.profile?.bundles) ? backupProfilePkg.dsh.profile.bundles : [];
  const targetBundles = Array.isArray(targetProfilePkg?.dsh?.profile?.bundles) ? targetProfilePkg.dsh.profile.bundles : [];
  const allPluginNames = new Set([...Object.keys(backupDeps), ...backupBundles.filter(n => typeof n === 'string')]);
  const disabledNames = new Set();
  const pluginStates = new Map();
  for (const pluginName of [...allPluginNames].sort()) {
    const targetManifest = readTargetPkg(pluginName);
    const backupManifest = backupManifestByPkg.get(pluginName) ?? null;
    const manifest = targetManifest ?? backupManifest;
    const version = manifest?.version ?? backupManifest?.version ?? null;
    if (!manifest) {
      if (pluginName.startsWith('@deepseek-ai/')) {
        pluginStates.set(pluginName, { name: pluginName, version: null, builtin: true, compatible: true, requirements: {}, reason: null });
      } else {
        disabledNames.add(pluginName);
        plan.missingPlugins.push({ name: pluginName, version, reason: 'PLUGIN_PACKAGE_MISSING', action: 'not-enabled' });
        plan.stats.disabledPlugins++;
        pluginStates.set(pluginName, { name: pluginName, version, compatible: false, reason: 'PLUGIN_PACKAGE_MISSING' });
      }
      continue;
    }
    const evaluation = evaluatePluginCompatibility(manifest, targetVersion);
    const state = { name: pluginName, version, compatible: evaluation.compatible, requirements: evaluation.requirements, reason: evaluation.reason };
    pluginStates.set(pluginName, state);
    if (!evaluation.compatible) {
      disabledNames.add(pluginName);
      const entry = {
        name: pluginName, version, requirements: evaluation.requirements, reason: evaluation.reason,
        action: 'not-enabled', filesRestored: true, configPreservedIn: 'disabled-plugins.yml',
        upgradeRequired: `Install a version of ${pluginName} compatible with DSH ${targetVersion}, then add it to dsh.profile.bundles and restore its patch entry from disabled-plugins.yml.`,
      };
      plan.incompatiblePlugins.push(entry);
      plan.stats.disabledPlugins++;
    }
  }

  // ---- merge profile package.json -----------------------------------------
  {
    const result = isPlainObject(targetProfilePkg) ? clone(targetProfilePkg) : {};
    const conflicts = [];
    const secretKept = [];
    for (const key of ['dependencies', 'optionalDependencies']) {
      if (!isPlainObject(backupProfilePkg[key])) continue;
      if (!isPlainObject(result[key])) result[key] = {};
      for (const [dep, spec] of Object.entries(backupProfilePkg[key])) {
        if (!Object.prototype.hasOwnProperty.call(result[key], dep)) { result[key][dep] = spec; continue; }
        if (result[key][dep] !== spec) conflicts.push({ type: 'dependency-spec-conflict', path: `${key}.${dep}`, kept: 'target', backupSpec: spec });
      }
    }
    const targetBundleList = Array.isArray(targetProfilePkg?.dsh?.profile?.bundles) ? [...targetProfilePkg.dsh.profile.bundles] : [];
    const addedBundles = [];
    for (const bundle of backupBundles) {
      if (typeof bundle !== 'string' || targetBundleList.includes(bundle)) continue;
      if (disabledNames.has(bundle)) continue;
      const state = pluginStates.get(bundle);
      if (!state || state.compatible !== true) continue;
      targetBundleList.push(bundle);
      addedBundles.push(bundle);
    }
    if (!isPlainObject(result.dsh)) result.dsh = {};
    if (!isPlainObject(result.dsh.profile)) result.dsh.profile = {};
    if (targetProfilePkg?.dsh?.profile?.bundles !== undefined || targetBundleList.length) result.dsh.profile.bundles = targetBundleList;
    else if (Array.isArray(backupProfilePkg.dsh?.profile?.bundles)) result.dsh.profile.bundles = targetBundleList;
    for (const [key, value] of Object.entries(backupProfilePkg)) {
      if (key === 'dependencies' || key === 'optionalDependencies' || key === 'dsh') continue;
      if (!Object.prototype.hasOwnProperty.call(result, key)) result[key] = clone(value);
      else if (!isDeepStrictEqual(result[key], value)) conflicts.push({ type: 'package-field-conflict', path: key, kept: 'target' });
    }
    // Preserve other dsh fields (bundles already merged)
    if (isPlainObject(backupProfilePkg.dsh)) {
      for (const [key, value] of Object.entries(backupProfilePkg.dsh)) {
        if (key === 'profile') continue;
        if (!Object.prototype.hasOwnProperty.call(result.dsh, key)) result.dsh[key] = clone(value);
        else if (!isDeepStrictEqual(result.dsh[key], value)) conflicts.push({ type: 'package-field-conflict', path: `dsh.${key}`, kept: 'target' });
      }
      if (isPlainObject(backupProfilePkg.dsh.profile)) {
        for (const [key, value] of Object.entries(backupProfilePkg.dsh.profile)) {
          if (key === 'bundles') continue;
          if (!Object.prototype.hasOwnProperty.call(result.dsh.profile, key)) result.dsh.profile[key] = clone(value);
        }
      }
    }
    const changed = !targetProfilePkg || !isDeepStrictEqual(result, targetProfilePkg);
    plan.packageInfo = { result, conflicts, secretKept, addedBundles, disabledNames: [...disabledNames] };
    plan.preservedSecretFields.push(...secretKept);
    plan.merges.packageJson = changed;
    if (changed) {
      const data = Buffer.from(`${JSON.stringify(result, null, 2)}\n`, 'utf8');
      plan.ops.push({ kind: 'data', dest: assertSafeDest(targetProfilePkgPath), data, verifySha: sha(data), tag: 'profile-package', action: targetProfilePkg ? 'merge' : 'create' });
    }
    for (const c of conflicts) plan.conflicts.push(c);
    if (conflicts.length) plan.stats.conflicts += conflicts.length;
  }

  // ---- plugin node_modules plan -------------------------------------------
  const pkgVersions = new Map();
  for (const [pkgName] of backupManifestByPkg) {
    const t = readTargetPkg(pkgName);
    pkgVersions.set(pkgName, { target: t, backup: backupManifestByPkg.get(pkgName) });
  }
  const pkgConflictNames = new Set();
  const packageConflictDetails = [];
  for (const [pkgName, { target, backup: backupManifest }] of pkgVersions) {
    const dir = path.join(targetNodeModules, ...pkgName.split('/'));
    if (!pathExists(dir)) continue;
    const st = targetStat(dir);
    // A linked package directory (for example a pnpm junction) must never be
    // written through: merging files into it could mutate a shared virtual
    // store or another profile. Keep the target package intact and report it.
    if (st?.isSymbolicLink()) {
      pkgConflictNames.add(pkgName);
      packageConflictDetails.push({ name: pkgName, targetVersion: target?.version ?? null, backupVersion: backupManifest?.version ?? null,
        reason: 'TARGET_PACKAGE_LINKED_KEEP_TARGET' });
      continue;
    }
    if (!st || !st.isDirectory()) { continue; }
    if (!target) {
      pkgConflictNames.add(pkgName);
      packageConflictDetails.push({ name: pkgName, targetVersion: null, backupVersion: backupManifest?.version ?? null, reason: 'TARGET_PACKAGE_MANIFEST_MISSING' });
      continue;
    }
    if (backupManifest && target.version !== backupManifest.version) {
      pkgConflictNames.add(pkgName);
      packageConflictDetails.push({ name: pkgName, targetVersion: target.version ?? null, backupVersion: backupManifest.version ?? null, reason: 'PLUGIN_PACKAGE_VERSION_CONFLICT' });
    }
  }
  for (const d of packageConflictDetails) {
    addConflict('plugin-package-conflict', { ...d, kept: 'target', backupPreservedInBackup: true });
  }
  if (packageConflictDetails.length) plan.packageInfo.packageConflicts = packageConflictDetails;

  const nmPrefix = 'data/profile/node_modules/';
  for (const rel of dataFiles) {
    if (!rel.startsWith(nmPrefix)) continue;
    const rest = rel.slice(nmPrefix.length);
    const parts = rest.split('/');
    let pkgName;
    if (parts[0].startsWith('@')) pkgName = parts.length >= 2 ? `${parts[0]}/${parts[1]}` : null;
    else pkgName = parts[0];
    const dest = path.join(targetNodeModules, ...rest.split('/'));
    if (pkgName && pkgVersions.has(pkgName) && pkgConflictNames.has(pkgName)) {
      // Keep the target package intact (no mixing versions).
      continue;
    }
    planRaw(rel, dest, 'node-module');
  }

  // ---- other profile files ------------------------------------------------
  const skipProfile = new Set(['data/profile/node_modules', 'data/profile/package.json']);
  for (const rel of dataFiles) {
    if (!rel.startsWith('data/profile/')) continue;
    if (rel.startsWith('data/profile/node_modules/') || rel === 'data/profile/package.json') continue;
    if (rel === 'data/profile/cordis.patch.yml') continue;
    if (rel === 'data/profile/compatibility.json') {
      plan.skipped.push({ path: rel, reason: 'compatibility-exemptions-not-transferred' });
      plan.stats.skippedCompatibility++;
      continue;
    }
    planRaw(rel, path.join(targetProfile, rel.slice('data/profile/'.length).split('/').join(path.sep)), 'profile-file');
  }

  // ---- merge profile cordis.patch.yml -------------------------------------
  {
    const backupPatchRel = 'data/profile/cordis.patch.yml';
    const backupPatchAbs = path.join(backup.backupDir, backupPatchRel.split('/').join(path.sep));
    if (pathExists(backupPatchAbs)) {
      const Y = await A.yaml();
      let backupTree;
      try { backupTree = Y.load(fs.readFileSync(backupPatchAbs, 'utf8').replace(/^\uFEFF/, '')); } catch { fail('BACKUP_PATCH_INVALID'); }
      if (!Array.isArray(backupTree)) fail('BACKUP_PATCH_INVALID');
      let patchMappingChanged = false;
      if (map.size) {
        backupTree = remapPathTree(backupTree, map, () => { patchMappingChanged = true; });
      }
      const targetPatchPath = path.join(targetProfile, 'cordis.patch.yml');
      let targetTree = [], targetRaw = null, targetExists = false;
      if (pathExists(targetPatchPath)) {
        targetExists = true;
        try { targetRaw = fs.readFileSync(targetPatchPath, 'utf8'); targetTree = Y.load(targetRaw.replace(/^\uFEFF/, '')); } catch { fail('TARGET_PATCH_INVALID'); }
        if (targetTree == null) targetTree = [];
        if (!Array.isArray(targetTree)) fail('TARGET_PATCH_INVALID');
      }
      const conflicts = [], secretKept = [];
      const merged = mergePatchLists(targetTree, backupTree, disabledNames, conflicts, secretKept);
      plan.disabledPatchEntries = merged.disabled;
      plan.patchInfo = { added: merged.added, disabled: merged.disabled.length, conflicts: conflicts.length };
      plan.preservedSecretFields.push(...secretKept);
      for (const c of conflicts) plan.conflicts.push(c);
      if (conflicts.length) plan.stats.conflicts += conflicts.length;
      const changed = !targetExists || !isDeepStrictEqual(merged.result, targetTree);
      plan.merges.patch = changed;
      if (changed) {
        let data;
        if (!targetExists && merged.disabled.length === 0 && !patchMappingChanged) {
          // No disabled entries or mapped paths: preserve the backup bytes and comments verbatim.
          data = fs.readFileSync(backupPatchAbs);
        } else {
          data = Buffer.from(`${Y.dump(merged.result)}`, 'utf8');
        }
        plan.ops.push({ kind: 'data', dest: assertSafeDest(targetPatchPath), data, verifySha: sha(data), tag: 'profile-patch', action: targetExists ? 'merge' : 'create' });
      }
    }
  }

  // ---- workspace registry merge -------------------------------------------
  {
    const backupWsRel = 'data/home/storages/workspace.json';
    const backupWsAbs = path.join(backup.backupDir, backupWsRel.split('/').join(path.sep));
    if (pathExists(backupWsAbs)) {
      const backupWs = readBackupJson(backupWsRel);
      const targetWsPath = path.join(targetHome, 'storages', 'workspace.json');
      let targetWs = null, targetWsExists = false;
      if (pathExists(targetWsPath)) {
        targetWsExists = true;
        try { targetWs = JSON.parse(fs.readFileSync(targetWsPath, 'utf8').replace(/^\uFEFF/, '')); } catch { fail('TARGET_WORKSPACE_REGISTRY_INVALID'); }
        if (!isPlainObject(targetWs)) fail('TARGET_WORKSPACE_REGISTRY_INVALID');
      }
      const merged = mergeWorkspaceRegistry(targetWs, backupWs, { workspaceMap: map, conflicts: plan.conflicts });
      plan.workspaceInfo = { changed: merged.changed, added: merged.added, workspaceIdMap: merged.workspaceIdMap };
      plan.merges.workspace = merged.changed || !targetWsExists;
      if (plan.merges.workspace) {
        const data = Buffer.from(`${JSON.stringify(merged.result, null, 2)}\n`, 'utf8');
        plan.ops.push({ kind: 'data', dest: assertSafeDest(targetWsPath), data, verifySha: sha(data), tag: 'workspace-registry', action: targetWsExists ? 'merge' : 'create' });
      }
    }
  }

  // ---- home data / sessions ------------------------------------------------
  const homePrefix = 'data/home/';
  for (const rel of dataFiles) {
    if (!rel.startsWith(homePrefix)) continue;
    if (rel === 'data/home/storages/workspace.json') continue;
    if (rel === 'data/home/.packer-restore' || rel.startsWith('data/home/.packer-restore/')) {
      plan.skipped.push({ path: rel, reason: 'RESTORE_RUNTIME_STATE_NOT_RESTORED' });
      continue;
    }
    const rest = rel.slice(homePrefix.length);
    let dest = path.join(targetHome, ...rest.split('/'));
    if (rest.startsWith('sessions/')) {
      const parts = rest.split('/');
      if (parts.length >= 4 && map.size) {
        const nameKey = parts[parts.length - 1];
        if (/\.jsonl(?:\.zstd)?$/i.test(nameKey)) {
          const abs = path.join(backup.backupDir, rel.split('/').join(path.sep));
          let buffer;
          try { buffer = fs.readFileSync(abs); } catch { fail('BACKUP_FILE_UNREADABLE', { path: rel }); }
          let decoded;
          try { decoded = A.decodeSession(buffer, nameKey); } catch { decoded = null; }
          if (decoded && typeof decoded.header.cwd === 'string' && map.has(canonical(decoded.header.cwd))) {
            const rewritten = rewriteSessionCwd(buffer, nameKey, mapPath);
            if (rewritten.changed) {
              const newCwd = mapPath(decoded.header.cwd);
              const newKey = A.projectKey(newCwd);
              const newRel = `data/home/sessions/${newKey}/${parts[2]}/${parts.slice(3).join('/')}`;
              dest = path.join(targetHome, ...newRel.slice('data/home/'.length).split('/'));
              const verifySha = sha(rewritten.buffer);
              const st = targetStat(dest);
              if (st) {
                if (st.isSymbolicLink()) fail('TARGET_REPARSE_REFUSED', { path: dest });
                if (!st.isFile()) fail('TARGET_TYPE_CONFLICT', { path: dest });
                if (targetHash(dest) === verifySha) plan.stats.identical++;
                else {
                  addConflict('file-conflict', { path: dest, backupPath: rel, kept: 'target', backupPreserved: true, sessionRewritten: true });
                  addConflictCopy(rel);
                }
              } else {
                dest = assertSafeDest(dest);
                plan.ops.push({ kind: 'data', dest, data: rewritten.buffer, verifySha, tag: 'session', action: 'create', rewrittenFrom: rel });
                plan.stats.plannedFiles++;
                plan.sessionRewrites.push({ from: rel, to: newRel, cwd: newCwd });
              }
              continue;
            }
          }
        }
      }
    }
    planRaw(rel, dest, rest.startsWith('sessions/') ? 'session' : 'home-file');
  }

  // ---- workspace configs / external roots / agents / packages / inbox -----
  const wsPrefix = 'data/workspaces/';
  const ensureRootTarget = (root, kindLabel) => {
    if (!root || typeof root.path !== 'string' || !path.isAbsolute(root.path)) {
      plan.warnings.push({ code: 'UNMAPPED_DATA_ROOT', id: root?.id ?? null, kind: kindLabel });
      return null;
    }
    const mapped = map.get(canonical(root.path));
    const targetRoot = mapped ?? root.path;
    noteExternal(targetRoot);
    if (pathExists(targetRoot)) {
      C.noLinks(targetRoot);
      if (!fs.statSync(targetRoot).isDirectory()) { plan.warnings.push({ code: 'TARGET_ROOT_NOT_FOLDER', id: root.id, path: targetRoot }); return null; }
      return targetRoot;
    }
    const parent = path.dirname(targetRoot);
    if (mapped || (pathExists(parent) && fs.statSync(parent).isDirectory())) {
      plan.ops.push({ kind: 'mkdir', dest: targetRoot, tag: `root-${kindLabel}` });
      return targetRoot;
    }
    plan.warnings.push({ code: 'TARGET_ROOT_MISSING', id: root.id, path: targetRoot });
    return null;
  };
  for (const rel of dataFiles) {
    if (!rel.startsWith(wsPrefix)) continue;
    const rest = rel.slice(wsPrefix.length);
    const parts = rest.split('/');
    const id = parts[0], section = parts[1];
    let sub = parts.slice(2).join('/');
    const root = rootById.get(id);
    if (!root) { plan.skipped.push({ path: rel, reason: 'UNKNOWN_DATA_ROOT' }); plan.stats.unrestoredRoots++; continue; }
    if (root.kind === 'workspace') {
      if (section !== 'config' || !sub) { plan.skipped.push({ path: rel, reason: 'WORKSPACE_UNEXPECTED_LAYOUT' }); continue; }
      const targetRoot = ensureRootTarget(root, 'workspace');
      if (!targetRoot) { plan.stats.unrestoredRoots++; continue; }
      planRaw(rel, path.join(targetRoot, ...sub.split('/')), 'workspace-config');
    } else if (root.kind === 'memory' || root.kind === 'skills') {
      if (section !== 'data' || !sub) { plan.skipped.push({ path: rel, reason: 'DATA_ROOT_UNEXPECTED_LAYOUT' }); continue; }
      const targetRoot = ensureRootTarget(root, root.kind);
      if (!targetRoot) { plan.stats.unrestoredRoots++; continue; }
      planRaw(rel, path.join(targetRoot, ...sub.split('/')), `${root.kind}-data`);
    } else {
      plan.skipped.push({ path: rel, reason: 'UNSUPPORTED_ROOT_KIND' });
    }
  }
  const agentsPrefix = 'data/agents/';
  for (const rel of dataFiles) {
    if (!rel.startsWith(agentsPrefix)) continue;
    const rest = rel.slice(agentsPrefix.length);
    const parts = rest.split('/');
    const id = parts[0];
    const root = rootById.get(id);
    if (!root) { plan.skipped.push({ path: rel, reason: 'UNKNOWN_AGENT_ROOT' }); plan.stats.unrestoredRoots++; continue; }
    if (parts[1] !== 'skills') { plan.skipped.push({ path: rel, reason: 'AGENT_ROOT_UNEXPECTED_LAYOUT' }); continue; }
    const targetRoot = ensureRootTarget(root, 'agents');
    if (!targetRoot) { plan.stats.unrestoredRoots++; continue; }
    planRaw(rel, path.join(targetRoot, ...parts.slice(1)), 'agent-skills');
  }
  const toolsByArchive = new Map();
  for (const tool of Array.isArray(backup.pluginsIndex?.nativeTools) ? backup.pluginsIndex.nativeTools : []) {
    if (!tool || typeof tool.archivePath !== 'string') continue;
    toolsByArchive.set(tool.archivePath.toLowerCase(), tool);
    if (typeof tool.configuredPath === 'string' && path.isAbsolute(tool.configuredPath)) {
      const mappedTool = mapPath(tool.configuredPath);
      if (path.isAbsolute(mappedTool)) allowedRoots.add(path.resolve(mappedTool));
    }
  }
  for (const rel of dataFiles) {
    if (!rel.startsWith('data/packages/')) continue;
    const tool = toolsByArchive.get(rel.toLowerCase());
    if (tool && typeof tool.configuredPath === 'string' && path.isAbsolute(tool.configuredPath)) {
      const targetPath = mapPath(tool.configuredPath);
      noteExternal(targetPath);
      const parent = path.dirname(targetPath);
      if (pathExists(parent) && fs.statSync(parent).isDirectory() || map.has(canonical(tool.configuredPath))) {
        if (!pathExists(parent)) plan.ops.push({ kind: 'mkdir', dest: parent, tag: 'native-tool-dir' });
        planRaw(rel, targetPath, 'native-tool');
      } else {
        plan.skipped.push({ path: rel, reason: 'NATIVE_TOOL_TARGET_ROOT_MISSING', configuredPath: tool.configuredPath });
        plan.stats.unrestoredNativeTools++;
      }
    } else {
      plan.skipped.push({ path: rel, reason: 'PACKAGE_ARCHIVE_ONLY' });
      if (tool?.name === 'mnemon') {
        plan.warnings.push({ code: 'MNEMON_RUNTIME_REINSTALL_REQUIRED', path: rel, detail: 'mnemon runtime was captured from the npm platform package without a target path; reinstall the mnemon plugin/runtime in the target environment (archive kept in backup)' });
      }
    }
  }
  for (const rel of dataFiles) {
    if (!rel.startsWith('data/inbox/')) continue;
    if (!includeInbox) { plan.stats.skippedInbox++; plan.skipped.push({ path: rel, reason: 'INBOX_INERT_BY_DEFAULT' }); continue; }
    const dest = path.join(targetHome, RESTORE_ROOT, 'inbox', rel.slice('data/inbox/'.length).split('/').join(path.sep));
    planRaw(rel, dest, 'inbox-inert', { destUnchecked: true });
  }
  // Unclassified data/* remaining
  const covered = /^data\/(profile|home|workspaces|agents|packages|inbox)\//;
  for (const rel of dataFiles) if (!covered.test(rel)) plan.skipped.push({ path: rel, reason: 'UNCLASSIFIED_DATA_PATH' });

  return plan;
}

// ---------------------------------------------------------------------------
// Apply / rollback
// ---------------------------------------------------------------------------

function atomicWriteBytes(dest, data, expectedSha) {
  const parent = path.dirname(dest);
  C.noLinks(parent);
  const tmp = `${dest}.packer-restore-${crypto.randomBytes(5).toString('hex')}.tmp`;
  let fd;
  try {
    fd = fs.openSync(tmp, 'wx', 0o600);
    let written = 0;
    while (written < data.length) written += fs.writeSync(fd, data, written, data.length - written);
    fs.closeSync(fd); fd = undefined;
    const actual = sha(data);
    if (expectedSha && actual !== expectedSha) fail('RESTORE_HASH_MISMATCH');
    renameWithRetry(tmp, dest);
  } finally {
    if (fd !== undefined) { try { fs.closeSync(fd); } catch {} }
    if (pathExists(tmp)) { try { fs.unlinkSync(tmp); } catch {} }
  }
  return sha(data);
}

function renameWithRetry(from, to) {
  const until = Date.now() + 5000;
  for (;;) {
    try { fs.renameSync(from, to); return; }
    catch (e) {
      if (!['EACCES', 'EPERM', 'EBUSY', 'EEXIST'].includes(e.code) || Date.now() >= until) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 60);
    }
  }
}

function atomicCopyFile(source, dest, expectedSha) {
  const parent = path.dirname(dest);
  C.noLinks(parent);
  const tmp = `${dest}.packer-restore-${crypto.randomBytes(5).toString('hex')}.tmp`;
  let inFd, outFd;
  const hash = crypto.createHash('sha256');
  try {
    inFd = fs.openSync(source, 'r');
    outFd = fs.openSync(tmp, 'wx', 0o600);
    const chunk = Buffer.allocUnsafe(COPY_CHUNK);
    let n;
    while ((n = fs.readSync(inFd, chunk, 0, chunk.length, null)) > 0) {
      hash.update(chunk.subarray(0, n));
      let written = 0;
      while (written < n) written += fs.writeSync(outFd, chunk, written, n - written);
    }
    fs.closeSync(outFd); outFd = undefined;
    fs.closeSync(inFd); inFd = undefined;
    const actual = hash.digest('hex');
    if (expectedSha && actual !== expectedSha) fail('RESTORE_HASH_MISMATCH');
    renameWithRetry(tmp, dest);
    return actual;
  } finally {
    if (outFd !== undefined) { try { fs.closeSync(outFd); } catch {} }
    if (inFd !== undefined) { try { fs.closeSync(inFd); } catch {} }
    if (pathExists(tmp)) { try { fs.unlinkSync(tmp); } catch {} }
  }
}

function createRun(targetHome) {
  const root = path.join(targetHome, RESTORE_ROOT);
  if (!pathExists(targetHome)) { C.noLinks(path.dirname(targetHome)); fs.mkdirSync(targetHome, { recursive: true }); }
  C.noLinks(targetHome);
  if (pathExists(root)) {
    C.noLinks(root);
    if (!fs.statSync(root).isDirectory()) fail('RESTORE_ROOT_INVALID');
  } else fs.mkdirSync(root, { mode: 0o700 });
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const runId = `${stamp}-${crypto.randomBytes(3).toString('hex')}`;
  const runDir = path.join(root, runId);
  fs.mkdirSync(runDir, { mode: 0o700 });
  const snapshotDir = path.join(runDir, 'snapshot');
  fs.mkdirSync(snapshotDir, { mode: 0o700 });
  try { C.privateAccess(runDir, true); C.privateAccess(snapshotDir, true); }
  catch { fail('RESTORE_ACL_FAILED'); }
  const meta = { schema: 1, runId, targetHome, status: 'in-progress', startedAt: new Date().toISOString() };
  const metaPath = path.join(runDir, 'restore-journal.json');
  fs.writeFileSync(metaPath, `${JSON.stringify(meta, null, 2)}\n`, { mode: 0o600 });
  return { root, runDir, snapshotDir, metaPath, opsPath: path.join(runDir, 'ops.ndjson'), conflictsDir: path.join(runDir, 'conflicts'), meta, snapshotCount: 0 };
}

function setJournalStatus(run, status, extra = {}) {
  run.meta = { ...run.meta, ...extra, status, updatedAt: new Date().toISOString() };
  const temp = `${run.metaPath}.${crypto.randomBytes(3).toString('hex')}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(run.meta, null, 2)}\n`, { mode: 0o600 });
  renameWithRetry(temp, run.metaPath);
}

function appendJournalOp(run, op) {
  fs.appendFileSync(run.opsPath, `${JSON.stringify(op)}\n`, { mode: 0o600 });
}

function ensureDirTracked(run, dir) {
  const resolved = path.resolve(dir);
  if (pathExists(resolved)) {
    C.noLinks(resolved);
    if (!fs.statSync(resolved).isDirectory()) fail('TARGET_TYPE_CONFLICT', { path: resolved });
    return;
  }
  const missing = [];
  let current = resolved;
  while (current && !pathExists(current)) {
    const parent = path.dirname(current);
    if (parent === current) break;
    missing.push(current);
    current = parent;
  }
  C.noLinks(current);
  if (!fs.statSync(current).isDirectory()) fail('TARGET_TYPE_CONFLICT', { path: current });
  for (const item of missing.reverse()) {
    appendJournalOp(run, { t: 'dir', path: item });
    fs.mkdirSync(item, { mode: 0o700 });
  }
}

function rollbackRun(runDir) {
  const metaPath = path.join(runDir, 'restore-journal.json');
  let meta = null;
  try { meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')); } catch { fail('RESTORE_JOURNAL_INVALID'); }
  if (meta.status === 'rolled-back') return { status: 'rolled-back', already: true };
  if (meta.status === 'completed') return { status: 'completed', skipped: true };
  const ops = [];
  const opsPath = path.join(runDir, 'ops.ndjson');
  if (pathExists(opsPath)) {
    for (const line of fs.readFileSync(opsPath, 'utf8').split(/\r?\n/)) {
      if (!line.trim()) continue;
      try { ops.push(JSON.parse(line)); } catch { /* truncated last line after a crash */ }
    }
  }
  const errors = [];
  let restored = 0, removed = 0, dirsRemoved = 0;
  for (const op of [...ops].reverse()) {
    try {
      if (op.t === 'write') {
        if (op.snapshot) {
          const snap = path.join(runDir, op.snapshot);
          if (!pathExists(snap)) { errors.push({ path: op.path, code: 'ROLLBACK_SNAPSHOT_MISSING' }); continue; }
          C.noLinks(path.dirname(op.path));
          atomicCopyFile(snap, op.path, op.originalSha);
          restored++;
        } else if (op.created) {
          if (pathExists(op.path)) {
            const st = fs.lstatSync(op.path);
            if (st.isFile()) { fs.unlinkSync(op.path); removed++; }
            else errors.push({ path: op.path, code: 'ROLLBACK_TARGET_NOT_FILE' });
          }
        }
        // Remove any orphaned restore temp file left by an abrupt process exit.
        try {
          const parent = path.dirname(op.path), base = path.basename(op.path);
          if (pathExists(parent)) {
            for (const name of fs.readdirSync(parent)) {
              if (name.startsWith(`${base}.packer-restore-`) && name.endsWith('.tmp')) {
                try { fs.unlinkSync(path.join(parent, name)); } catch {}
              }
            }
          }
        } catch {}
      } else if (op.t === 'dir') {
        try { fs.rmdirSync(op.path); dirsRemoved++; } catch (e) { if (!['ENOTEMPTY', 'ENOENT', 'EPERM', 'EACCES', 'EBUSY'].includes(e.code)) errors.push({ path: op.path, code: e.code || 'ROLLBACK_DIR_FAILED' }); }
      }
    } catch (e) { errors.push({ path: op.path, code: e.code || 'ROLLBACK_FAILED' }); }
  }
  const status = errors.length ? 'rollback-failed' : 'rolled-back';
  const report = { schema: 1, status, at: new Date().toISOString(), restored, removed, dirsRemoved, errors };
  try { fs.writeFileSync(path.join(runDir, 'rollback-report.json'), `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 }); } catch {}
  try {
    const next = { ...meta, status, updatedAt: report.at, rolledBackAt: report.at };
    const temp = `${metaPath}.${crypto.randomBytes(3).toString('hex')}.tmp`;
    fs.writeFileSync(temp, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
    renameWithRetry(temp, metaPath);
  } catch {}
  return report;
}

function recoverInterruptedRuns(targetHome, { dryRun = false } = {}) {
  const root = path.join(targetHome, RESTORE_ROOT);
  if (!pathExists(root)) return [];
  C.noLinks(root);
  if (!fs.statSync(root).isDirectory()) fail('RESTORE_ROOT_INVALID');
  const recovered = [];
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const runDir = path.join(root, entry.name);
    const metaPath = path.join(runDir, 'restore-journal.json');
    if (!pathExists(metaPath)) continue;
    let meta;
    try { meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')); } catch { recovered.push({ runDir, status: 'journal-invalid' }); continue; }
    if (meta.status !== 'in-progress' && meta.status !== 'rollback-failed') continue;
    if (dryRun) { recovered.push({ runDir, status: 'interrupted-needs-rollback', dryRun: true }); continue; }
    const rollback = rollbackRun(runDir);
    recovered.push({ runDir, status: rollback.status, rollback });
  }
  return recovered;
}

async function verifyRestoredWritten(plan, written) {
  // 1. Byte/hash verification for every written file.
  for (const item of written) {
    if (!pathExists(item.dest)) fail('RESTORE_VERIFY_MISSING', { path: item.dest });
    const actual = hashFile(item.dest);
    if (actual !== item.verifySha) fail('RESTORE_VERIFY_HASH_MISMATCH', { path: item.dest });
  }
  // 2. Strict structural checks for the files this engine merged/rewrote;
  // copied third-party data is byte-verified and only produces a warning when
  // the source itself is not strict JSON/YAML.
  const warnings = [];
  const strictTags = new Set(['profile-package', 'profile-patch', 'workspace-registry']);
  const isStrict = item => strictTags.has(item.tag);
  const jsonFiles = written.filter(w => /\.json$/i.test(w.dest) && !w.dest.includes(`${path.sep}node_modules${path.sep}`));
  for (const item of jsonFiles) {
    try { JSON.parse(fs.readFileSync(item.dest, 'utf8').replace(/^\uFEFF/, '')); }
    catch {
      if (isStrict(item)) fail('RESTORE_VERIFY_JSON_INVALID', { path: item.dest });
      warnings.push({ code: 'RESTORED_JSON_NOT_PARSEABLE', path: item.dest });
    }
  }
  const yamlFiles = written.filter(w => /\.(?:yml|yaml)$/i.test(w.dest) && !w.dest.includes(`${path.sep}node_modules${path.sep}`));
  if (yamlFiles.length) {
    const Y = await A.yaml();
    for (const item of yamlFiles) {
      try { Y.load(fs.readFileSync(item.dest, 'utf8').replace(/^\uFEFF/, ''), { json: true }); }
      catch {
        if (isStrict(item)) fail('RESTORE_VERIFY_YAML_INVALID', { path: item.dest });
        warnings.push({ code: 'RESTORED_YAML_NOT_PARSEABLE', path: item.dest });
      }
    }
  }
  // 3. Session headers for restored sessions.
  const sessionWrites = written.filter(w => /session\.[^/]*\.jsonl(?:\.zstd)?$/i.test(w.dest));
  for (const item of sessionWrites) {
    if (fs.statSync(item.dest).size > INDEXED_SESSION_LIMIT) continue;
    try {
      const bytes = fs.readFileSync(item.dest);
      const decoded = A.decodeSession(bytes, path.basename(item.dest));
      if (decoded.header.type !== 'session' || !Number.isSafeInteger(decoded.header.version)) throw Error();
    } catch {
      warnings.push({ code: 'RESTORED_SESSION_NOT_DECODABLE', path: item.dest });
    }
  }
  return { filesVerified: written.length, jsonChecked: jsonFiles.length, yamlChecked: yamlFiles.length, sessionsChecked: sessionWrites.length, warnings };
}

function summarizePlan(plan, extra = {}) {
  const st = plan.stats;
  return {
    ok: true,
    ...extra,
    backup: {
      path: plan.backup.backupDir,
      packerVersion: plan.backup.manifest.packer?.version ?? null,
      dshVersion: plan.backup.manifest.source?.dshVersion ?? null,
      files: plan.backup.manifest.counts?.files ?? null,
      format: plan.backup.manifest.format,
    },
    target: { home: plan.targetHome, profile: plan.profileName, dshVersion: plan.targetVersion },
    counts: {
      plannedWrites: plan.ops.filter(o => o.kind === 'write' || o.kind === 'copy' || o.kind === 'data').length,
      plannedMkdirs: plan.ops.filter(o => o.kind === 'mkdir').length,
      identicalSkipped: st.identical,
      conflicts: plan.conflicts.length,
      conflictCopies: plan.conflictCopies.length,
      incompatiblePlugins: plan.incompatiblePlugins.length,
      missingPlugins: plan.missingPlugins.length,
      disabledPatchEntries: plan.disabledPatchEntries.length,
      skippedInbox: st.skippedInbox,
      skippedCompatibility: st.skippedCompatibility,
      unrestoredRoots: st.unrestoredRoots,
      unrestoredNativeTools: st.unrestoredNativeTools,
      sessionRewrites: plan.sessionRewrites.length,
    },
    merges: plan.merges,
    externalTargets: plan.externalTargets,
    preservedSecretFields: plan.preservedSecretFields,
    incompatiblePlugins: plan.incompatiblePlugins,
    missingPlugins: plan.missingPlugins,
    conflicts: plan.conflicts,
    warnings: plan.warnings,
    skipped: plan.skipped.slice(0, 200),
    addedBundles: plan.packageInfo?.addedBundles ?? [],
    packageConflicts: plan.packageInfo?.packageConflicts ?? [],
  };
}

/**
 * Restore `backupDir` into `targetHome`. With `dryRun: true` nothing is
 * written; otherwise requires `confirmRestore: true` and `targetQuiescent:
 * true`. `targetVersion` is required for plugin compatibility decisions.
 */
export async function restoreBackup(options = {}) {
  const {
    backupDir, targetHome, profileName, targetVersion, workspaceMap = {},
    includeInbox = false, dryRun = false, confirmRestore = false, targetQuiescent = false,
    failAfterWrites = null, crashAfterWrites = null, signal, onProgress,
  } = options;
  if (typeof targetHome !== 'string' || !path.isAbsolute(targetHome)) fail('TARGET_HOME_REQUIRED');
  if (!dryRun) {
    if (confirmRestore !== true) fail('RESTORE_CONFIRMATION_REQUIRED');
    if (targetQuiescent !== true) fail('TARGET_QUIESCENCE_REQUIRED');
  }
  const backup = verifyBackupFolder(backupDir, { signal });
  if (!dryRun) {
    if (pathExists(targetHome)) {
      C.noLinks(targetHome);
      if (!fs.statSync(targetHome).isDirectory()) fail('TARGET_HOME_NOT_FOLDER');
    } else {
      // Refuse to create a home inside the backup folder or through a link.
      C.noLinks(path.dirname(targetHome));
      if (path.resolve(targetHome).toLowerCase().startsWith(path.resolve(backupDir).toLowerCase() + path.sep)) fail('TARGET_INSIDE_BACKUP');
    }
  }
  let recovered = recoverInterruptedRuns(targetHome, { dryRun: true });
  const plan = await buildPlan({ backup, targetHome, profileName, targetVersion, workspaceMap, includeInbox });
  let capacity = null;
  if (!dryRun) {
    capacity = checkTargetCapacity(targetHome, planPeakBytes(plan).required, options.availableBytes);
    recovered = recoverInterruptedRuns(targetHome, { dryRun: false });
    const incomplete = recovered.filter(r => !['rolled-back', 'completed'].includes(r.status));
    if (incomplete.length) fail('RESTORE_RECOVERY_INCOMPLETE', { recovered: incomplete });
  }
  if (dryRun) {
    return summarizePlan(plan, { dryRun: true, recoveredRuns: recovered });
  }
  // Ensure targetHome exists before creating the run journal.
  if (!pathExists(targetHome)) {
    C.noLinks(path.dirname(targetHome));
    fs.mkdirSync(targetHome, { recursive: true });
  }
  const run = createRun(targetHome);
  const written = [];
  const conflictResults = [];
  const audit = { copied: 0, created: 0, updated: 0, merged: 0, conflictCopies: 0, mkdirs: 0 };
  let failures = null;
  try {
    // Record disabled plugin entries / conflicts inside the run directory.
    if (plan.disabledPatchEntries.length) {
      const Y = await A.yaml();
      const file = path.join(run.runDir, 'disabled-plugins.yml');
      fs.writeFileSync(file, Y.dump(plan.disabledPatchEntries), { mode: 0o600 });
      plan.disabledPluginsFilePath = file;
      const listFile = path.join(run.runDir, 'disabled-plugins.json');
      fs.writeFileSync(listFile, `${JSON.stringify({ plugins: plan.incompatiblePlugins, missing: plan.missingPlugins, patchEntries: plan.disabledPatchEntries.length }, null, 2)}\n`, { mode: 0o600 });
    } else if (plan.incompatiblePlugins.length || plan.missingPlugins.length) {
      fs.writeFileSync(path.join(run.runDir, 'disabled-plugins.json'), `${JSON.stringify({ plugins: plan.incompatiblePlugins, missing: plan.missingPlugins, patchEntries: 0 }, null, 2)}\n`, { mode: 0o600 });
    }

    const snapshotExisting = (dest, index) => {
      const st = fs.lstatSync(dest);
      if (st.isSymbolicLink()) fail('TARGET_REPARSE_REFUSED', { path: dest });
      if (!st.isFile()) fail('TARGET_TYPE_CONFLICT', { path: dest });
      const rel = `snapshot/${String(index).padStart(6, '0')}.bin`;
      const snapAbs = path.join(run.runDir, rel.split('/').join(path.sep));
      const originalSha = atomicCopyFile(dest, snapAbs, null);
      return { rel, originalSha };
    };

    let writeCount = 0;
    let opIndex = 0;
    for (const op of plan.ops) {
      if (signal?.aborted) fail('RESTORE_ABORTED');
      if (op.kind === 'mkdir') {
        ensureDirTracked(run, op.dest);
        audit.mkdirs++;
        onProgress?.({ phase: 'apply', op: 'mkdir', path: op.dest });
        continue;
      }
      if (op.kind !== 'copy' && op.kind !== 'data') continue;
      const dest = op.dest;
      const parent = path.dirname(dest);
      ensureDirTracked(run, parent);
      const existed = pathExists(dest);
      let snapshot = null;
      if (existed) snapshot = snapshotExisting(dest, opIndex++);
      const journalOp = { t: 'write', path: dest, created: !existed, ...(snapshot ? { snapshot: snapshot.rel, originalSha: snapshot.originalSha } : {}) };
      appendJournalOp(run, journalOp);
      if (op.kind === 'copy') {
        const source = path.join(plan.backup.backupDir, op.backupRel.split('/').join(path.sep));
        atomicCopyFile(source, dest, op.expectedSha);
        audit[existed ? 'updated' : 'created']++;
        written.push({ dest, verifySha: op.expectedSha, tag: op.tag, backupRel: op.backupRel });
      } else {
        atomicWriteBytes(dest, op.data, op.verifySha);
        if (existed && op.action === 'merge') audit.merged++; else audit[existed ? 'updated' : 'created']++;
        written.push({ dest, verifySha: op.verifySha, tag: op.tag });
      }
      writeCount++;
      onProgress?.({ phase: 'apply', op: 'write', path: dest, count: writeCount });
      if (failAfterWrites !== null && writeCount >= failAfterWrites) fail('RESTORE_INJECTED_FAILURE');
      if (crashAfterWrites !== null && writeCount >= crashAfterWrites) {
        // Simulate an abrupt process loss: no finally/rollback runs.
        process.exit(86);
      }
    }
    // Conflict copies: preserve backup originals under the run directory.
    for (const item of plan.conflictCopies) {
      const source = path.join(plan.backup.backupDir, item.backupRel.split('/').join(path.sep));
      const dest = path.join(run.runDir, item.conflictRel.split('/').join(path.sep));
      try {
        ensureDirTracked(run, path.dirname(dest));
        atomicCopyFile(source, dest, checksumOfRel(plan.backup, item.backupRel));
        audit.conflictCopies++;
        conflictResults.push({ backupPath: item.backupRel, conflictCopy: item.conflictRel });
      } catch (e) { plan.warnings.push({ code: 'CONFLICT_COPY_FAILED', backupPath: item.backupRel }); }
    }
    const verification = await verifyRestoredWritten(plan, written);
    const summary = summarizePlan(plan, {
      dryRun: false,
      runId: run.meta.runId,
      runDir: run.runDir,
      warnings: plan.warnings,
      conflictCopies: conflictResults,
      audit,
      verification,
      snapshot: { path: path.join(run.runDir, 'snapshot'), files: opIndex },
      capacity,
      disabledPluginsFile: plan.disabledPluginsFilePath,
      recoveredRuns: recovered,
    });
    const report = { ...summary, status: 'completed', completedAt: new Date().toISOString() };
    fs.writeFileSync(path.join(run.runDir, 'restore-report.json'), `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 });
    setJournalStatus(run, 'completed', { completedAt: report.completedAt, written: written.length, report: 'restore-report.json' });
    return report;
  } catch (error) {
    let rollback = null;
    try { rollback = rollbackRun(run.runDir); } catch (e) { rollback = { status: 'rollback-failed', error: e.code || 'ROLLBACK_FAILED' }; }
    const code = typeof error?.code === 'string' && /^[A-Z0-9_]+$/.test(error.code) ? error.code : 'RESTORE_FAILED';
    const failReport = {
      ok: false, status: 'failed', code, dryRun: false, runId: run.meta.runId, runDir: run.runDir,
      rollback, failedAt: new Date().toISOString(), target: { home: targetHome, profile: plan.profileName },
    };
    try { fs.writeFileSync(path.join(run.runDir, 'restore-failed.json'), `${JSON.stringify(failReport, null, 2)}\n`, { mode: 0o600 }); } catch {}
    throw Object.assign(new Error(code), { code, rollback, runDir: run.runDir });
  }
}

function checksumOfRel(backup, rel) {
  return backup.byLower.get(rel.toLowerCase())?.hash ?? null;
}

export const __internals = { buildPlan, mergeKeepTarget, mergePatchLists, mergeWorkspaceRegistry, rewriteSessionCwd, buildPlanForTests: buildPlan };

export { recoverInterruptedRuns };
