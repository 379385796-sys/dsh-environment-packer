import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { buildDataMap, buildLimits, buildPluginGuide, buildPluginIndex, buildReadme, buildRestoreGuide, buildSessionGuide, buildSessionIndex, buildSummary, buildWorkspaceIndex } from './backup-docs.js';

const C = createRequire(import.meta.url)('../assets/backup-core.cjs');
const SCAN = createRequire(import.meta.url)('../assets/backup-scan.cjs');
const CR = createRequire(import.meta.url)('../assets/credentials.cjs');
const VERSION = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

const INDEXED_SESSION_LIMIT = 32 * 1024 * 1024;
const GENERATED = new Set(['README.md', 'manifest.json', 'checksums.sha256']);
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

function hashFile(file) {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(file, 'r');
  try {
    const chunk = Buffer.allocUnsafe(C.COPY_CHUNK);
    let n;
    while ((n = fs.readSync(fd, chunk, 0, chunk.length, null)) > 0) hash.update(chunk.subarray(0, n));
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

function sessionIndex(records, tempRoot) {
  const entries = [], unindexed = [];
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
      const { header } = dataModule().decodeSession(bytes, record.path);
      entries.push({
        ...row, indexed: true,
        sessionId: header.id, version: header.version,
        cwd: header.cwd ?? null,
        expectedProjectKey: header.cwd ? dataModule().projectKey(header.cwd) : null,
        projectKeyMatchesCwd: header.cwd ? dataModule().projectKey(header.cwd) === parts[3] : null,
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
      // still be path-keyed; expose both facts instead of assuming the key is
      // a path.
      const canon = value => path.win32.normalize(value).replace(/[\\/]+$/, '').toLowerCase();
      registry = {
        unit: parsed?.unit ?? null,
        schemaVersion: parsed?.schemaVersion ?? null,
        initialized: parsed?.global?.initialized ?? null,
        defaultWorkspaceId: parsed?.global?.defaultWorkspaceId ?? null,
        workspaceIds: parsed?.global?.workspaceIds ?? [],
        archivedSessionCount: Array.isArray(parsed?.global?.archivedSessionIds) ? parsed.global.archivedSessionIds.length : 0,
        pinnedSessionCount: Array.isArray(parsed?.global?.pinnedSessionIds) ? parsed.global.pinnedSessionIds.length : 0,
        workspaces: Object.entries(table).map(([key, row]) => ({
          key,
          workspaceId: key,
          path: row?.path ?? null,
          title: row?.title ?? null,
          sessionCount: Array.isArray(row?.sessionIds) ? row.sessionIds.length : 0,
          sessionIds: Array.isArray(row?.sessionIds) ? row.sessionIds : [],
          pathMatchesKey: typeof row?.path === 'string' ? canon(row.path) === canon(key) : null,
          pathDiffersFromKey: typeof row?.path === 'string' ? canon(row.path) !== canon(key) : true,
          createdAt: row?.createdAt ?? null,
          updatedAt: row?.updatedAt ?? null,
        })),
      };
    } catch { registry = { unreadable: true }; }
  }
  return { registry, roots };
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
    let bytes = 0;
    for (const file of scan.files) {
      if (options.signal?.aborted) fail('BACKUP_ABORTED');
      const destination = path.join(temp, file.path.split('/').join(path.sep));
      let record;
      if (file.redact) {
        const buffer = C.readStable(file.source, CR.MAX_REDACT_BYTES);
        const redacted = CR.redactConfig(file.path, buffer);
        if (redacted.status === 'opaque' && CR.looksLikeSecretAssignment(buffer.toString('utf8'))) {
          credentials.excluded.push({ path: file.path, bytes: file.bytes, reason: 'unparseable-config-with-secret' });
          continue;
        }
        if (redacted.status === 'redacted') {
          if (/\.(yml|yaml)$/i.test(file.path)) {
            // Redaction must never turn a configuration file into invalid
            // YAML. Fail closed rather than write a broken or leaky file.
            try { const Y = await dataModule().yaml(); Y.load(redacted.text, { json: true }); }
            catch { fail('CREDENTIAL_REDACTION_INVALID'); }
          }
          const data = Buffer.from(redacted.text, 'utf8');
          C.writeFileAtomic(destination, data);
          record = { path: file.path, bytes: data.length, sha256: C.sha(data), redacted: redacted.removed.length };
          credentials.redacted.push({ path: file.path, fields: redacted.removed.length });
        } else if (redacted.status === 'opaque') {
          const copied = C.copyFileStable(file.source, destination, { aborted: () => options.signal?.aborted });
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
        const copied = C.copyFileStable(file.source, destination, { aborted: () => options.signal?.aborted });
        record = { path: file.path, bytes: copied.bytes, sha256: copied.sha256 };
        credentials.opaque.push({ path: file.path, bytes: copied.bytes, reason: 'large-config-not-redacted' });
      } else {
        const copied = C.copyFileStable(file.source, destination, { aborted: () => options.signal?.aborted });
        record = { path: file.path, bytes: copied.bytes, sha256: copied.sha256 };
      }
      bytes += record.bytes;
      records.push(record);
      options.onFile?.(records.length, bytes);
    }
    for (const dir of scan.directories) fs.mkdirSync(path.join(temp, dir.split('/').join(path.sep)), { recursive: true });

    const sessions = sessionIndex(records, temp);
    const workspaces = workspaceIndex(temp, scan.roots.map(r => ({ id: r.id, kind: r.kind, path: r.path, exists: r.exists, primary: r.primary === true })));
    const profilePackage = (() => {
      try { return JSON.parse(fs.readFileSync(path.join(temp, 'data/profile/package.json'), 'utf8').replace(/^\uFEFF/, '')); } catch { return {}; }
    })();

    const domains = new Map();
    for (const record of records) {
      const domain = domainOfPath(record.path);
      const entry = domains.get(domain) ?? { id: domain, files: 0, bytes: 0 };
      entry.files += 1; entry.bytes += record.bytes;
      domains.set(domain, entry);
    }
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
      },
      domains: [...domains.values()].sort((a, b) => a.id.localeCompare(b.id, 'en')),
      gaps,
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
        fieldPolicy: 'JSON/YAML string values under exact secret key names are cleared; file names that are credential stores are skipped entirely.',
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
        files: 'checksums.sha256',
      },
    };

    const contentCounts = { files: records.length, bytes: records.reduce((n, r) => n + r.bytes, 0) };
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
      plugins: {
        profile: options.profileName ?? path.basename(profileDir),
        bundles: Array.isArray(profilePackage?.dsh?.profile?.bundles) ? profilePackage.dsh.profile.bundles : [],
        declared: scan.packages,
        localPackages: scan.packages.filter(p => p.sourceKind === 'file'),
        tools: scan.tools,
        configFiles: records.filter(r => /^data\/profile\/(package\.json|cordis\.patch\.yml|pnpm-lock\.yaml)$/.test(r.path) || r.path.startsWith('data/profile/local-packages/')).map(r => r.path),
      },
      credentials,
    };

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
    manifest.counts.files = records.length;
    manifest.counts.bytes = records.reduce((n, r) => n + r.bytes, 0);
    manifest.verification.files = records.length;
    manifest.verification.bytes = manifest.counts.bytes;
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
    for (const record of records) {
      if (options.signal?.aborted) fail('BACKUP_ABORTED');
      if (hashFile(path.join(temp, record.path.split('/').join(path.sep))) !== record.sha256) fail('HASH_MISMATCH');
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
    try { fs.renameSync(temp, info.target); } catch (error) {
      if (['EEXIST', 'EPERM', 'EACCES', 'ENOTEMPTY'].includes(error?.code)) throw new FolderExistsError(info.target);
      throw error;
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
