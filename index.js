import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolveDshVersion } from './lib/collect-version.js';
import { createRequire } from 'node:module';
import { chooseDirectory } from './lib/dialog.js';
import { startColdTask } from './lib/cold-task.js';
import { recoverColdTask } from './lib/task-guard.js';
import { findBackupFolder, readUiOverview } from './lib/ui-overview.js';
import { pruneRetiredTasks, startColdRetention } from './lib/cold-retention.js';
import { TargetDirectoryError, defaultDirectory, defaultFolderName, nextAvailableFolder, resolveDirectory, safeFolderName } from './lib/target.js';
import { runPreflight, disposePreflight } from './lib/preflight.js';

// The settings page and task API must report the installed package version, not
// a literal that can drift from package.json between releases.
const VERSION = createRequire(import.meta.url)('./package.json').version;

const PREFIX = '/plugins/dsh-environment-packer';
const PACKAGE_NAME = 'dsh-environment-packer';
const MAX_BODY_BYTES = 8 * 1024;

const PRIVATE_WARNING = '备份会过滤已识别的凭据配置，但仍可能包含私人会话、用户资料及插件数据。请妥善保管，不要公开分享。';

const DIALOG_CODES = new Set([
  'DIRECTORY_DIALOG_UNAVAILABLE',
  'DIRECTORY_DIALOG_FAILED',
  'DIRECTORY_DIALOG_TIMEOUT',
  'DIRECTORY_DIALOG_BAD_OUTPUT',
]);
// Destinations the caller can fix: a bad folder or a bad name. Request errors.
const CALLER_CODES = new Set([
  'AUTHORIZATION_REQUIRED',
  'PRIVATE_CONFIRMATION_REQUIRED',
  'QUIESCENT_CONFIRMATION_REQUIRED',
  'DSH_VERSION_REQUIRED',
  'TARGET_REQUIRED',
  'TARGET_PARENT_MISSING',
  'TARGET_PARENT_NOT_FOLDER',
  'TARGET_PARENT_REPARSE',
  'TARGET_DIRECTORY_REQUIRED',
  'TARGET_DIRECTORY_NOT_ABSOLUTE',
  'TARGET_DIRECTORY_MISSING',
  'TARGET_DIRECTORY_NOT_FOLDER',
  'TARGET_NAME_EXHAUSTED',
  'TARGET_PATH_TOO_LONG',
  'TARGET_VOLUME_NOT_WRITABLE',
  'TARGET_VOLUME_NO_ACL',
  'TARGET_VOLUME_FULL',
  'TARGET_INSIDE_SOURCE',
  'NO_DATA_CAPTURED',
]);

function sendJson(response, status, payload) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': body.length,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  response.end(body);
}

function sameOrigin(request, server) {
  const origin = request.headers.origin;
  if (!origin) return true;
  let originUrl, own;
  try { originUrl = new URL(origin); } catch { return false; }
  try { own = new URL(server.getOrigin?.() ?? ''); } catch { return false; }
  if (originUrl.protocol !== own.protocol) return false;
  const ownHost = own.host.toLowerCase();
  const originHost = originUrl.host.toLowerCase();
  if (originHost === ownHost) {
    // If Host is present it must agree with the Origin authority; this blocks
    // DNS-rebinding requests that carry Origin and Host for an evil domain.
    const host = typeof request.headers.host === 'string' ? request.headers.host.trim().toLowerCase() : '';
    return !host || host === originHost;
  }
  // DSH 0.3 web profiles may be opened through a loopback alias (for example
  // http://localhost:<port>) while getOrigin() reports the bound 127.0.0.1
  // address. Only loopback aliases on the exact bound port are trusted, never
  // an arbitrary Host equal to Origin (DNS rebinding).
  const loopback = name => name === 'localhost' || name === '127.0.0.1' || name === '[::1]' || /^127\.\d+\.\d+\.\d+$/.test(name);
  const ownName = own.hostname.toLowerCase(), originName = originUrl.hostname.toLowerCase();
  if (!loopback(ownName) || !loopback(originName)) return false;
  if (originUrl.port !== own.port) return false;
  const host = typeof request.headers.host === 'string' ? request.headers.host.trim().toLowerCase() : '';
  return !host || host === originHost;
}

async function readBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw Object.assign(new Error('REQUEST_BODY_TOO_LARGE'), { code: 'REQUEST_BODY_TOO_LARGE' });
    chunks.push(chunk);
  }
  if (size === 0) return {};
  let parsed;
  try {
    parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw Object.assign(new Error('INVALID_REQUEST_BODY'), { code: 'INVALID_REQUEST_BODY' });
  }
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
}

