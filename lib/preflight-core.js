import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const C = createRequire(import.meta.url)('../assets/backup-core.cjs');
const CR = createRequire(import.meta.url)('../assets/credentials.cjs');
const SCAN = createRequire(import.meta.url)('../assets/backup-scan.cjs');

const SESSION_BASENAME = /^session\.v4\.jsonl(?:\.zstd)?$/;
const CACHE_BACKUP = /^(\.dshw-(?:usage|size|turn)\.json)\..+\.bak$/i;
const SAFE_CODE = /^[A-Z0-9_]{1,80}$/;

const MESSAGES = {
  SOURCE_UNAVAILABLE: '源数据目录不可访问。',
  SOURCE_SCAN_FAILED: '无法完成预检。',
  TARGET_PARENT_MISSING: '目标位置不存在。',
  TARGET_PARENT_NOT_FOLDER: '目标位置不是文件夹。',
  TARGET_PARENT_REPARSE: '目标位置使用了重解析点，无法安全使用。',
  TARGET_NAME_INVALID: '备份文件夹名称无效。',
  TARGET_PATH_TOO_LONG: '备份路径过长，请选择更短的位置。',
  TARGET_INSIDE_SOURCE: '目标位置位于源数据目录内，请更换位置。',
  TARGET_EXISTS: '目标文件夹已存在，请重新选择；不会覆盖已有备份。',
  TARGET_VOLUME_NOT_WRITABLE: '目标位置不可写，请更换位置。',
  TARGET_VOLUME_FULL: '目标磁盘可用空间不足。',
  DISK_SPACE_UNKNOWN: '无法读取目标磁盘可用空间。',
  CREDENTIALS_EXCLUDED: '已识别的凭据配置不会纳入备份。',
  HOME_UNCLASSIFIED: '存在未分类的 Home 条目，将按原样保存并标记。',
  PREFLIGHT_TIMEOUT: '备份预检超时。',
  PREFLIGHT_CANCELLED: '备份预检已取消。',
};

function messageFor(code) {
  return MESSAGES[code] || code;
}

function check(id, label, status, detail) {
  return detail ? { id, label, status, detail } : { id, label, status };
}

function unknownCategories() {
  return [
    { id: 'sessions', label: '历史会话与附件', files: null, bytes: null, known: false },
    { id: 'plugins', label: '插件及持久化数据', files: null, bytes: null, known: false },
    { id: 'user', label: '用户配置、Agent 指令、Memory、Skills 与工作区数据', files: null, bytes: null, known: false },
  ];
}

/**
 * Directory-name-only session count. Never opens or reads a session file, never
 * follows symlinks, and gives up to `null` (unknown) past a hard directory budget
 * so a pathological layout cannot turn preflight into a full scan.
 */
function countSessionFiles(sessionsDir, { maxDepth = 3, maxDirs = 20000 } = {}) {
  try {
    if (!C.exists(sessionsDir)) return 0;
    C.noLinks(sessionsDir);
    if (!fs.statSync(sessionsDir).isDirectory()) return 0;
    let visited = 0, count = 0, complete = true;
    const walk = (dir, depth) => {
      if (!complete) return;
      visited += 1;
      if (visited > maxDirs) { complete = false; return; }
      let entries;
      try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { complete = false; return; }
      for (const entry of entries) {
        if (!complete) return;
        if (entry.isSymbolicLink()) continue;
        if (entry.isDirectory()) {
          if (depth < maxDepth) walk(path.join(dir, entry.name), depth + 1);
        } else if (entry.isFile() && SESSION_BASENAME.test(entry.name)) {
          count += 1;
        }
      }
    };
    walk(sessionsDir, 0);
    return complete ? count : null;
  } catch {
    return null;
  }
}

/** Top-level Home names only; never descends into a Home subdirectory or reads a file. */
function homeNotices(homeDir, addWarning) {
  try {
    let credentialHits = 0, unclassified = 0;
    for (const name of fs.readdirSync(homeDir)) {
      if (CR.isCredentialFile(name)) { credentialHits += 1; continue; }
      if (SCAN.USER_HOME.has(name) || SCAN.OMIT_HOME.has(name) || SCAN.KNOWN_PLUGIN_HOME.has(name)
        || name.startsWith('.deployment-rollback') || CACHE_BACKUP.test(name)) continue;
      unclassified += 1;
    }
    if (credentialHits) addWarning('CREDENTIALS_EXCLUDED', `${credentialHits} 个顶层凭据配置不会被备份`);
    if (unclassified) addWarning('HOME_UNCLASSIFIED');
  } catch { /* notices are advisory; never block preflight */ }
}

