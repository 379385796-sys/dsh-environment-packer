'use strict';
// Environment discovery and inventory for the folder-based backup (v0.7.6).
//
// Derived from the validated v0.7.5 discovery: the questions it answers (which
// Profile, which Home entries are user data, which workspaces and memory roots
// exist, which session cwd values exist) are hard-won and unchanged. What is
// gone is everything restore-specific: ZIP writing, archive validation, the
// peer/engine compatibility gate and the old-archive reader.
//
// Rules that shape this module:
//   - Files are recorded, never rewritten; the writer copies them byte for byte.
//   - Credentials are excluded here, before anything reaches disk.
//   - Unclassifiable Home entries are preserved as inert data and flagged for a
//     human, never silently dropped and never auto-activated.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { pathToFileURL } = require('node:url');
const C = require('./backup-core.cjs');
const A = require('./backup-data.cjs');
const CR = require('./credentials.cjs');

const FORMAT = 'dsh-environment-backup/1';
// npm package name (optionally scoped); dependency keys come from an untrusted
// profile package.json and are used to build node_modules paths.
const PACKAGE_NAME = /^(?:@[a-z0-9][a-z0-9._-]{0,63}\/)?[a-z0-9][a-z0-9._-]{0,63}$/i;

// Home entries that are user data and are captured in full.
// `.credentials.yaml/.yml` and `.env` are deliberately absent: v0.7.6 does not
// store API keys, and excluding them at the source is the only reliable way to
// keep them out of the folder, the index, the logs and the release assets.
const USER_HOME = new Set([
  'storages', 'sessions', 'attachments', 'memory', 'skills', 'AGENTS.md',
  'settings.yaml', 'settings.yaml.imported', 'cordis.patch.yml',
  'dsh-claude-style', 'rewind-snapshots', 'skills-manager', 'llm-deepseek',
  'archive-manager', 'aik_auto_memory_use', 'dsh-market', 'dsh-builtin-browser-host',
  'models', 'emoji-packs', 'whale-audio', 'whale-bubble-imgs', 'whale-roles',
  '.dshw-size.json', '.dshw-turn.json', '.dshw-usage.json',
]);

// Runtime state, caches and packer's own task area: reproducible, not user data.
const OMIT_HOME = new Set([
  'profiles', 'cache', 'logs', 'telemetry', 'dsh-runtimes', '.packer-cold',
  'subagent-gc-backup', '.anonymous-user-id', 'dsh-skills-manager.log',
  'PACKER-CLIENT-PREFERENCES.json', 'PACKER-RESTORE-RESULT.json', 'PACKER-TOOL-PROVENANCE.json',
]);

const LOCAL_SOURCE_HOME = 'plugins-local';
const LOCAL_SOURCE_EXCLUDED = new Set(['node_modules']);
const CACHE_BACKUP = /^(\.dshw-(?:usage|size|turn)\.json)\..+\.bak$/i;

// Home data owned by a known plugin. Classified only when its documented marker
// exists, so an unrelated directory with the same name stays pending review.
const KNOWN_PLUGIN_HOME = new Map([
  ['.dsh-paper-reader', { owner: '@ggboy123/dsh-paper-reader', evidence: 'directory-name' }],
  ['dsham-move-backup', { owner: '@michengai/dsh-archive-manager', evidence: 'directory-name' }],
  ['music', { owner: null, evidence: 'music-settings-v2' }],
  ['dsh-chat-import', { owner: 'dsh-chat-import', evidence: 'scan-cache-v1' }],
]);

const PENDING_REVIEW_ENTRIES = 20000;
const PENDING_REVIEW_SKIPPED = 100;

function jsonObject(bytes) {
  try { const value = JSON.parse(bytes.toString('utf8')); return value && typeof value === 'object' && !Array.isArray(value) ? value : null; } catch { return null; }
}

function classifyPluginHome(name, read) {
  const record = KNOWN_PLUGIN_HOME.get(name);
  if (!record) return null;
  if (record.evidence === 'music-settings-v2') {
    const settings = jsonObject(read('settings.json')), stats = jsonObject(read('stats.json'));
    if (!settings || !Array.isArray(settings.roots)) return null;
    if (!stats || stats.version !== 2 || !stats.tracks || typeof stats.tracks !== 'object' || Array.isArray(stats.tracks)) return null;
  } else if (record.evidence === 'scan-cache-v1') {
    const cache = jsonObject(read('scan-cache.json'));
    if (!cache) return null;
    const bookmarks = cache.bookmarks;
    if (!Number.isInteger(cache.version) || cache.version < 1) return null;
    if (!bookmarks || typeof bookmarks !== 'object' || Array.isArray(bookmarks)) return null;
    const shaped = Object.values(bookmarks).some(group => group && typeof group === 'object' && !Array.isArray(group)
      && Object.values(group).some(item => item && typeof item === 'object' && Array.isArray(item.entries)));
    if (!shaped) return null;
  }
  return record;
}