/** Do not expose filesystem/parser/dialog text that may contain private values. */
function reportFailure(error, code) {
  const safe = /^[A-Z0-9_]+$/.test(code) ? code : 'INTERNAL_ERROR';
  console.error('[dsh-environment-packer] ' + safe);
}

/**
 * The profile whose `node_modules` entry resolves to this module.
 *
 * This is the env-free detector: whatever the Host exports, the profile that
 * owns this install contains `<profile>/node_modules/dsh-environment-packer`
 * pointing at the same real directory as this file (a `link:` install becomes a
 * junction, so its real path is the development tree).
 */
function profileOwningThisModule(dshHome) {
  let self;
  try {
    self = fs.realpathSync(path.dirname(fileURLToPath(import.meta.url)));
  } catch {
    return null;
  }
  let entries;
  try {
    entries = fs.readdirSync(path.join(dshHome, 'profiles'), { withFileTypes: true });
  } catch {
    return null;
  }
  const wanted = self.toLowerCase();
  for (const entry of entries) {
    if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
    const profile = path.join(dshHome, 'profiles', entry.name);
    let installed;
    try {
      installed = fs.realpathSync(path.join(profile, 'node_modules', PACKAGE_NAME));
    } catch {
      continue;
    }
    if (installed.toLowerCase() !== wanted) continue;
    if (fs.statSync(path.join(profile, 'package.json'), { throwIfNoEntry: false })?.isFile()) {
      return profile;
    }
  }
  return null;
}

/** Resolve DSH_HOME with the same rules as DSH 0.3's resolveDshHome:
 * empty/whitespace means unset; `~`, `~/x` and `~\x` expand to the user home;
 * the result is an absolute resolved path. */
function resolveDshHome() {
  const raw = process.env.DSH_HOME;
  let value = typeof raw === 'string' ? raw.trim() : '';
  if (!value) return path.resolve(path.join(os.homedir(), '.dsh'));
  if (value === '~') value = os.homedir();
  else if (value.startsWith('~/') || value.startsWith('~\\')) value = path.join(os.homedir(), value.slice(2));
  return path.resolve(value);
}