function targetRelativeInside(parentOrTarget, root) {
  const relative = path.relative(root, parentOrTarget);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

/**
 * Lightweight read-only preflight (v0.8.4). Runs path, safety, writability,
 * conflict and statfs disk checks plus directory-entry-only session counting.
 * It deliberately never calls SCAN.inventory(): expected byte/file totals and
 * category breakdowns are only computed during the formal backup scan.
 */
export function runPreflightCore(options = {}) {
  const { homeDir, profileDir, target } = options || {};
  const checks = [];
  const warnings = [];
  const blocking = [];
  const addWarning = (code, detail) => {
    const safe = SAFE_CODE.test(String(code)) ? code : 'SOURCE_SCAN_FAILED';
    if (!warnings.some(item => item.code === safe)) warnings.push({ code: safe, message: messageFor(safe), ...(detail ? { detail } : {}) });
  };

  // 1. Source roots: exist, are directories, are readable and not reparse points.
  let sourceOk = false;
  try {
    if (typeof homeDir !== 'string' || typeof profileDir !== 'string') throw Object.assign(new Error('SOURCE_UNAVAILABLE'), { code: 'SOURCE_UNAVAILABLE' });
    for (const root of [homeDir, profileDir]) {
      C.noLinks(root);
      const stat = fs.statSync(root, { throwIfNoEntry: false });
      if (!stat || !stat.isDirectory()) throw Object.assign(new Error('SOURCE_UNAVAILABLE'), { code: 'SOURCE_UNAVAILABLE' });
      fs.accessSync(root, fs.constants.R_OK);
    }
    if (!fs.statSync(path.join(profileDir, 'package.json'), { throwIfNoEntry: false })?.isFile()) {
      throw Object.assign(new Error('SOURCE_UNAVAILABLE'), { code: 'SOURCE_UNAVAILABLE' });
    }
    sourceOk = true;
  } catch {
    blocking.push({ code: 'SOURCE_UNAVAILABLE', message: messageFor('SOURCE_UNAVAILABLE') });
  }
  checks.push(check('source', '源目录可访问', sourceOk ? 'ok' : 'error', sourceOk ? undefined : messageFor('SOURCE_UNAVAILABLE')));

  // 2. Target shape and parent permissions (no probe file is written).
  let parentPath = null;
  let parentOk = false;
  let writable = false;
  let conflict = false;
  let targetCode = null;
  let finalTargetPath = typeof target === 'string' ? target : null;
  try {
    if (typeof target !== 'string' || !path.isAbsolute(target)) throw Object.assign(new Error('TARGET_NAME_INVALID'), { code: 'TARGET_NAME_INVALID' });
    if (target.length > 240) throw Object.assign(new Error('TARGET_PATH_TOO_LONG'), { code: 'TARGET_PATH_TOO_LONG' });
    const candidateParent = path.dirname(target);
    const base = path.basename(target);
    const baseStat = fs.statSync(candidateParent, { throwIfNoEntry: false });
    if (!baseStat) throw Object.assign(new Error('TARGET_PARENT_MISSING'), { code: 'TARGET_PARENT_MISSING' });
    if (!baseStat.isDirectory()) throw Object.assign(new Error('TARGET_PARENT_NOT_FOLDER'), { code: 'TARGET_PARENT_NOT_FOLDER' });
    try { C.noLinks(candidateParent); } catch { throw Object.assign(new Error('TARGET_PARENT_REPARSE'), { code: 'TARGET_PARENT_REPARSE' }); }
    try { C.safeName(base); } catch { throw Object.assign(new Error('TARGET_NAME_INVALID'), { code: 'TARGET_NAME_INVALID' }); }
    parentPath = fs.realpathSync.native(candidateParent);
    finalTargetPath = path.join(parentPath, base);
    if (sourceOk && (targetRelativeInside(finalTargetPath, homeDir) || targetRelativeInside(finalTargetPath, profileDir))) {
      throw Object.assign(new Error('TARGET_INSIDE_SOURCE'), { code: 'TARGET_INSIDE_SOURCE' });
    }
    parentOk = true;
    try { fs.accessSync(parentPath, fs.constants.W_OK); writable = true; } catch { writable = false; }
    conflict = C.exists(finalTargetPath);
    if (conflict) targetCode = addBlockingCode('TARGET_EXISTS', blocking);
    if (!writable) targetCode = addBlockingCode('TARGET_VOLUME_NOT_WRITABLE', blocking);
  } catch (error) {
    const code = SAFE_CODE.test(String(error?.code)) ? error.code : 'TARGET_PARENT_MISSING';
    targetCode = addBlockingCode(code, blocking);
  }
  checks.push(check('target-writable', '目标目录可写入', !parentOk ? 'error' : writable ? 'ok' : 'error',
    !parentOk ? messageFor(targetCode) : writable ? undefined : messageFor('TARGET_VOLUME_NOT_WRITABLE')));
  checks.push(check('conflict', '未发现目录冲突', !parentOk ? 'error' : conflict ? 'error' : 'ok',
    !parentOk ? messageFor(targetCode) : conflict ? messageFor('TARGET_EXISTS') : undefined));

  // 3. Cheap metadata-only summary: session file count from directory entries,
  // top-level advisory notices, and unknown size/file totals (formal scan owns those).
  const estimate = { bytes: null, files: null, sessions: null, approximate: true, known: false };
  if (sourceOk) {
    estimate.sessions = countSessionFiles(path.join(homeDir, 'sessions'));
    homeNotices(homeDir, addWarning);
  }

  // 4. Disk free space via read-only statfs. With no pre-estimated byte total we
  // only report whether free space is readable; fullness is enforced on real scan.
  let freeBytes = null;
  let spaceStatus = 'warning';
  if (parentOk) {
    try {
      const statfs = fs.statfsSync(parentPath);
      const available = Number(statfs.bavail) * Number(statfs.bsize);
      if (Number.isFinite(available) && available >= 0) {
        freeBytes = available;
        spaceStatus = 'ok';
      } else {
        addWarning('DISK_SPACE_UNKNOWN');
      }
    } catch {
      addWarning('DISK_SPACE_UNKNOWN');
    }
  }
  checks.push(check('space', '磁盘空间充足', spaceStatus,
    spaceStatus === 'ok' ? undefined : messageFor('DISK_SPACE_UNKNOWN')));

  const order = ['source', 'target-writable', 'space', 'conflict'];
  checks.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));

  return {
    ok: blocking.length === 0,
    readOnly: true,
    checkedAt: new Date().toISOString(),
    target: typeof target === 'string' ? target : null,
    estimate,
    freeBytes,
    categories: unknownCategories(),
    checks,
    warnings,
    blocking,
  };
}

function addBlockingCode(code, blocking) {
  const safe = SAFE_CODE.test(String(code)) ? code : 'SOURCE_SCAN_FAILED';
  if (!blocking.some(item => item.code === safe)) blocking.push({ code: safe, message: messageFor(safe) });
  return safe;
}

/**
 * Structured failure in the same shape as a normal preflight result. Used when
 * the lightweight preflight itself cannot run.
 */
export function preflightFailure(options = {}, code = 'SOURCE_SCAN_FAILED', detail) {
  const safe = SAFE_CODE.test(String(code)) ? code : 'SOURCE_SCAN_FAILED';
  const message = MESSAGES[safe] || MESSAGES.SOURCE_SCAN_FAILED;
  return {
    ok: false,
    readOnly: true,
    checkedAt: new Date().toISOString(),
    target: typeof options?.target === 'string' ? options.target : null,
    estimate: { bytes: null, files: null, sessions: null, approximate: true, known: false },
    freeBytes: null,
    categories: unknownCategories(),
    checks: [check('source', '源目录可访问', 'error', message)],
    warnings: [],
    blocking: [{ code: safe, message, ...(detail ? { detail } : {}) }],
  };
}