function pluginHomeAt(name, dir) {
  let stat;
  try { stat = fs.lstatSync(dir); } catch { return null; }
  if (!stat.isDirectory()) return null;
  return classifyPluginHome(name, rel => { try { return C.readStable(path.join(dir, rel), 4 * 1024 * 1024); } catch { return null; } });
}

function sourceJson(p) {
  try { return JSON.parse(C.readStable(p).toString('utf8').replace(/^\uFEFF/, '')); } catch (e) { C.fail(e.code || 'SOURCE_JSON_INVALID'); }
}

function domainOf(relative) {
  const parts = relative.split('/');
  if (parts[0] === 'data' && parts[1] === 'home') return `home/${parts[2] ?? ''}`;
  if (parts[0] === 'data' && parts[1] === 'profile') return 'profile';
  if (parts[0] === 'data' && parts[1] === 'workspaces') return 'workspaces';
  if (parts[0] === 'data' && parts[1] === 'packages') return 'packages';
  if (parts[0] === 'data' && parts[1] === 'agents') return 'agents';
  if (parts[0] === 'data' && parts[1] === 'inbox') return 'inbox';
  return parts[0] === 'data' ? `data/${parts[1] ?? ''}` : parts[0];
}

/**
 * Discover data roots: Home, Profile, declared/observed workspaces, memory and
 * skills roots, and the external agent home.
 */
