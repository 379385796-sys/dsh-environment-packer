import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { buildDataMap, buildLimits, buildPluginGuide, buildPluginIndex, buildReadme, buildRelationships, buildRestoreGuide, buildSessionGuide, buildSessionIndex, buildSummary, buildVerification, buildWorkspaceIndex } from './backup-docs.js';
import { evaluatePluginCompatibility } from './compat.js';

const C = createRequire(import.meta.url)('../assets/backup-core.cjs');
const SCAN = createRequire(import.meta.url)('../assets/backup-scan.cjs');
const CR = createRequire(import.meta.url)('../assets/credentials.cjs');
const VERSION = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

const INDEXED_SESSION_LIMIT = 32 * 1024 * 1024;
const GENERATED = new Set(['README.md', 'manifest.json', 'checksums.sha256', 'index/relationships.json', 'index/verification.json']);
const DOC_FILES = ['docs/01-restore.md', 'docs/02-data-map.md', 'docs/03-sessions.md', 'docs/04-plugins.md', 'docs/05-limits.md'];

function fail(code) { throw Object.assign(new Error(code), { code }); }

/** Stable domain id used by the manifest and the task projection. */
function domainOfPath(relative) {
  const parts = relative.split('/');
  if (parts[0] === 'data' && parts[1] === 'home') return `home/${parts[2] ?? ''}`;
  if (parts[0] === 'data') return parts[1] ?? 'data';
  if (parts[0] === 'docs') return 'docs';
  if (parts[0] === 'index' || parts[0] === 'meta') return parts[0];
  return parts[0].replace(/\.md$/, '').toLowerCase() || 'root';
}

export class FolderExistsError extends Error {
  constructor(target) { super('TARGET_EXISTS'); this.name = 'FolderExistsError'; this.code = 'TARGET_EXISTS'; this.target = target; }
}

function stamp() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

export function defaultFolderName() { return `DSH-Backup-${stamp()}`; }

function hashFile(file, options = {}) {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(file, 'r');
  try {
    const chunk = Buffer.allocUnsafe(C.COPY_CHUNK);
    let n, total = 0;
    while ((n = fs.readSync(fd, chunk, 0, chunk.length, null)) > 0) {
      if (options.aborted?.()) fail('BACKUP_ABORTED');
      hash.update(chunk.subarray(0, n));
      total += n;
      options.onProgress?.(total);
    }
  } finally { fs.closeSync(fd); }
  return hash.digest('hex');
}

function listTree(root) {
  const out = [];
  const walk = rel => {
    const abs = rel ? path.join(root, rel) : root;
    for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
      const child = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(child);
      else if (entry.isFile()) out.push({ path: child, bytes: fs.statSync(path.join(root, child)).size });
      else fail('BACKUP_TREE_UNEXPECTED_ENTRY');
    }
  };
  walk('');
  return out.sort((a, b) => a.path.localeCompare(b.path, 'en'));
}

let cachedData;
function dataModule() {
  if (!cachedData) cachedData = createRequire(import.meta.url)('../assets/backup-data.cjs');
  return cachedData;
}

const normSessionId = value => String(value ?? '').replace(/^session-/, '');
// A session id or directory name is a single path segment. Header ids come from
// session files (untrusted data), so never let one escape the projection-cache
// directory through `..`, separators or a drive prefix.
const SAFE_SESSION_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
function safeSessionSegment(value) {
  const text = typeof value === 'string' ? value : '';
  return SAFE_SESSION_SEGMENT.test(text) && !text.includes('..') ? text : null;
}

function readProjcache(tempRoot, sessionId, directoryName) {
  const base = path.join(tempRoot, 'data', 'home', 'storages', 'session_projcache', 'sessions');
  const candidates = [...new Set([safeSessionSegment(sessionId), safeSessionSegment(directoryName)].filter(Boolean))];
  for (const id of candidates) {
    const file = path.join(base, `${id}.json`);
    if (path.dirname(file) !== base) continue;
    if (!fs.existsSync(file)) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
      // DSH 0.3 projection cache v7: { version, record: { rows: { title: { val }, sessionListMetadata: { val: { lastPromptAt } } } } }.
      // Older fixtures/tests use a flat { title, updatedAt } document.
      const rows = parsed?.record?.rows;
      const rowTitle = rows?.title?.val;
      const legacyTitle = parsed?.title;
      const title = typeof rowTitle === 'string' && rowTitle.trim() ? rowTitle.trim()
        : typeof legacyTitle === 'string' && legacyTitle.trim() ? legacyTitle.trim() : null;
      const lastPromptAt = rows?.sessionListMetadata?.val?.lastPromptAt;
      const updatedAt = typeof parsed?.updatedAt === 'string' ? parsed.updatedAt
        : (typeof lastPromptAt === 'number' && Number.isFinite(lastPromptAt) ? new Date(lastPromptAt).toISOString() : null);
      if (title || updatedAt) return { title, updatedAt };
    } catch { /* a broken projection cache must not fail the backup */ }
  }
  return { title: null, updatedAt: null };
}

function sessionBodyInfo(body) {
  const lines = body.toString('utf8').split('\n').filter(line => line.trim());
  return { eventCount: lines.length };
}