function profileDirectory() {
  const dshHome = resolveDshHome();
  const candidates = [];
  const override = process.env.DSH_ENVIRONMENT_PACKER_PROFILE_DIR;
  if (override) candidates.push(override);
  if (process.env.DSH_PROFILE_DIR) candidates.push(process.env.DSH_PROFILE_DIR);
  const owner = profileOwningThisModule(dshHome);
  if (owner) candidates.push(owner);
  candidates.push(path.join(dshHome, 'profiles', process.env.DSH_PROFILE || 'desktop'));
  try {
    candidates.push(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..'));
  } catch { /* fall through to the error below */ }
  for (const candidate of candidates) {
    const stat = fs.statSync(path.join(candidate, 'package.json'), { throwIfNoEntry: false });
    if (stat?.isFile()) return candidate;
  }
  throw Object.assign(new Error('PROFILE_UNRESOLVED'), { code: 'PROFILE_UNRESOLVED' });
}

function dshHomeDirectory() {
  return resolveDshHome();
}

/** Open a folder that this profile recorded as a backup destination. */
function openRecordedFolder(id) {
  const found = findBackupFolder(dshHomeDirectory(), id);
  if (!found) throw Object.assign(new Error('BACKUP_FOLDER_MISSING'), { code: 'BACKUP_FOLDER_MISSING' });
  const child = spawn(path.join(process.env.SystemRoot || 'C:\\Windows', 'explorer.exe'), [found.target], { stdio: 'ignore', windowsHide: false });
  child.on('error', () => { /* the client reports a generic failure; nothing to leak */ });
  child.unref();
  return found;
}

export function apply(ctx, config = {}) {
  let routeDispose;
  let routeServer;
  let busy = false;
  // Import only the known, validated preference once per restored origin.
  // The script runs in the index head before client plugins read localStorage.
  ctx.on('webserver/index-inject', table => {
    const file=path.join(dshHomeDirectory(),'PACKER-CLIENT-PREFERENCES.json');
    if(!fs.existsSync(file))return;
    try{
      const record=JSON.parse(fs.readFileSync(file,'utf8'));
      if(!/^[a-f0-9]{64}$/.test(record.planId)||record.key!=='dsh-chat-comfort.settings.v1')return;
      const value={enabled:record.value.enabled,density:record.value.density};
      if(typeof value.enabled!=='boolean'||!['compact','comfortable'].includes(value.density))return;
      const data=JSON.stringify({id:record.planId,key:record.key,value}).replaceAll('<','\\u003c');
      table.push({kind:'script',placement:'head',text:`try{const p=${data},m='dsh-packer.preference-import.'+p.id;if(!localStorage.getItem(m)){localStorage.setItem(p.key,JSON.stringify(p.value));localStorage.setItem(m,'1')}}catch{}`});
    }catch{/* A malformed private preference must never become executable script. */}
  });

  const ensureRoute = () => {
    const server = ctx.get('webServer') ?? ctx.get('httpServer');
    if (!server || typeof server.register !== 'function') return;
    // A replaced WebServer is a new route table; dispose the old registration
    // and register again on the current instance.
    if (routeDispose && routeServer === server) return;
    if (routeDispose) { try { routeDispose(); } catch { /* old instance is gone */ } routeDispose = undefined; routeServer = undefined; }

    routeServer = server;
    routeDispose = server.register({
      kind: 'prefix',
      path: PREFIX,
      handler: async (request, response) => {
        const pathname = new URL(request.url ?? '/', 'http://localhost').pathname;
        const isDefaults = pathname === `${PREFIX}/defaults` && request.method === 'GET';
        const isCold = pathname === `${PREFIX}/cold-backup` && request.method === 'POST';
        const isRecover = pathname === `${PREFIX}/recover-cold-task` && request.method === 'POST';
        const isOpen = pathname === `${PREFIX}/open-folder` && request.method === 'POST';
        const isPick = pathname === `${PREFIX}/choose-folder` && request.method === 'POST';
        const isPreflight = pathname === `${PREFIX}/preflight` && request.method === 'POST';
        if (!isDefaults && !isCold && !isRecover && !isOpen && !isPick && !isPreflight) {
          sendJson(response, 404, { ok: false, error: 'Not found' });
          return;
        }
        if (!sameOrigin(request, server)) {
          sendJson(response, 403, { ok: false, error: 'Cross-origin request refused' });
          return;
        }
        const fetchSite = request.headers['sec-fetch-site'];
        if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') {
          sendJson(response, 403, { ok: false, error: 'Cross-site request refused' });
          return;
        }
        if (isDefaults) {
          let currentProfile = null;
          try { currentProfile = profileDirectory(); } catch { /* Unknown is displayed explicitly; no profile is created. */ }
          let suggestedFolder = null, suggestedParent = null;
          try {
            suggestedParent = defaultDirectory();
            suggestedFolder = nextAvailableFolder(suggestedParent, defaultFolderName());
          } catch { /* A missing default directory only means the picker must be used. */ }
          const homeDir = dshHomeDirectory();
          const taskOverview = readUiOverview(homeDir);
          // A finished task is observable here as no-lock; converge persisted
          // records to the newest five without waiting for the 24h sweep.
          if (taskOverview.state === 'no-lock') void pruneRetiredTasks(homeDir);
          sendJson(response, 200, {
            ok: true,
            profileDirectory: currentProfile,
            taskOverview,
            version: VERSION,
            coldOnly: true,
            quitMode: 'manual-normal-exit',
            directory: suggestedParent,
            suggestedFolder,
            platform: process.platform,
            dialog: process.platform === 'win32',
            privateWarning: PRIVATE_WARNING,
            archiveCapacityLimit: null,
            dshVersion: resolveDshVersion(),
          });
          return;
        }
        // Preflight is a lightweight read-only preparation check: it neither
        // takes nor waits for the global busy lock (folder dialog, backup start,
        // etc.). Formal backup routes keep the lock unchanged.
        if (busy && !isPreflight) {
          sendJson(response, 429, { ok: false, error: 'COLD_OPERATION_BUSY', code: 'COLD_OPERATION_BUSY' });
          return;
        }

        if (!isPreflight) busy = true;
        try {
          const body = await readBody(request);
          if (isOpen) {
            const found = openRecordedFolder(body.taskId);
            sendJson(response, 200, { ok: true, path: found.target });
            return;
          }
          if (isRecover) {
            const result = await recoverColdTask(dshHomeDirectory(), { confirmLegacyTaskId: body.confirmLegacyTaskId });
            sendJson(response, 200, result);
            return;
          }
          if (isPick) {
            const initial = typeof body.initialDirectory === 'string' && body.initialDirectory.trim()
              ? body.initialDirectory.trim()
              : defaultDirectory();
            const picked = await chooseDirectory({ initialDirectory: initial });
            if (!picked) { sendJson(response, 200, { ok: false, cancelled: true }); return; }
            const directory = resolveDirectory(picked);
            let suggestedFolder = null;
            try { suggestedFolder = nextAvailableFolder(directory, defaultFolderName()); } catch { /* caller can still use the directory */ }
            sendJson(response, 200, { ok: true, directory, suggestedFolder });
            return;
          }
          const homeDir = dshHomeDirectory();
          if (isPreflight) {
            if (typeof body.directory !== 'string' || !body.directory.trim()) {
              sendJson(response, 400, { ok: false, error: 'TARGET_DIRECTORY_REQUIRED', code: 'TARGET_DIRECTORY_REQUIRED' });
              return;
            }
            const parent = resolveDirectory(body.directory);
            const target = path.join(parent, safeFolderName(typeof body.folderName === 'string' && body.folderName.trim() ? body.folderName.trim() : defaultFolderName()));
            let currentProfile = null;
            try { currentProfile = profileDirectory(); } catch { /* reported as an inaccessible source */ }
            const result = await runPreflight({
              homeDir, profileDir: currentProfile, target,
              clientPreferences: body.clientPreferences,
            });
            sendJson(response, 200, { ok: true, preflight: result, version: VERSION });
            return;
          }
          if (body.authorized !== true) {
            throw Object.assign(new Error('AUTHORIZATION_REQUIRED'), { code: 'AUTHORIZATION_REQUIRED' });
          }
          if (fs.existsSync(path.join(homeDir, '.packer-cold', 'active.lock'))) {
            throw Object.assign(new Error('COLD_TASK_ACTIVE'), { code: 'COLD_TASK_ACTIVE' });
          }
          // The host, never the browser, supplies source paths and task parameters.
          // Authorization is the explicit checkbox on the preparation page; the
          // legacy native MessageBox confirmation has been removed.
          const parent = resolveDirectory(body.directory);
          // The user authorized this exact folder path; never silently rename it
          // on a race. startColdTask rejects an existing target with TARGET_EXISTS.
          const target = path.join(parent, safeFolderName(typeof body.folderName === 'string' && body.folderName.trim() ? body.folderName.trim() : defaultFolderName()));
          const dshVersion = resolveDshVersion();
          const task = await startColdTask({
            homeDir, profileDir: profileDirectory(), target, dshVersion,
            confirmExternal: true, clientPreferences: body.clientPreferences,
          });
          sendJson(response, 202, { ok: true, ...task });
          return;
        } catch (error) {
          if (/^COLD_(?:TASK_|OPERATION_|STATE_|IDENTITY_|LEGACY_)/.test(error?.code || '')) {
            sendJson(response, 409, { ok: false, error: error.code, code: error.code });
            return;
          }
          if (error?.code === 'TARGET_EXISTS') {
            sendJson(response, 409, { ok: false, error: 'TARGET_EXISTS', code: 'TARGET_EXISTS' });
            return;
          }
          if (error?.code === 'TARGET_IDENTITY_CHANGED') {
            sendJson(response, 409, { ok: false, error: 'TARGET_IDENTITY_CHANGED', code: 'TARGET_IDENTITY_CHANGED' });
            return;
          }
          if (error?.code === 'BACKUP_FOLDER_MISSING') {
            sendJson(response, 404, { ok: false, error: 'BACKUP_FOLDER_MISSING', code: 'BACKUP_FOLDER_MISSING' });
            return;
          }
          if (error instanceof TargetDirectoryError || CALLER_CODES.has(error?.code)) {
            sendJson(response, 400, { ok: false, error: error.code, code: error.code });
            return;
          }
          if (DIALOG_CODES.has(error?.code)) {
            reportFailure(error, error.code);
            sendJson(response, 502, { ok: false, error: error.code, code: error.code });
            return;
          }
          const code = typeof error?.code === 'string' && /^[A-Z0-9_]+$/.test(error.code) ? error.code : 'INTERNAL_ERROR';
          reportFailure(error, code);
          sendJson(response, 500, { ok: false, error: code, code });
        } finally {
          if (!isPreflight) busy = false;
        }
      },
    });
  };

  ctx.effect(() => {
    ensureRoute();
    const off = ctx.on('internal/service', ensureRoute);
    const stopRetention = startColdRetention(dshHomeDirectory());
    return () => {
      disposePreflight();
      stopRetention();
      off?.();
      try { routeDispose?.(); } catch { /* best effort */ }
      routeDispose = undefined; routeServer = undefined;
    };
  });
}

export const __internals = { resolveDshHome, sameOrigin };