async function discover({ homeDir, profileDir, workspaceRoot, agentsDir, clientPreferences } = {}) {
  for (const p of [homeDir, profileDir]) C.noLinks(p);
  const roots = [{ id: 'home', kind: 'home', path: homeDir }, { id: 'profile', kind: 'profile', path: profileDir }];
  const missing = [], excluded = [], mnemonCliPaths = [];

  function root(kind, p, primary = false) {
    if (typeof p !== 'string' || !path.isAbsolute(p)) C.fail('SOURCE_ROOT_INVALID');
    C.noLinks(p);
    const existing = roots.find(r => A.canonical(r.path) === A.canonical(p));
    if (existing) {
      if (existing.kind !== kind) C.fail('DATA_ROOT_OVERLAPS_WORKSPACE');
      if (primary) existing.primary = true;
      return existing;
    }
    const r = { id: kind + '-' + A.id(p), kind, path: p, primary, exists: fs.existsSync(p) };
    roots.push(r);
    return r;
  }

  if (workspaceRoot) root('workspace', path.resolve(workspaceRoot), true);

  const workspaceStore = path.join(homeDir, 'storages/workspace.json');
  if (fs.existsSync(workspaceStore)) {
    const j = sourceJson(workspaceStore);
    for (const r of Object.values(j.tables?.workspaces || {})) if (typeof r.path === 'string') root('workspace', r.path, !roots.some(x => x.kind === 'workspace' && x.primary));
  }

  let mnemonEntries = [];
  const patch = path.join(profileDir, 'cordis.patch.yml');
  if (fs.existsSync(patch)) {
    const Y = await A.yaml();
    let tree;
    try { tree = Y.load(C.readStable(patch).toString('utf8')); } catch { C.fail('PROFILE_PATCH_INVALID'); }
    for (const p of A.configPaths(tree)) root(p.kind, p.value, p.kind === 'workspace' && !roots.some(r => r.kind === 'workspace' && r.primary));
    for (const e of A.entries(tree)) if (e.id === 'prompt-inject') for (const p of Object.keys(e.config.workspaceOverrides || {})) root('workspace', p);
    for (const e of A.entries(tree)) if (/mnemon/.test(e.id) && e.config.cliPath) mnemonCliPaths.push(e.config.cliPath);
    mnemonEntries = A.entries(tree).filter(e => e.id === 'mnemon');
  }

  // Session cwd values are a real source of workspaces, including ones that are
  // no longer registered but still hold history the user may want back.
  function sessions(p) {
    if (!fs.existsSync(p)) return;
    for (const d of fs.readdirSync(p, { withFileTypes: true })) {
      const q = path.join(p, d.name);
      if (d.isSymbolicLink()) C.fail('SOURCE_LINK_REFUSED');
      if (d.isDirectory()) sessions(q);
      else if (/\.jsonl(?:\.zstd)?$/.test(q)) {
        for (const cwd of A.sessionPaths(C.readStable(q), q)) root('workspace', cwd);
      }
    }
  }
  sessions(path.join(homeDir, 'sessions'));

  if (!mnemonEntries.length && sourceJson(path.join(profileDir, 'package.json')).dependencies?.['dsh-mnemon']) {
    mnemonEntries = [{ id: 'mnemon', config: { storageScope: 'global' } }];
  }
  for (const e of mnemonEntries) {
    const c = e.config;
    if (c.dataDir) continue;
    if (c.storageScope === 'workspace') {
      for (const w of roots.filter(r => r.kind === 'workspace')) {
        const r = root('memory', path.join(w.path, '.mnemon'));
        r.workspaceRelative = true; r.defaultRoot = true;
        r.owners = [...new Set([...(r.owners || []), e.id])];
      }
    } else if (c.storageScope === undefined || ['global', 'workspaces'].includes(c.storageScope)) {
      const r = root('memory', path.resolve(process.env.MNEMON_DATA_DIR || path.join(os.homedir(), '.mnemon')));
      r.defaultRoot = true;
      r.owners = [...new Set([...(r.owners || []), e.id])];
    }
  }

  const agents = agentsDir || process.env.DSH_AGENTS_HOME || path.join(os.homedir(), '.agents');
  if (fs.existsSync(path.join(agents, 'skills'))) root('agents', agents);

  for (const r of roots.filter(r => ['memory', 'skills'].includes(r.kind))) {
    if (!r.exists && !r.defaultRoot) missing.push({ code: 'EXTERNAL_DATA_MISSING', root: r.id, critical: true });
  }

  const pluginHome = new Map();
  for (const name of KNOWN_PLUGIN_HOME.keys()) {
    if (USER_HOME.has(name)) continue;
    const record = pluginHomeAt(name, path.join(homeDir, name));
    if (record) pluginHome.set(name, record);
  }

  for (const name of fs.readdirSync(homeDir).sort()) {
    if (USER_HOME.has(name)) continue;
    const captured = roots.some(r => ['memory', 'skills'].includes(r.kind) && A.canonical(r.path) === A.canonical(path.join(homeDir, name)));
    const plugin = pluginHome.get(name);
    const historical = CACHE_BACKUP.test(name);
    const reason = captured ? 'captured-as-data-root'
      : plugin ? 'captured-plugin-data'
      : name === LOCAL_SOURCE_HOME ? 'captured-local-plugin-source'
      : OMIT_HOME.has(name) || name.startsWith('.deployment-rollback') ? 'runtime-cache-history-or-task'
      : historical ? 'captured-historical-data'
      : 'unclassified-home-entry';
    const entry = {
      name, reason,
      needsReview: !captured && !plugin && name !== LOCAL_SOURCE_HOME && !OMIT_HOME.has(name)
        && !name.startsWith('.deployment-rollback') && !historical && !CR.isCredentialFile(name),
    };
    if (plugin) { entry.pluginOwner = plugin.owner; entry.pluginEvidence = plugin.evidence; }
    if (CR.isCredentialFile(name)) { entry.reason = 'credential-excluded'; entry.needsReview = false; entry.credential = true; }
    excluded.push(entry);
  }

  const capture = classifyClientPreferences(clientPreferences);
  if (capture.state === 'absent' && fs.existsSync(path.join(profileDir, 'node_modules/dsh-chat-comfort/package.json'))) {
    missing.push({ code: 'CLIENT_PREFERENCE_NOT_CAPTURED', critical: false });
  }
  return { roots, missing, excluded, preferences: capture.preferences, capture, mnemonCliPaths, pluginHome: [...pluginHome.keys()] };
}

function classifyClientPreferences(clientPreferences) {
  if (clientPreferences === undefined) return { protocol: 1, state: 'absent', preferences: {} };
  if (!clientPreferences || typeof clientPreferences !== 'object' || Array.isArray(clientPreferences)) C.fail('CLIENT_PREFERENCE_INVALID');
  const keys = Object.keys(clientPreferences);
  if (keys.length !== 1 || keys[0] !== 'dsh-chat-comfort.settings.v1') C.fail('CLIENT_PREFERENCE_INVALID');
  return { protocol: 1, state: 'present-valid', preferences: { 'dsh-chat-comfort.settings.v1': A.knownPreference(clientPreferences['dsh-chat-comfort.settings.v1']) } };
}