function sessionIndex(records, tempRoot, registry) {
  const entries = [], unindexed = [];
  const workspaceRows = registry?.workspaces ?? [];
  const archivedIds = registry?.archivedSessionIds ?? [];
  const pinnedIds = registry?.pinnedSessionIds ?? [];
  const caseInsensitivePaths = process.platform === 'win32';
  for (const record of records) {
    if (!/^data\/home\/sessions\/[^/]+\/[^/]+\/session\.v4\.jsonl(?:\.zstd)?$/.test(record.path)) continue;
    const parts = record.path.split('/');
    const row = { path: record.path, projectKey: parts[3], directoryName: parts[4], bytes: record.bytes };
    if (record.bytes > INDEXED_SESSION_LIMIT) {
      unindexed.push({ ...row, indexed: false, reason: 'too-large-to-index' });
      continue;
    }
    try {
      const bytes = C.readStable(path.join(tempRoot, record.path.split('/').join(path.sep)), INDEXED_SESSION_LIMIT);
      const { header, body } = dataModule().decodeSession(bytes, record.path);
      const bodyInfo = sessionBodyInfo(body);
      const cache = readProjcache(tempRoot, header.id, parts[4]);
      let title = null, titleSource = 'none';
      if (cache.title) { title = cache.title.slice(0, 120); titleSource = 'projcache'; }
      else if (typeof header.title === 'string' && header.title.trim()) { title = header.title.trim().slice(0, 120); titleSource = 'header'; }
      // Packer never derives a title from message content: the first user
      // message can hold private or sensitive text and would be copied into the
      // small, frequently-read index and README. Untitled sessions stay null;
      // the Agent can open the session file when it needs to identify one.
      const normalized = normSessionId(header.id);
      const workspace = workspaceRows.find(w => (w.sessionIds ?? []).some(id => normSessionId(id) === normalized));
      const expectedProjectKey = header.cwd ? dataModule().projectKey(header.cwd) : null;
      const exactKey = expectedProjectKey ? expectedProjectKey === parts[3] : null;
      const caseOnly = exactKey === false && caseInsensitivePaths && expectedProjectKey.toLowerCase() === parts[3].toLowerCase();
      entries.push({
        ...row, indexed: true,
        sessionId: header.id, version: header.version,
        cwd: header.cwd ?? null,
        expectedProjectKey,
        projectKeyMatchesCwd: exactKey === null ? null : (exactKey || caseOnly),
        projectKeyCaseOnlyDifference: caseOnly === true,
        title, titleSource,
        eventCount: bodyInfo.eventCount,
        workspaceId: workspace?.workspaceId ?? null,
        workspaceTitle: workspace?.title ?? null,
        archived: archivedIds.some(id => normSessionId(id) === normalized),
        pinned: pinnedIds.some(id => normSessionId(id) === normalized),
        updatedAt: cache.updatedAt ?? (typeof header.updatedAt === 'string' ? header.updatedAt : null),
      });
    } catch (error) {
      unindexed.push({ ...row, indexed: false, reason: String(error?.code || 'SESSION_INDEX_FAILED') });
    }
  }
  return {
    entries,
    unindexedEntries: unindexed,
    indexed: entries.length,
    unindexed: unindexed.length,
    sampleProjectKey: entries.find(e => e.projectKey)?.projectKey ?? null,
  };
}

function workspaceIndex(targetRoot, roots) {
  let registry = null;
  const file = path.join(targetRoot, 'data/home/storages/workspace.json');
  if (fs.existsSync(file)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
      const table = parsed?.tables?.workspaces ?? {};
      // DSH 0.3 workspace/v2 keys `tables.workspaces` by WorkspaceId (uuid),
      // with the canonical path inside `row.path`. Older documents/tests may
      // still be path-keyed; expose both facts without treating a UUID key as
      // a mismatched path.
      const canon = value => path.win32.normalize(value).replace(/[\\/]+$/, '').toLowerCase();
      const rootByPath = new Map((roots ?? []).filter(r => r.kind === 'workspace' && typeof r.path === 'string').map(r => [canon(r.path), r.exists === true]));
      const pathKey = key => /^[A-Za-z]:[\\/]/.test(key) || key.startsWith('/') || key.startsWith('\\\\');
      registry = {
        unit: parsed?.unit ?? null,
        schemaVersion: parsed?.schemaVersion ?? null,
        initialized: parsed?.global?.initialized ?? null,
        defaultWorkspaceId: parsed?.global?.defaultWorkspaceId ?? null,
        workspaceIds: parsed?.global?.workspaceIds ?? [],
        archivedSessionIds: Array.isArray(parsed?.global?.archivedSessionIds) ? parsed.global.archivedSessionIds : [],
        pinnedSessionIds: Array.isArray(parsed?.global?.pinnedSessionIds) ? parsed.global.pinnedSessionIds : [],
        archivedSessionCount: Array.isArray(parsed?.global?.archivedSessionIds) ? parsed.global.archivedSessionIds.length : 0,
        pinnedSessionCount: Array.isArray(parsed?.global?.pinnedSessionIds) ? parsed.global.pinnedSessionIds.length : 0,
        workspaces: Object.entries(table).map(([key, row]) => {
          const keyIsPath = pathKey(key);
          const rowPath = row?.path ?? null;
          return {
            key,
            workspaceId: key,
            keyKind: keyIsPath ? 'path' : 'workspace-id',
            path: rowPath,
            title: row?.title ?? null,
            sessionCount: Array.isArray(row?.sessionIds) ? row.sessionIds.length : 0,
            sessionIds: Array.isArray(row?.sessionIds) ? row.sessionIds : [],
            pathMatchesKey: keyIsPath && typeof rowPath === 'string' ? canon(rowPath) === canon(key) : null,
            pathDiffersFromKey: keyIsPath && typeof rowPath === 'string' ? canon(rowPath) !== canon(key) : null,
            pathExistsAtSource: typeof rowPath === 'string' ? (rootByPath.has(canon(rowPath)) ? rootByPath.get(canon(rowPath)) : null) : null,
            createdAt: row?.createdAt ?? null,
            updatedAt: row?.updatedAt ?? null,
          };
        }),
      };
    } catch { registry = { unreadable: true }; }
  }
  return { registry, roots };
}

