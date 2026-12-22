import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const C = createRequire(import.meta.url)('../assets/backup-core.cjs');
const SCAN = createRequire(import.meta.url)('../assets/backup-scan.cjs');

const SESSION_FILE = /^data\/home\/sessions\/[^/]+\/[^/]+\/session\.v4\.jsonl(?:\.zstd)?$/;
const SAFE_CODE = /^[A-Z0-9_]{1,80}$/;

const MESSAGES = {
  SOURCE_UNAVAILABLE: '源数据目录不可访问。',
  SOURCE_SCAN_FAILED: '无法完成源环境扫描。',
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
  SCAN_WARNINGS: '扫描发现非阻断提示，正式备份会记录在 manifest.json。',
  PREFLIGHT_TIMEOUT: '备份预检超时，未能完成环境扫描。',
  PREFLIGHT_CANCELLED: '备份预检已取消。',
};

function messageFor(code) {
  return MESSAGES[code] || code;
}

function check(id, label, status, detail) {
  return detail ? { id, label, status, detail } : { id, label, status };
}

function categoryOf(relative) {
  if (/^data\/home\/(sessions|attachments|rewind-snapshots)\//.test(relative)) return 'sessions';
  if (/^data\/(home\/(storages|memory|skills|AGENTS\.md|settings\.yaml|models|skills-manager|dsh-claude-style|emoji-packs|whale-[^/]+)|workspaces|agents)\//.test(relative)
    || relative === 'data/home/AGENTS.md' || relative === 'data/home/settings.yaml') return 'user';
  return 'plugins';
}

function categoryRows(files) {
  const rows = new Map([
    ['sessions', { id: 'sessions', label: '历史会话与附件', files: 0, bytes: 0, known: true }],
    ['plugins', { id: 'plugins', label: '插件及持久化数据', files: 0, bytes: 0, known: true }],
    ['user', { id: 'user', label: '用户配置、Agent 指令、Memory、Skills 与工作区数据', files: 0, bytes: 0, known: true }],
  ]);
  for (const file of files) {
    const row = rows.get(categoryOf(file.path));
    row.files += 1;
    row.bytes += Number.isSafeInteger(file.bytes) && file.bytes > 0 ? file.bytes : 0;
  }
  return [...rows.values()];
}

function unknownCategories() {
  return categoryRows([]).map(row => ({ ...row, files: null, bytes: null, known: false }));
}

function targetRelativeInside(parentOrTarget, root) {
  const relative = path.relative(root, parentOrTarget);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

/**
 * Read-only preflight for the cold backup. It reuses the formal discovery and
 * inventory passes so the estimate and the scope never come from a second set
 * of rules. Nothing is created, written, renamed or deleted here.
 */
export async function runPreflightCore(options = {}) {
  const { homeDir, profileDir, target, workspaceRoot, agentsDir, clientPreferences } = options;
  const checks = [];
  const warnings = [];
  const blocking = [];
  const addBlocking = (code, detail) => {
    const safe = SAFE_CODE.test(String(code)) ? code : 'SOURCE_SCAN_FAILED';
    if (!blocking.some(item => item.code === safe)) blocking.push({ code: safe, message: messageFor(safe), ...(detail ? { detail } : {}) });
    return safe;
  };
  const addWarning = (code, detail) => {
    const safe = SAFE_CODE.test(String(code)) ? code : 'SCAN_WARNINGS';
    if (!warnings.some(item => item.code === safe)) warnings.push({ code: safe, message: messageFor(safe), ...(detail ? { detail } : {}) });
  };

  // 1. Source roots: exist, are directories, are readable and not reparse points.
  let sourceOk = false;
  let sourceCode = null;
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
  } catch (error) {
    sourceCode = addBlocking('SOURCE_UNAVAILABLE');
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
    if (conflict) targetCode = addBlocking('TARGET_EXISTS', messageFor('TARGET_EXISTS'));
    if (!writable) targetCode = addBlocking('TARGET_VOLUME_NOT_WRITABLE', messageFor('TARGET_VOLUME_NOT_WRITABLE'));
  } catch (error) {
    const code = SAFE_CODE.test(String(error?.code)) ? error.code : 'TARGET_PARENT_MISSING';
    targetCode = addBlocking(code, messageFor(code));
  }
  checks.push(check('target-writable', '目标目录可写入', !parentOk ? 'error' : writable ? 'ok' : 'error',
    !parentOk ? messageFor(targetCode) : writable ? undefined : messageFor('TARGET_VOLUME_NOT_WRITABLE')));
  checks.push(check('conflict', '未发现目录冲突', !parentOk ? 'error' : conflict ? 'error' : 'ok',
    !parentOk ? messageFor(targetCode) : conflict ? messageFor('TARGET_EXISTS') : undefined));

  // 3. Inventory: reuse the formal scan rules. Only aggregate numbers leave this function.
  let estimate = { bytes: null, files: null, sessions: null, approximate: true, known: false };
  let categories = unknownCategories();
  let scan = null;
  if (sourceOk) {
    try {
      scan = await SCAN.inventory({
        homeDir, profileDir, ...(workspaceRoot ? { workspaceRoot } : {}),
        ...(agentsDir ? { agentsDir } : {}), clientPreferences,
      });
      const bytes = scan.files.reduce((total, file) => total + (Number.isSafeInteger(file.bytes) && file.bytes > 0 ? file.bytes : 0), 0);
      const sessions = scan.files.filter(file => SESSION_FILE.test(file.path)).length;
      estimate = { bytes, files: scan.files.length, sessions, approximate: true, known: true };
      categories = categoryRows(scan.files);
      const credentialCount = (scan.credentials?.excluded?.length ?? 0) + (scan.excluded ?? []).filter(item => item.reason === 'credential-excluded').length;
      if (credentialCount) addWarning('CREDENTIALS_EXCLUDED', `${credentialCount} 个凭据文件不会被备份`);
      if ((scan.missing ?? []).some(item => item.critical !== true)) addWarning('SCAN_WARNINGS', `${(scan.missing ?? []).filter(item => item.critical !== true).length} 项非阻断提示`);
      if ((scan.excluded ?? []).some(item => item.reason === 'unclassified-home-entry')) addWarning('HOME_UNCLASSIFIED');
    } catch (error) {
      const code = SAFE_CODE.test(String(error?.code)) ? error.code : 'SOURCE_SCAN_FAILED';
      addBlocking(code, code === 'SOURCE_SCAN_FAILED' ? messageFor(code) : undefined);
      checks.push(check('scan', '环境扫描', 'error', messageFor(code)));
    }
  }

  // 4. Disk space (read-only statfs; unknown is a warning, never a fabricated value).
  let freeBytes = null;
  let spaceStatus = 'unknown';
  if (parentOk) {
    try {
      const statfs = fs.statfsSync(parentPath);
      const available = Number(statfs.bavail) * Number(statfs.bsize);
      if (Number.isFinite(available) && available >= 0) {
        freeBytes = available;
        if (estimate.known) {
          // Content bytes plus a small fixed allowance for generated docs/index.
          const required = estimate.bytes + 16 * 1024 * 1024;
          spaceStatus = freeBytes >= required ? 'ok' : 'error';
          if (spaceStatus === 'error') addBlocking('TARGET_VOLUME_FULL', messageFor('TARGET_VOLUME_FULL'));
        } else {
          spaceStatus = 'warning';
          addWarning('DISK_SPACE_UNKNOWN');
        }
      } else {
        spaceStatus = 'warning';
        addWarning('DISK_SPACE_UNKNOWN');
      }
    } catch {
      spaceStatus = 'warning';
      addWarning('DISK_SPACE_UNKNOWN');
    }
  }
  checks.push(check('space', '磁盘空间充足', spaceStatus,
    spaceStatus === 'ok' ? undefined : spaceStatus === 'error' ? messageFor('TARGET_VOLUME_FULL') : messageFor('DISK_SPACE_UNKNOWN')));

  // Keep the order from the confirmed design: source, target, space, conflict
  // first; additional scan check last when it carries a real result.
  const order = ['source', 'target-writable', 'space', 'conflict', 'scan'];
  checks.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));

  return {
    ok: blocking.length === 0,
    readOnly: true,
    checkedAt: new Date().toISOString(),
    target: typeof target === 'string' ? target : null,
    estimate,
    freeBytes,
    categories,
    checks,
    warnings,
    blocking,
  };
}


/**
 * Structured failure in the same shape as a normal preflight result. Used by
 * the host-side orchestrator when the background scan worker cannot finish.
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
    checks: [check('scan', '环境扫描', 'error', message)],
    warnings: [],
    blocking: [{ code: safe, message, ...(detail ? { detail } : {}) }],
  };
}