/** One inventory pass. Records files; decides only whether a file needs redaction. */
async function inventory(options) {
  const layout = await discover(options);
  const files = [], directories = [], skipped = [], links = [], credentials = { excluded: [], redacted: [], opaque: [] };
  const seen = new Set();
  let reportedVisited = 0;

  const add = (source, relative, extra = {}) => {
    C.safeName(relative);
    const key = relative.toLowerCase();
    if (seen.has(key)) C.fail('SOURCE_PATH_COLLISION');
    seen.add(key);
    const stat = fs.lstatSync(source);
    if (!stat.isFile() || stat.isSymbolicLink()) C.fail('SOURCE_TYPE_OR_SIZE');
    if (CR.isCredentialFile(relative)) {
      credentials.excluded.push({ path: relative, bytes: stat.size, reason: 'credential-file' });
      return;
    }
    const redact = CR.isRewritableConfig(relative, stat.size);
    files.push({ path: relative, source, bytes: stat.size, mtime: stat.mtimeMs, redact, domain: domainOf(relative), ...extra });
    // Advisory progress only: never alters discovery, scope or validation rules.
    // Count visited entries so credential-heavy trees also show scan progress.
    if (typeof options.onScanProgress === 'function' && seen.size - reportedVisited >= 500) {
      reportedVisited = seen.size;
      if (options.signal?.aborted) C.fail('BACKUP_ABORTED');
      options.onScanProgress({ files: files.length, directories: directories.length, visited: seen.size });
    }
  };

  const addTree = (source, relative) => {
    const stat = fs.lstatSync(source);
    if (stat.isSymbolicLink()) C.fail('SOURCE_LINK_REFUSED');
    C.noLinks(source);
    if (stat.isDirectory()) {
      directories.push(relative);
      for (const name of fs.readdirSync(source).sort()) addTree(path.join(source, name), `${relative}/${name}`);
    } else if (stat.isFile()) add(source, relative);
    else skipped.push({ path: relative, kind: 'special' });
  };

  const addSourceTree = (source, relative) => {
    C.noLinks(source);
    const stat = fs.lstatSync(source);
    C.safeName(relative);
    if (stat.isDirectory()) {
      directories.push(relative);
      for (const name of fs.readdirSync(source).sort()) {
        if (LOCAL_SOURCE_EXCLUDED.has(name.toLowerCase())) continue;
        addSourceTree(path.join(source, name), `${relative}/${name}`);
      }
    } else if (stat.isFile()) add(source, relative);
    else skipped.push({ path: relative, kind: 'special' });
  };

  const addInertTree = (source, relative) => {
    const stat = fs.lstatSync(source);
    if (stat.isSymbolicLink()) { skipped.push({ path: relative, kind: 'link' }); return; }
    C.noLinks(source);
    C.safeName(relative);
    if (stat.isDirectory()) {
      directories.push(relative);
      for (const name of fs.readdirSync(source).sort()) addInertTree(path.join(source, name), `${relative}/${name}`);
    } else if (stat.isFile()) {
      try { add(source, relative); } catch (e) {
        if (e.code === 'SOURCE_PATH_COLLISION' || e.code === 'UNSAFE_ARCHIVE_PATH') throw e;
        skipped.push({ path: relative, kind: 'size' });
      }
    } else skipped.push({ path: relative, kind: 'special' });
  };

  // A package-root link inside node_modules is an installation edge; a link
  // anywhere else must never widen the capture scope.
  function walkProfile(abs, rel, ancestors = new Set(), packageTree = false) {
    C.safeName(rel);
    let stat = fs.lstatSync(abs), actual = abs;
    if (stat.isSymbolicLink()) {
      if (!packageTree || !/(?:^|\/)node_modules\/(?:@[^/]+\/)?[^/.][^/]*$/.test(rel)) C.fail('SOURCE_LINK_REFUSED');
      actual = fs.realpathSync.native(abs);
      C.noLinks(actual);
      stat = fs.lstatSync(actual);
      if (!stat.isDirectory() || !C.exists(path.join(actual, 'package.json'))) C.fail('SOURCE_LINK_REFUSED');
      // A materialized package link is worth recording: on the target machine it
      // explains why node_modules contains real files instead of a junction.
      links.push({ path: rel, action: 'materialized-package-link' });
    }
    if (stat.isDirectory()) {
      const identityValue = C.identityExact(actual);
      if (ancestors.has(identityValue)) C.fail('PACKAGE_LINK_CYCLE');
      const next = new Set(ancestors); next.add(identityValue);
      directories.push(rel);
      for (const name of fs.readdirSync(actual).sort()) {
        if (rel === 'data/profile/node_modules' && name === '.pnpm') continue;
        walkProfile(path.join(actual, name), `${rel}/${name}`, next, packageTree || rel === 'data/profile/node_modules');
      }
    } else if (stat.isFile()) add(actual, rel);
    else C.fail('SOURCE_TYPE_OR_SIZE');
  }

  walkProfile(options.profileDir, 'data/profile');
  for (const name of [...USER_HOME].sort()) {
    const source = path.join(options.homeDir, name);
    if (!C.exists(source)) continue;
    addTree(source, `data/home/${name}`);
  }

  // Known plugin data: captured in full as user data.
  const pluginHomes = [];
  for (const entry of layout.excluded.filter(e => e.reason === 'captured-plugin-data')) {
    const source = path.join(options.homeDir, entry.name);
    const before = files.length;
    try {
      addTree(source, `data/home/${entry.name}`);
      entry.captured = true;
      pluginHomes.push({
        name: entry.name, owner: entry.pluginOwner ?? null, evidence: entry.pluginEvidence,
        archivePrefix: `data/home/${entry.name}`, fileCount: files.length - before,
        bytes: files.slice(before).reduce((n, f) => n + f.bytes, 0), complete: true,
      });
    } catch (e) {
      if (!['REPARSE_REFUSED', 'SOURCE_TYPE_OR_SIZE', 'UNSAFE_ARCHIVE_PATH', 'ENOENT', 'EACCES', 'EPERM', 'EIO', 'ENOTDIR'].includes(e.code)) throw e;
      entry.captured = false;
      layout.missing.push({ code: 'PLUGIN_HOME_DATA_INCOMPLETE', tree: entry.name, critical: true });
    }
  }

  // Local plugin sources are inert data: preserved, never activated.
  const sourceTrees = [];
  const localSource = path.join(options.homeDir, LOCAL_SOURCE_HOME);
  if (fs.existsSync(localSource)) {
    const before = files.length;
    try {
      addSourceTree(localSource, `data/home/${LOCAL_SOURCE_HOME}`);
      sourceTrees.push({
        name: LOCAL_SOURCE_HOME, archivePrefix: `data/home/${LOCAL_SOURCE_HOME}`, restorePath: LOCAL_SOURCE_HOME,
        fileCount: files.length - before, bytes: files.slice(before).reduce((n, f) => n + f.bytes, 0),
        excluded: [...LOCAL_SOURCE_EXCLUDED].sort(), complete: true,
      });
    } catch (e) {
      if (!['REPARSE_REFUSED', 'SOURCE_TYPE_OR_SIZE', 'UNSAFE_ARCHIVE_PATH', 'ENOENT', 'EACCES', 'EPERM', 'EIO', 'ENOTDIR'].includes(e.code)) throw e;
      const entry = layout.excluded.find(i => i.name === LOCAL_SOURCE_HOME);
      if (entry) entry.needsReview = true;
      layout.missing.push({ code: 'LOCAL_SOURCE_TREE_INCOMPLETE', tree: LOCAL_SOURCE_HOME, critical: true });
    }
  }

  // Historical snapshots live outside the live values; keep them for forensics.
  const historicalData = [];
  for (const entry of layout.excluded.filter(e => e.reason === 'captured-historical-data')) {
    try {
      const source = path.join(options.homeDir, entry.name);
      C.noLinks(source);
      add(source, `data/inbox/history/${entry.name}`, { historical: true });
      historicalData.push({ name: entry.name, archivePath: `data/inbox/history/${entry.name}`, activation: 'archive-only' });
    } catch (e) {
      entry.needsReview = true;
      layout.missing.push({ code: 'HISTORICAL_DATA_INCOMPLETE', critical: false });
    }
  }

  // Unclassified Home entries: preserved as inert data, flagged for review.
  const pendingReview = [];
  for (const entry of layout.excluded.filter(e => e.reason === 'unclassified-home-entry')) {
    const source = path.join(options.homeDir, entry.name);
    const before = files.length, skippedBefore = skipped.length;
    try {
      addInertTree(source, `data/inbox/${entry.name}`);
      entry.captured = true;
      const treeSkipped = skipped.slice(skippedBefore);
      pendingReview.push({
        name: entry.name, archivePrefix: `data/inbox/${entry.name}`,
        fileCount: files.length - before, bytes: files.slice(before).reduce((n, f) => n + f.bytes, 0),
        complete: treeSkipped.length === 0, skippedCount: treeSkipped.length, skipped: treeSkipped.slice(0, PENDING_REVIEW_SKIPPED),
      });
      if (treeSkipped.length) layout.missing.push({ code: 'HOME_DATA_TREE_PARTIAL', tree: entry.name, critical: false });
    } catch (e) {
      if (!['REPARSE_REFUSED', 'SOURCE_TYPE_OR_SIZE', 'UNSAFE_ARCHIVE_PATH', 'ENOENT', 'EACCES', 'EPERM', 'EIO', 'ENOTDIR'].includes(e.code)) throw e;
      entry.captured = false;
      layout.missing.push({ code: 'HOME_DATA_TREE_INCOMPLETE', tree: entry.name, critical: false });
    }
  }

  // External data roots (memory/skills outside Home, agent home) and per
  // workspace instruction/skill files.
  for (const r of layout.roots) {
    if (!r.exists && ['memory', 'skills', 'agents', 'workspace'].includes(r.kind)) continue;
    if (['memory', 'skills'].includes(r.kind)) {
      if (A.inside(options.homeDir, r.path) && USER_HOME.has(path.relative(options.homeDir, r.path).split(path.sep)[0])) continue;
      addTree(r.path, `data/workspaces/${r.id}/data`);
    } else if (r.kind === 'workspace') {
      // No generic recursion into a project workspace: only DSH-owned
      // instruction/skill data. `.dsh` is DSH's workspace data directory (it
      // holds skills and plugin workspace data such as dsh-memory); project
      // sources are never backed up. Other `.dsh*` siblings in the workspace
      // root are plugin/legacy data outside that contract: disclose them as a
      // non-critical gap instead of silently dropping or blindly capturing them.
      for (const n of ['AGENTS.md', '.dsh', '.agents/skills']) {
        if (fs.existsSync(path.join(r.path, n))) addTree(path.join(r.path, n), `data/workspaces/${r.id}/config/${n}`);
      }
      try {
        const siblings = fs.readdirSync(r.path).filter(name => name.startsWith('.dsh') && name !== '.dsh').sort();
        if (siblings.length) {
          layout.missing.push({
            code: 'WORKSPACE_PLUGIN_DATA_NOT_CAPTURED', path: r.path, critical: false,
            detail: `workspace root contains DSH-related entries outside the captured scope: ${siblings.join(', ')} (only AGENTS.md, .dsh/ and .agents/skills/ are captured)`,
          });
        }
      } catch { /* an unreadable workspace root is already reported elsewhere */ }
    } else if (r.kind === 'agents') {
      addTree(path.join(r.path, 'skills'), `data/agents/${r.id}/skills`);
    }
  }

  // Declared plugins: installed manifest, local tgz source, native tools.
  const pkg = sourceJson(path.join(options.profileDir, 'package.json'));
  const packages = [], tools = [], packageManifests = [];
  for (const [name, spec] of Object.entries({ ...pkg.dependencies, ...pkg.optionalDependencies }).sort()) {
    if (!PACKAGE_NAME.test(name)) C.fail('DECLARED_DEPENDENCY_NAME_INVALID');
    const installed = path.join(options.profileDir, 'node_modules', name, 'package.json');
    if (!fs.existsSync(installed)) C.fail('DECLARED_DEPENDENCY_MISSING');
    const m = sourceJson(installed);
    packageManifests.push({ name, manifest: m });
    const record = {
      name, version: m.version, spec,
      sourceKind: typeof spec === 'string' && spec.startsWith('file:') ? 'file' : typeof spec === 'string' && !/^[\^~<>=*\d]/.test(spec) ? 'external' : 'registry',
      manifestSHA256: C.sha(C.readStable(installed)), installedPayload: true,
    };
    if (record.sourceKind === 'file') {
      const p = path.resolve(options.profileDir, spec.slice(5));
      if (fs.existsSync(p) && p.endsWith('.tgz')) {
        const { inspectTgz } = await import(pathToFileURL(path.join(__dirname, '../lib/local-package.js')).href);
        const audit = inspectTgz(C.readStable(p));
        if (!audit.packageJson || audit.packageJson.name !== name || audit.packageJson.version !== m.version) C.fail('PACKAGE_SOURCE_IDENTITY_MISMATCH');
        const dest = `data/packages/${A.id(name)}/${path.basename(p)}`;
        add(p, dest);
        record.archivePath = dest;
        record.sourceSHA256 = C.sha(C.readStable(p));
        record.sourceAuditIssues = audit.issues;
        record.installScriptsExecuted = false;
      } else {
        layout.missing.push({ code: 'ORIGINAL_PACKAGE_MISSING', plugin: name, critical: false });
      }
    }
    packages.push(record);
  }

  if (pkg.dependencies?.['dsh-mnemon'] || pkg.optionalDependencies?.['dsh-mnemon'] || layout.mnemonCliPaths.length) {
    let npmInfo = null;
    try {
      const npmRoot = path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData/Roaming'), 'npm/node_modules/@mnemon-dev/mnemon');
      const manifest = path.join(npmRoot, 'package.json');
      if (fs.existsSync(manifest)) {
        const m = sourceJson(manifest), alias = '@mnemon-dev/mnemon-' + process.platform + '-' + process.arch;
        const np = path.join(npmRoot, 'node_modules', alias, 'package.json');
        if (m.name === '@mnemon-dev/mnemon' && fs.existsSync(np)) {
          const native = sourceJson(np), expected = m.version + '-' + process.platform + '-' + process.arch;
          const file = path.join(path.dirname(np), 'bin/mnemon.exe');
          if (native.name === '@mnemon-dev/mnemon' && native.version === expected
            && m.optionalDependencies?.[alias] === 'npm:@mnemon-dev/mnemon@' + expected && fs.existsSync(file)) {
            npmInfo = { version: m.version, file };
          }
        }
      }
    } catch { npmInfo = null; }

    // The profile's configured cliPath is the runtime actually used by the
    // source environment (for example an external data root's
    // packages/native-mnemon/mnemon.exe). Prefer it over guessing the npm
    // global location, which in a real DSH install was absent and caused the
    // runtime to be silently omitted from an otherwise successful backup.
    let configured = null, configuredMissing = false;
    for (const candidate of layout.mnemonCliPaths) {
      if (typeof candidate !== 'string' || !path.isAbsolute(candidate)) continue;
      try {
        const st = fs.lstatSync(candidate);
        if (st.isFile() && !st.isSymbolicLink() && /^mnemon(?:\.exe)?$/i.test(path.basename(candidate))) { configured = candidate; break; }
        configuredMissing = true;
      } catch { configuredMissing = true; }
    }
    const chosen = configured || npmInfo?.file || null;
    if (chosen) {
      const sha256 = C.sha(C.readStable(chosen));
      const archivePath = 'data/packages/native-mnemon/mnemon.exe';
      add(chosen, archivePath);
      tools.push({
        name: 'mnemon', version: npmInfo?.version ?? null, platform: process.platform, arch: process.arch,
        archivePath, sha256, source: configured ? 'configured-cli-path' : 'official-npm-platform-package',
        ...(configured ? { configuredPath: configured } : {}),
      });
      if (configured && npmInfo && C.sha(C.readStable(npmInfo.file)) !== sha256) {
        layout.missing.push({ code: 'MNEMON_RUNTIME_SOURCE_UNPROVEN', critical: false, plugin: 'dsh-mnemon',
          detail: 'configured cliPath differs from the npm-installed runtime; the configured file actually used by the profile was captured' });
      }
    } else {
      if (configuredMissing) {
        layout.missing.push({ code: 'MNEMON_RUNTIME_SOURCE_MISSING', critical: false, plugin: 'dsh-mnemon',
          detail: 'configured mnemon cliPath does not exist; reinstall the mnemon runtime in the target environment' });
      }
      layout.missing.push({ code: 'MNEMON_RUNTIME_NOT_CAPTURED', critical: false, plugin: 'dsh-mnemon',
        detail: 'native runtime not found; memory data is backed up but the target must reinstall the mnemon plugin/runtime' });
    }
  }

  // Every declared plugin must have all of its runtime entry files in the
  // backup. Byte-level verification cannot catch a file omitted by a filename
  // filter: v0.7.6 shipped a "verified" backup whose own assets/credentials.cjs
  // was missing, so the plugin could not load after restore.
  const captured = new Set(files.map(f => f.path.toLowerCase()));
  for (const { name, manifest: m } of packageManifests) {
    const prefix = `data/profile/node_modules/${name.toLowerCase()}/`;
    const exact = new Set(['package.json']);
    const patterns = [];
    const addTarget = (value, key = '') => {
      if (typeof value !== 'string' || !value.startsWith('./')) return;
      if (key === 'types' || key === 'typings' || key === 'source') return;
      const rel = value.replace(/^\.\/+/, '').replace(/\\/g, '/');
      if (!rel || rel.startsWith('../') || rel.includes('/../')) return;
      if (rel.includes('*')) patterns.push(rel);
      else exact.add(rel.toLowerCase());
    };
    // Node ignores `main`/`module` when `exports` is present; check whichever
    // resolution rule the host will actually use. Icons are display metadata,
    // not a runtime entry, so a missing icon is not a critical coverage gap.
    if (m.exports === undefined) {
      if (typeof m.main === 'string') addTarget(m.main.startsWith('./') ? m.main : './' + m.main);
      if (typeof m.module === 'string') addTarget(m.module.startsWith('./') ? m.module : './' + m.module);
    }
    const patches = m.dsh?.bundle?.patch;
    for (const p of Array.isArray(patches) ? patches : [patches]) if (typeof p === 'string') addTarget(p.startsWith('./') ? p : './' + p);
    const visitExports = (value, key = '') => {
      if (typeof value === 'string') addTarget(value, key);
      else if (Array.isArray(value)) value.forEach(item => visitExports(item, key));
      else if (value && typeof value === 'object') for (const [childKey, child] of Object.entries(value)) visitExports(child, childKey);
    };
    if (m.exports !== undefined) visitExports(m.exports);
    // A wildcard export pattern that the installed package does not ship at
    // all (for example `"./src/*": "./src/*"` on an npm-packed bundle) is not a
    // Packer omission and must not turn a complete backup into a critical gap.
    // Exact entry points (main/exports/bundle patch) stay critical when absent:
    // a plugin that cannot resolve a declared entry point is not fully covered.
    const packageDir = path.join(options.profileDir, 'node_modules', name);
    let packageFiles = null;
    const listPackageFiles = () => {
      if (packageFiles) return packageFiles;
      packageFiles = [];
      try {
        const walk = (dir, rel) => {
          for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const next = rel ? `${rel}/${entry.name}` : entry.name;
            if (entry.isDirectory()) walk(path.join(dir, entry.name), next);
            else if (entry.isFile()) packageFiles.push(next.toLowerCase());
          }
        };
        walk(packageDir, '');
      } catch { packageFiles = []; }
      return packageFiles;
    };
    const missingFiles = [];
    for (const rel of exact) {
      if (!captured.has(`${prefix}${rel}`)) missingFiles.push(rel);
    }
    for (const pattern of patterns) {
      const re = new RegExp('^' + pattern.split('*').map(part => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$');
      let found = false;
      for (const pathKey of captured) {
        if (!pathKey.startsWith(prefix)) continue;
        if (re.test(pathKey.slice(prefix.length))) { found = true; break; }
      }
      if (found) continue;
      const shipped = listPackageFiles().some(file => re.test(file));
      if (shipped) missingFiles.push(pattern);
    }
    for (const rel of missingFiles) {
      const detail = `${name} runtime file is missing from the backup: ${rel}`;
      if (!layout.missing.some(x => x.code === 'PLUGIN_RUNTIME_FILE_MISSING' && x.plugin === name && x.path === rel)) {
        layout.missing.push({ code: 'PLUGIN_RUNTIME_FILE_MISSING', plugin: name, path: `data/profile/node_modules/${name}/${rel}`, critical: true, detail });
      }
    }
  }

  files.sort((a, b) => a.path.localeCompare(b.path, 'en'));
  const uniqueDirectories = [...new Set(directories)].sort();
  if (typeof options.onScanProgress === 'function') options.onScanProgress({ files: files.length, directories: uniqueDirectories.length, visited: seen.size });
  return { ...layout, files, directories: uniqueDirectories, skipped, links, credentials, packages, tools, sourceTrees, historicalData, pendingReview, pluginHomes, FORMAT };
}

module.exports = { FORMAT, USER_HOME, OMIT_HOME, KNOWN_PLUGIN_HOME, discover, inventory, classifyClientPreferences, domainOf };