// Profile-level patch entries only: the top-level list plus its `insert`
// lists. Entries nested inside a preset's `config.plugins` are scoped to that
// preset (for example `dsh-tool-deny` disabled inside the writing preset) and
// must not be reported as a profile-wide disabled/config state.
function profilePatchEntries(tree) {
  const out = [];
  const visit = list => {
    if (!Array.isArray(list)) return;
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      if (typeof item.id === 'string') out.push(item);
      if (Array.isArray(item.insert)) visit(item.insert);
    }
  };
  visit(tree);
  return out;
}

// npm package name (optionally scoped). Plugin package.json data is untrusted:
// names and bundle patch paths are used to build filesystem paths, so both must
// stay inside the plugin's own directory in the backup tree.
const PACKAGE_NAME = /^(?:@[a-z0-9][a-z0-9._-]{0,63}\/)?[a-z0-9][a-z0-9._-]{0,63}$/i;
const BUNDLE_PATCH_MAX_BYTES = 4 * 1024 * 1024;

function pluginPackageDir(tempRoot, pkgName) {
  if (typeof pkgName !== 'string' || !PACKAGE_NAME.test(pkgName)) return null;
  return path.join(tempRoot, 'data', 'profile', 'node_modules', ...pkgName.split('/'));
}

/** Read a plugin-declared bundle patch (YAML) only when it is a regular file
 * inside the plugin's own package directory. Traversal (`..`), absolute paths,
 * other extensions and symbolic links are refused; the caller treats a refused
 * patch as absent and falls back to profile patch name matching. */
function readBundlePatch(yaml, tempRoot, pkgName, rel) {
  const pkgDir = pluginPackageDir(tempRoot, pkgName);
  if (!pkgDir || typeof rel !== 'string' || !rel || rel.includes('\0')) return null;
  const normalized = rel.replace(/\\/g, '/');
  if (normalized.startsWith('/') || /^[A-Za-z]:/.test(normalized)) return null;
  const packageRoot = path.resolve(pkgDir);
  const file = path.resolve(packageRoot, normalized);
  const relative = path.relative(packageRoot, file);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return null;
  if (!/\.(?:ya?ml)$/i.test(file)) return null;
  try {
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > BUNDLE_PATCH_MAX_BYTES) return null;
    // A link anywhere along the resolved path must not widen the package root.
    const realRoot = fs.realpathSync.native(packageRoot);
    const realFile = fs.realpathSync.native(file);
    const realRelative = path.relative(realRoot, realFile);
    if (!realRelative || realRelative.startsWith('..') || path.isAbsolute(realRelative)) return null;
    return fs.readFileSync(file, 'utf8');
  } catch { return null; }
}

// Entry ids a plugin's own bundle patch declares for itself. Other rows in the
// same patch may override built-in ids (ui-workspace, compaction-basic, ...),
// so only rows whose name is the package (or a package subpath) and rows whose
// id equals the package name are attributed to the plugin.
function bundleEntryIds(yaml, tempRoot, pkgName, installed) {
  const ids = new Set();
  const raw = installed?.dsh?.bundle?.patch;
  const patches = Array.isArray(raw) ? raw : [raw];
  for (const rel of patches) {
    const text = readBundlePatch(yaml, tempRoot, pkgName, rel);
    if (text === null) continue;
    try {
      const tree = yaml.load(text);
      for (const entry of profilePatchEntries(tree)) {
        const entryName = typeof entry.name === 'string' ? entry.name : '';
        if (entryName === pkgName || entryName.startsWith(`${pkgName}/`) || entry.id === pkgName) ids.add(entry.id);
      }
    } catch { /* a malformed bundle patch cannot be parsed; profile patch name matching still applies */ }
  }
  return ids;
}

async function enrichPlugins({ tempRoot, packages, tools, gaps, dshVersion, profileDir, profilePackage }) {
  let patch = [];
  let yaml = null;
  try {
    yaml = await dataModule().yaml();
    const text = fs.readFileSync(path.join(tempRoot, 'data/profile/cordis.patch.yml'), 'utf8');
    patch = profilePatchEntries(yaml.load(text));
  } catch { patch = []; }
  const declaredNames = new Set(packages.map(p => p.name));
  // `dsh.profile.bundles` is the source profile's load list. A declared and
  // installed package that is not listed there was not loaded by the source
  // host, so it must not be presented as enabled or expected to load.
  const bundlesRaw = profilePackage?.dsh?.profile?.bundles;
  const bundlesKnown = Array.isArray(bundlesRaw);
  const bundles = bundlesKnown ? bundlesRaw.filter(entry => typeof entry === 'string') : [];
  const inBundles = name => (bundlesKnown ? bundles.some(entry => entry === name || entry.startsWith(`${name}/`)) : null);
  const enriched = packages.map(pkg => {
    let installed = {};
    const pkgDir = pluginPackageDir(tempRoot, pkg.name);
    if (pkgDir) {
      try { installed = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8').replace(/^\uFEFF/, '')); } catch { installed = {}; }
    }
    const enginesPresent = Boolean(installed?.engines && typeof installed.engines === 'object' && Object.hasOwn(installed.engines, 'dsh'));
    const enginesDshRaw = enginesPresent ? installed.engines.dsh : null;
    const enginesDsh = typeof enginesDshRaw === 'string' ? enginesDshRaw : null;
    const peerDependencies = installed?.peerDependencies && typeof installed.peerDependencies === 'object' ? installed.peerDependencies : {};
    const dshPeers = Object.fromEntries(Object.entries(peerDependencies).filter(([name]) => name.startsWith('@deepseek-ai/dsh')));
    const entryIds = yaml ? bundleEntryIds(yaml, tempRoot, pkg.name, installed) : new Set();
    const matchedEntries = patch.filter(e => entryIds.has(e.id) || e.name === pkg.name);
    const configEntries = matchedEntries.filter(e => e.config && typeof e.config === 'object' && !Array.isArray(e.config));
    const compatibility = evaluatePluginCompatibility({
      enginesDsh: enginesDshRaw, enginesDshPresent: enginesPresent, peerDependencies, targetDshVersion: dshVersion ?? null,
    });
    const runtimeGap = gaps.find(g => g.plugin === pkg.name) ?? null;
    const inSourceBundles = inBundles(pkg.name);
    const disabledInSourceConfig = matchedEntries.some(e => e.disabled === true);
    // Source activation only: whether the source profile actually listed this
    // package in its bundle load list and had not disabled its entry. It is not
    // a claim about declaration compatibility or runtime API support.
    const sourceActivation = inSourceBundles === null ? 'unknown'
      : inSourceBundles === false ? 'not-bundled'
      : disabledInSourceConfig ? 'disabled'
      : 'enabled';
    return {
      ...pkg,
      enginesDsh,
      enginesNode: typeof installed?.engines?.node === 'string' ? installed.engines.node : null,
      dshPeers,
      declaredDshCompatibility: installed?.dsh?.compatibility ?? null,
      bundleEntryIds: [...entryIds],
      configEntryIds: [...new Set(matchedEntries.map(e => e.id))],
      inSourceBundles,
      disabledInSourceConfig,
      sourceActivation,
      configPresent: configEntries.length > 0,
      configKeys: [...new Set(configEntries.flatMap(e => Object.keys(e.config)))],
      compatibility,
      runtimeGap: runtimeGap ? { code: runtimeGap.code, critical: runtimeGap.critical === true, detail: runtimeGap.detail ?? null } : null,
      localTgz: pkg.sourceKind === 'file' ? { archivePath: pkg.archivePath ?? null, sha256: pkg.sourceSHA256 ?? null } : null,
    };
  });
  const unresolvedPatchEntries = patch
    .filter(e => typeof e.name === 'string' && !e.name.startsWith('@deepseek-ai/') && !e.name.startsWith('cordis:')
      && !e.name.startsWith('./') && !declaredNames.has(e.name) && !packages.some(p => e.name.startsWith(`${p.name}/`)))
    .map(e => ({ id: e.id, name: e.name }));
  return { declared: enriched, unresolvedPatchEntries, bundlesKnown };
}

export function resolveFolderTarget({ directory, name }) {
  if (typeof directory !== 'string' || !directory.trim()) fail('TARGET_DIRECTORY_REQUIRED');
  const parent = path.resolve(directory.replace(/^"(.*)"$/, '$1').trim());
  const stat = fs.statSync(parent, { throwIfNoEntry: false });
  if (!stat) fail('TARGET_PARENT_MISSING');
  if (!stat.isDirectory()) fail('TARGET_PARENT_NOT_FOLDER');
  try { C.noLinks(parent); } catch { fail('TARGET_PARENT_REPARSE'); }
  const base = (typeof name === 'string' && name.trim() ? name.trim() : defaultFolderName()).replace(/[<>:"|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '');
  C.safeName(base);
  return { parent, base, target: path.join(parent, base) };
}

export function inspectFolderTarget(target) {
  if (typeof target !== 'string' || !path.isAbsolute(target)) fail('TARGET_REQUIRED');
  const parent = path.dirname(target);
  const parentStat = fs.statSync(parent, { throwIfNoEntry: false });
  if (!parentStat || !parentStat.isDirectory()) fail('TARGET_PARENT_MISSING');
  try { C.noLinks(parent); } catch { fail('TARGET_PARENT_REPARSE'); }
  const base = path.basename(target);
  C.safeName(base);
  const realParent = fs.realpathSync.native(parent);
  const finalTarget = path.join(realParent, base);
  return {
    target: finalTarget, parent: realParent, base,
    exists: C.exists(finalTarget),
    parentIdentity: C.identityExact(realParent),
  };
}

/**
 * Write a complete environment backup folder.
 *
 * Ordering matters: content first, then `manifest.json`, then
 * `checksums.sha256`, then a full re-read verification pass. The folder is only
 * renamed into its final name after every file on disk has been re-hashed, so a
 * published folder never claims a verification it did not pass.
 */
export async function createFolderBackup(options) {
  if (options.confirmPrivate !== true) fail('PRIVATE_CONFIRMATION_REQUIRED');
  if (options.sourceQuiescent !== true) fail('QUIESCENT_CONFIRMATION_REQUIRED');
  const { homeDir, profileDir, target } = options;
  const info = inspectFolderTarget(target);
  if (info.exists) throw new FolderExistsError(info.target);
  for (const root of [homeDir, profileDir]) {
    const relative = path.relative(root, info.parent);
    if (relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))) fail('TARGET_INSIDE_SOURCE');
  }
  if (info.target.length > 240) fail('TARGET_PATH_TOO_LONG');
  const volume = C.probeVolume(info.parent);
  if (volume) fail(volume);

  options.onPhase?.('scanning');
  const scan = await SCAN.inventory({ ...options, homeDir, profileDir });
  if (!scan.files.length) fail('NO_DATA_CAPTURED');
  options.onInventory?.([...new Set(scan.files.map(f => f.source))]);

  const temp = path.join(info.parent, `.${info.base}.packer-${crypto.randomBytes(8).toString('hex')}.tmp`);
  let tempIdentity = null, committed = false;
  const records = [];
  const layoutCredentialExcluded = (scan.excluded ?? [])
    .filter(entry => entry.reason === 'credential-excluded')
    .map(entry => ({ path: `data/home/${entry.name}`, reason: 'credential-file' }));
  const credentials = {
    excluded: [...layoutCredentialExcluded, ...scan.credentials.excluded],
    redacted: [], opaque: [],
  };
  try {
    fs.mkdirSync(temp, { flag: 'wx' });
    tempIdentity = C.identityExact(temp);
    C.privateAccess(temp, true);

    options.onPhase?.('writing');
    // Advisory byte-level progress so continuous I/O on a single huge file or
    // fewer than 128 large files keeps extending the stall watchdog. Throttled
    // to 200ms (plus forced flush per completed file); never alters hashing/copy.
    let ioDoneBytes = 0, ioReported = 0, lastIoEmitAt = 0;
    const reportIo = (inFlight, force = false) => {
      if (typeof options.onIoProgress !== 'function') return;
      const value = ioDoneBytes + inFlight, now = Date.now();
      if (value > ioReported && (force || now - lastIoEmitAt >= 200)) {
        lastIoEmitAt = now; ioReported = value; options.onIoProgress(value);
      }
    };
    const copyStreaming = (source, destination) => C.copyFileStable(source, destination, {
      aborted: () => options.signal?.aborted,
      onProgress: total => reportIo(total),
    });
    let bytes = 0;
    for (const file of scan.files) {
      if (options.signal?.aborted) fail('BACKUP_ABORTED');
      const destination = path.join(temp, file.path.split('/').join(path.sep));
      let record;
      if (file.redact) {
        const buffer = C.readStable(file.source, CR.MAX_REDACT_BYTES);
        const redacted = CR.redactConfig(file.path, buffer);
        if (redacted.status === 'opaque' && CR.looksLikeSecretAssignment(buffer.toString('utf8'), { lockfile: CR.isLockfilePath(file.path) })) {
          credentials.excluded.push({ path: file.path, bytes: file.bytes, reason: 'unparseable-config-with-secret' });
          continue;
        }
        if (redacted.status === 'redacted') {
          if (CR.isYamlConfigPath(file.path)) {
            // Redaction must never turn a configuration file (or a .bak copy of
            // one) into invalid YAML. Fail closed rather than write a broken or
            // leaky file.
            try { const Y = await dataModule().yaml(); Y.load(redacted.text, { json: true }); }
            catch { fail('CREDENTIAL_REDACTION_INVALID'); }
          }
          const data = Buffer.from(redacted.text, 'utf8');
          C.writeFileAtomic(destination, data);
          record = { path: file.path, bytes: data.length, sha256: C.sha(data), redacted: redacted.removed.length };
          credentials.redacted.push({ path: file.path, fields: redacted.removed.length });
        } else if (redacted.status === 'opaque') {
          const copied = copyStreaming(file.source, destination);
          record = { path: file.path, bytes: copied.bytes, sha256: copied.sha256 };
          credentials.opaque.push({ path: file.path, bytes: copied.bytes, reason: 'unparseable-config' });
        } else {
          const data = Buffer.from(redacted.text, 'utf8');
          C.writeFileAtomic(destination, data);
          record = { path: file.path, bytes: data.length, sha256: C.sha(data) };
        }
      } else if (CR.isConfigPath(file.path) && file.bytes > CR.MAX_REDACT_BYTES) {
        // Oversize config: never copy it silently. A streaming scan either
        // excludes it as a potential secret store or records it as opaque.
        if (CR.fileMayContainSecret(file.source)) {
          credentials.excluded.push({ path: file.path, bytes: file.bytes, reason: 'large-config-with-secret' });
          continue;
        }
        const copied = copyStreaming(file.source, destination);
        record = { path: file.path, bytes: copied.bytes, sha256: copied.sha256 };
        credentials.opaque.push({ path: file.path, bytes: copied.bytes, reason: 'large-config-not-redacted' });
      } else {
        const copied = copyStreaming(file.source, destination);
        record = { path: file.path, bytes: copied.bytes, sha256: copied.sha256 };
      }
      bytes += record.bytes;
      ioDoneBytes += record.bytes;
      reportIo(0, true);
      records.push(record);
      options.onFile?.(records.length, bytes);
    }
    for (const dir of scan.directories) fs.mkdirSync(path.join(temp, dir.split('/').join(path.sep)), { recursive: true });

    const workspaces = workspaceIndex(temp, scan.roots.map(r => ({ id: r.id, kind: r.kind, path: r.path, exists: r.exists, primary: r.primary === true })));
    const sessions = sessionIndex(records, temp, workspaces.registry);
    const profilePackage = (() => {
      try { return JSON.parse(fs.readFileSync(path.join(temp, 'data/profile/package.json'), 'utf8').replace(/^\uFEFF/, '')); } catch { return {}; }
    })();

    const gaps = (scan.missing ?? []).map(item => ({
      code: item.code,
      ...(item.root ? { root: item.root } : {}),
      ...(item.tree ? { tree: item.tree } : {}),
      ...(item.plugin ? { plugin: item.plugin } : {}),
      ...(item.path ? { path: item.path } : {}),
      ...(item.detail ? { detail: item.detail } : {}),
      critical: item.critical === true,
    }));
    if (sessions.unindexed) gaps.push({ code: 'SESSION_NOT_INDEXED', count: sessions.unindexed, critical: false });
    const pluginFacts = await enrichPlugins({
      tempRoot: temp, packages: scan.packages, tools: scan.tools, gaps,
      dshVersion: options.dshVersion ?? null, profileDir, profilePackage,
    });
    const enrichedPackages = pluginFacts.declared;

    const domains = new Map();
    for (const record of records) {
      const domain = domainOfPath(record.path);
      const entry = domains.get(domain) ?? { id: domain, files: 0, bytes: 0 };
      entry.files += 1; entry.bytes += record.bytes;
      domains.set(domain, entry);
    }

    const manifest = {
      format: SCAN.FORMAT,
      schemaVersion: 1,
      kind: 'dsh-environment-backup',
      name: info.base,
      createdAt: new Date().toISOString(),
      packer: { name: 'dsh-environment-packer', version: VERSION },
      source: {
        dshVersion: options.dshVersion ?? null,
        platform: process.platform,
        arch: process.arch,
        node: process.versions.node,
        nodeModules: process.versions.modules,
      },
      counts: {
        // Every file in the folder except manifest.json and checksums.sha256.
        // Computed after the generated documents exist, so the number matches
        // the tree a reader actually sees.
        files: records.length,
        bytes,
        directories: scan.directories.length,
        sessions: sessions.indexed + sessions.unindexed,
        plugins: scan.packages.length,
        workspaces: workspaces.registry?.workspaces?.length ?? 0,
        excludes: ['manifest.json', 'checksums.sha256'],
        note: 'files/bytes exclude manifest.json and checksums.sha256; checksumEntries = files + 1 (includes manifest.json); totalFiles = files + 2.',
      },
      domains: [...domains.values()].sort((a, b) => a.id.localeCompare(b.id, 'en')),
      gaps,
      gapsSummary: {
        total: gaps.length,
        critical: gaps.filter(g => g.critical === true).length,
        nonCritical: gaps.filter(g => g.critical !== true).length,
      },
      coverage: {
        complete: !gaps.some(gap => gap.critical),
        audit: {
          state: gaps.some(gap => gap.critical) ? 'critical-gaps' : 'complete',
          // Inventory-stage candidates before write-time exclusion/redaction/skip.
          capturedFiles: scan.files.length,
          capturedFilesNote: 'inventory-stage candidates; writtenFiles is the final content-file count (generated docs/index/meta included, manifest.json and checksums.sha256 excluded)',
          skippedEntries: scan.skipped.length,
          declaredPlugins: scan.packages.length,
          pluginRuntimeChecked: scan.packages.length,
        },
        roots: scan.roots.map(r => ({ id: r.id, kind: r.kind, path: r.path, exists: r.exists, primary: r.primary === true })),
        excluded: scan.excluded,
        skipped: scan.skipped.slice(0, 200),
        skippedCount: scan.skipped.length,
        materializedLinks: scan.links,
        pluginHomes: scan.pluginHomes,
        sourceTrees: scan.sourceTrees,
        historicalData: scan.historicalData,
        pendingReview: scan.pendingReview.map(t => ({ name: t.name, fileCount: t.fileCount, bytes: t.bytes, complete: t.complete, skippedCount: t.skippedCount })),
      },
      credentials: {
        policy: 'api-keys-not-backed-up',
        excludedFiles: credentials.excluded.length,
        redactedFiles: credentials.redacted.length,
        opaqueFiles: credentials.opaque.length,
        fieldPolicy: 'JSON/YAML string values under secret key names are cleared (path-style field names are matched segment by segment; only scoped npm package keys whose value is not credential-like are exempt). File names that are credential stores, including .bak copies of them, are skipped entirely; .bak copies of configuration files are redacted like their originals.',
      },
      verification: {
        method: 'sha256-per-file-over-written-bytes',
        verified: true,
        files: records.length,
        bytes,
        note: 'Verified by re-reading every file in the published tree and comparing SHA-256 with the recorded value.',
      },
      limits: {
        engineeringSourceIncluded: false,
        installerIncluded: false,
        windowsMetadataIncluded: false,
        oldZipCompatible: false,
        archiveCapacityLimit: null,
      },
      entryPoints: {
        readme: 'README.md',
        restore: 'docs/01-restore.md',
        dataMap: 'docs/02-data-map.md',
        sessions: 'docs/03-sessions.md',
        plugins: 'docs/04-plugins.md',
        limits: 'docs/05-limits.md',
        summary: 'index/summary.json',
        verification: 'index/verification.json',
        relationships: 'index/relationships.json',
        files: 'checksums.sha256',
      },
      agentInterface: {
        schema: 1,
        entry: 'README.md',
        indexes: ['index/summary.json', 'index/sessions.json', 'index/workspaces.json', 'index/plugins.json', 'index/relationships.json', 'index/verification.json'],
        note: 'Agent-oriented additive fields. Original data files, checksums and the dsh-environment-backup/1 folder contract are unchanged.',
      },
    };

    const contentCounts = { files: records.length, bytes: records.reduce((n, r) => n + r.bytes, 0) };
    // README needs the final folder counts before the generated files exist:
    // 6 texts (README + 5 docs) + 7 JSON (6 index + meta/source) + 1 coverage.
    const generatedFileCount = 6 + 7 + 1;
    manifest.counts.files = records.length + generatedFileCount;
    manifest.counts.checksumEntries = manifest.counts.files + 1;
    manifest.counts.totalFiles = manifest.counts.files + 2;
    const docCtx = {
      name: info.base,
      contentCounts,
      createdAt: manifest.createdAt,
      packerVersion: VERSION,
      dshVersion: options.dshVersion ?? null,
      platform: manifest.source.platform,
      arch: manifest.source.arch,
      node: manifest.source.node,
      manifest,
      sessions,
      workspaces,
      records,
      gaps,
      pendingReview: manifest.coverage.pendingReview,
      plugins: {
        profile: options.profileName ?? path.basename(profileDir),
        bundles: Array.isArray(profilePackage?.dsh?.profile?.bundles) ? profilePackage.dsh.profile.bundles : [],
        bundlesKnown: pluginFacts.bundlesKnown,
        declared: enrichedPackages,
        localPackages: enrichedPackages.filter(p => p.sourceKind === 'file'),
        tools: scan.tools,
        unresolvedPatchEntries: pluginFacts.unresolvedPatchEntries,
        configFiles: records.filter(r => /^data\/profile\/(package\.json|cordis\.patch\.yml|cordis\.yml|pnpm-lock\.yaml|pnpm-workspace\.yaml|compatibility\.json)$/.test(r.path)).map(r => r.path),
      },
      credentials,
    };
    docCtx.relationships = buildRelationships(docCtx);

    const texts = new Map([
      ['README.md', buildReadme(docCtx)],
      ['docs/01-restore.md', buildRestoreGuide(docCtx)],
      ['docs/02-data-map.md', buildDataMap(docCtx)],
      ['docs/03-sessions.md', buildSessionGuide(docCtx)],
      ['docs/04-plugins.md', buildPluginGuide(docCtx)],
      ['docs/05-limits.md', buildLimits(docCtx)],
    ]);
    const jsons = new Map([
      ['index/summary.json', buildSummary(docCtx)],
      ['index/sessions.json', buildSessionIndex(docCtx)],
      ['index/workspaces.json', buildWorkspaceIndex(docCtx)],
      ['index/plugins.json', buildPluginIndex(docCtx)],
      ['index/relationships.json', docCtx.relationships],
      ['index/verification.json', buildVerification(docCtx)],
      ['meta/source.json', {
        schema: 1,
        dshHome: options.homeDir, profile: options.profileName ?? path.basename(profileDir), profileDir,
        workspaceRoot: options.workspaceRoot ?? null,
        dshVersion: options.dshVersion ?? null,
        platform: manifest.source.platform, arch: manifest.source.arch, node: manifest.source.node,
        backupFolder: info.base,
      }],
    ]);

    for (const [relative, text] of texts) {
      const data = Buffer.from(text.endsWith('\n') ? text : `${text}\n`, 'utf8');
      C.writeFileAtomic(path.join(temp, relative.split('/').join(path.sep)), data);
      records.push({ path: relative, bytes: data.length, sha256: C.sha(data), generated: true });
    }
    for (const [relative, value] of jsons) {
      const data = Buffer.from(`${JSON.stringify(value, null, 2)}\n`, 'utf8');
      C.writeFileAtomic(path.join(temp, relative.split('/').join(path.sep)), data);
      records.push({ path: relative, bytes: data.length, sha256: C.sha(data), generated: true });
    }
    // Final audit counts come from the write loop (layout-level and write-time
    // exclusions/redactions/opaque entries included), not from the inventory
    // arrays which are empty for redacted/opaque. meta/coverage.json is written
    // after these values are final and counts itself in writtenFiles, so its
    // audit block equals manifest.coverage.audit exactly.
    const finalAudit = manifest.coverage.audit;
    finalAudit.excludedCredentialFiles = credentials.excluded.length;
    finalAudit.redactedConfigFiles = credentials.redacted.length;
    finalAudit.opaqueConfigFiles = credentials.opaque.length;
    finalAudit.writtenFiles = records.length + 1; // + meta/coverage.json itself
    const coverageData = Buffer.from(`${JSON.stringify({
      schema: 1, complete: manifest.coverage.complete, audit: finalAudit,
      roots: manifest.coverage.roots, excluded: scan.excluded, missing: gaps,
      skipped: scan.skipped, pendingReview: manifest.coverage.pendingReview,
      credentials: { excluded: credentials.excluded, redacted: credentials.redacted, opaque: credentials.opaque },
    }, null, 2)}\n`, 'utf8');
    C.writeFileAtomic(path.join(temp, 'meta', 'coverage.json'), coverageData);
    records.push({ path: 'meta/coverage.json', bytes: coverageData.length, sha256: C.sha(coverageData), generated: true });
    // Totals and domain sizes are measured on the finished content set, not on
    // the raw data alone, so README/manifest numbers describe the real folder.
    const domainTotals = new Map();
    for (const record of records) {
      const domain = domainOfPath(record.path);
      const entry = domainTotals.get(domain) ?? { id: domain, files: 0, bytes: 0 };
      entry.files += 1; entry.bytes += record.bytes;
      domainTotals.set(domain, entry);
    }
    if (manifest.counts.files !== records.length) fail('COVERAGE_AUDIT_COUNT_MISMATCH');
    manifest.counts.files = records.length;
    manifest.counts.bytes = records.reduce((n, r) => n + r.bytes, 0);
    manifest.counts.checksumEntries = manifest.counts.files + 1;
    manifest.counts.totalFiles = manifest.counts.files + 2;
    manifest.verification.files = records.length;
    manifest.verification.bytes = manifest.counts.bytes;
    manifest.verification.note = `Verified by re-reading every file in the published tree and comparing SHA-256 with the recorded value. checksums.sha256 has ${manifest.counts.checksumEntries} lines (all files except checksums.sha256 itself).`;
    manifest.domains = [...domainTotals.values()].sort((a, b) => a.id.localeCompare(b.id, 'en'));
    if (manifest.coverage.audit.writtenFiles !== records.length) fail('COVERAGE_AUDIT_COUNT_MISMATCH');

    const manifestData = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    C.writeFileAtomic(path.join(temp, 'manifest.json'), manifestData);
    records.push({ path: 'manifest.json', bytes: manifestData.length, sha256: C.sha(manifestData), generated: true });

    records.sort((a, b) => a.path.localeCompare(b.path, 'en'));
    const checksums = `${records.map(r => `${r.sha256}  ${r.path}`).join('\n')}\n`;
    C.writeFileAtomic(path.join(temp, 'checksums.sha256'), Buffer.from(checksums, 'utf8'));

    // Verification: every file on disk re-read and compared, then the manifest
    // and checksum list cross-checked against the real tree.
    options.onPhase?.('verifying');
    const onDisk = listTree(temp);
    const expected = new Map(records.map(r => [r.path, r.bytes]));
    expected.set('checksums.sha256', Buffer.byteLength(checksums));
    for (const item of onDisk) {
      if (!expected.has(item.path)) fail('VERIFY_UNEXPECTED_FILE');
      if (item.bytes !== expected.get(item.path)) fail('VERIFY_SIZE_MISMATCH');
    }
    if (onDisk.length !== expected.size) fail('VERIFY_MISSING_FILE');
    let verifiedCount = 0;
    options.onVerify?.(0, records.length);
    for (const record of records) {
      if (options.signal?.aborted) fail('BACKUP_ABORTED');
      if (hashFile(path.join(temp, record.path.split('/').join(path.sep)), {
        aborted: () => options.signal?.aborted === true,
        onProgress: n => reportIo(n),
      }) !== record.sha256) fail('HASH_MISMATCH');
      ioDoneBytes += record.bytes;
      reportIo(0, true);
      verifiedCount += 1;
      if (verifiedCount % 128 === 0 || verifiedCount === records.length) options.onVerify?.(verifiedCount, records.length);
    }
    const published = fs.readFileSync(path.join(temp, 'checksums.sha256'), 'utf8').trimEnd().split('\n');
    if (published.length !== records.length) fail('VERIFY_CHECKSUM_COUNT');
    const byPath = new Map(records.map(r => [r.path, r.sha256]));
    for (const line of published) {
      const [hash, relative] = line.split('  ', 2);
      if (!/^[a-f0-9]{64}$/.test(hash) || !relative) fail('VERIFY_CHECKSUM_FORMAT');
      if (byPath.get(relative) !== hash) fail('VERIFY_CHECKSUM_MISMATCH');
    }

    options.beforeCommit?.();
    if (C.identityExact(info.parent) !== info.parentIdentity) fail('TARGET_IDENTITY_CHANGED');
    if (C.exists(info.target)) throw new FolderExistsError(info.target);
    let renameError = null;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        fs.renameSync(temp, info.target);
        renameError = null;
        break;
      } catch (error) {
        renameError = error;
        if (C.exists(info.target)) throw new FolderExistsError(info.target);
        // Windows can briefly refuse a directory rename while a scanner or
        // indexer holds a handle on a just-written file; retry a few times.
        // Only a real target collision is reported as TARGET_EXISTS.
        if (['EPERM', 'EACCES', 'EBUSY', 'EEXIST', 'ENOTEMPTY'].includes(error?.code) && attempt < 4) {
          await new Promise(resolve => setTimeout(resolve, 250 * (attempt + 1)));
          continue;
        }
        break;
      }
    }
    if (renameError) {
      if (C.exists(info.target)) throw new FolderExistsError(info.target);
      throw Object.assign(new Error(`TARGET_COMMIT_FAILED:${renameError?.code ?? 'UNKNOWN'}`), { code: 'TARGET_COMMIT_FAILED' });
    }
    committed = true;
    const receipt = {
      path: info.target, files: records.length, bytes, verified: true,
      complete: manifest.coverage.complete === true,
      sessions: sessions.indexed + sessions.unindexed,
      credentials: { excluded: credentials.excluded.length, redacted: credentials.redacted.length },
    };
    options.onCommitted?.(receipt);
    return { ...receipt, manifest, cleanup: { tempRemoved: true } };
  } catch (error) {
    if (!options.preserveFailureArtifacts && tempIdentity) C.removeOwnedTree(temp, tempIdentity);
    if (error instanceof FolderExistsError) throw error;
    const code = typeof error?.code === 'string' && /^[A-Z0-9_]+$/.test(error.code) ? error.code : 'BACKUP_FAILED';
    throw Object.assign(new Error(code), { code, committed });
  }
}

export const __internals = { listTree, hashFile, defaultFolderName, DOC_FILES, GENERATED };
