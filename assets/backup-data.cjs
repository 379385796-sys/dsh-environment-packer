'use strict';
// Read-only knowledge about how DSH lays out its data. No Profile import runs,
// no YAML expression is evaluated, no script from the backup executes here.
//
// Restore-time path rewriting (`mapPatch`/`transformSession`/`mapWorkspace` in
// v0.7.5) is intentionally NOT part of this module: rewriting is now the target
// Agent's decision. The knowledge those functions encoded is documented in
// docs/AGENT-RECOVERY.md and, for the target Agent, inside every backup folder.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const os = require('node:os');
const { pathToFileURL } = require('node:url');
const C = require('./backup-core.cjs');

const canonical = p => path.win32.normalize(p).replace(/[\\/]+$/, '').toLowerCase();
const inside = (root, p) => canonical(p) === canonical(root) || canonical(p).startsWith(canonical(root) + '\\');
const id = p => C.sha(Buffer.from(canonical(p))).slice(0, 16);

/**
 * Directory name DSH derives from a session's cwd (`E:\A B` -> `--E-A~0020B--`).
 * Kept because it explains why a moved workspace hides its sessions; the
 * backup never uses it to rename anything.
 */
function projectKey(cwd) {
  if (!cwd) C.fail('SESSION_CWD_INVALID');
  let readable = '', separator = false;
  for (let i = 0; i < cwd.length; i++) {
    const ch = cwd[i];
    if ('/\\:'.includes(ch)) { if (!separator) readable += '-'; separator = true; }
    else if (ch !== '~' && /^[A-Za-z0-9._-]$/.test(ch)) { readable += ch; separator = false; }
    else { readable += '~' + cwd.charCodeAt(i).toString(16).toUpperCase().padStart(4, '0'); separator = false; }
  }
  return '--' + (readable.replace(/^-+/, '') || 'root').slice(0, 251) + '--';
}

/** Parse a session file: first line is a JSON header, the rest is JSONL. */
function decodeSession(bytes, name) {
  let plain;
  try {
    if (name.endsWith('.zstd')) {
      const chunks = []; let offset = 0, total = 0;
      while (offset < bytes.length) {
        const decoded = zlib.zstdDecompressSync(bytes.subarray(offset), { maxOutputLength: C.MAX_IN_MEMORY - total, info: true });
        const used = decoded.engine.bytesWritten;
        if (!Number.isSafeInteger(used) || used <= 0 || used > bytes.length - offset) C.fail('SESSION_DECODE_FAILED');
        total += decoded.buffer.length;
        if (total > C.MAX_IN_MEMORY) C.fail('SESSION_DECODE_FAILED');
        chunks.push(decoded.buffer);
        offset += used;
      }
      plain = Buffer.concat(chunks, total);
    } else plain = bytes;
  } catch { C.fail('SESSION_DECODE_FAILED'); }
  const end = plain.indexOf(10);
  if (end < 0) C.fail('SESSION_HEADER_INVALID');
  let header;
  try { header = JSON.parse(plain.subarray(0, end).toString('utf8')); } catch { C.fail('SESSION_HEADER_INVALID'); }
  if (header.type !== 'session' || !Number.isSafeInteger(header.version) || typeof header.id !== 'string'
    || (header.cwd !== undefined && !path.win32.isAbsolute(header.cwd))) C.fail('SESSION_HEADER_INVALID');
  return { header, body: plain.subarray(end + 1) };
}

/** Every absolute cwd a session references (header plus historical changes). */
function sessionPaths(bytes, name) {
  const { header, body } = decodeSession(bytes, name);
  const paths = header.cwd ? [header.cwd] : [];
  if (header.version !== 4) return paths;
  for (const line of body.toString('utf8').split('\n')) {
    if (!line.trim()) continue;
    let row;
    try { row = JSON.parse(line); } catch { C.fail('SESSION_EVENT_INVALID'); }
    if (row.type === 'working-directory/change') {
      if (typeof row.data?.cwd !== 'string' || !path.win32.isAbsolute(row.data.cwd)) C.fail('SESSION_EVENT_SCHEMA_UNKNOWN');
      paths.push(row.data.cwd);
    }
  }
  return [...new Set(paths)];
}

let yamlPromise;
async function yaml() {
  if (!yamlPromise) yamlPromise = import(pathToFileURL(path.join(__dirname, '../vendor/js-yaml.mjs')).href).then(Y => {
    class Expression { constructor(value) { this.value = value; } }
    const js = new Y.Type('tag:yaml.org,2002:js', { kind: 'scalar', construct: value => new Expression(value), instanceOf: Expression, represent: value => value.value });
    const schema = Y.DEFAULT_SCHEMA.extend([js]);
    return { load: (text, options = {}) => Y.load(text, { schema, ...options }), dump: value => Y.dump(value, { schema, noRefs: true, lineWidth: -1, sortKeys: false }) };
  });
  return yamlPromise;
}

function entries(tree) {
  const out = [];
  function visit(v) {
    if (Array.isArray(v)) { v.forEach(visit); return; }
    if (!v || typeof v !== 'object') return;
    if (typeof v.id === 'string' && v.config && typeof v.config === 'object') out.push(v);
    if (Array.isArray(v.insert)) visit(v.insert);
    if (Array.isArray(v.config)) visit(v.config);
  }
  visit(tree);
  return out;
}

/** Data/asset roots a Loader patch points at, by documented key only. */
function configPaths(tree) {
  const result = [];
  for (const e of entries(tree)) {
    const c = e.config, owner = e.id.toLowerCase();
    if (owner === 'workspace-controller' && typeof c.documentsDirectory === 'string') result.push({ owner, key: 'documentsDirectory', value: c.documentsDirectory, kind: 'workspace', object: c });
    if (owner === 'working-directory' && typeof c.defaultDirectory === 'string') result.push({ owner, key: 'defaultDirectory', value: c.defaultDirectory, kind: 'workspace', object: c });
    if (/mnemon|memory/.test(owner)) {
      if (typeof c.dataDir === 'string') result.push({ owner, key: 'dataDir', value: c.dataDir, kind: 'memory', object: c });
      for (const pack of [...c.packs || [], ...c.customPacks || []]) if (typeof pack.dataDir === 'string') result.push({ owner, key: 'dataDir', value: pack.dataDir, kind: 'memory', object: pack });
    }
    if (/skill/.test(owner)) for (const key of ['customSkillDirs']) if (Array.isArray(c[key])) c[key].forEach((value, index) => result.push({ owner, key: index, value, kind: 'skills', object: c[key] }));
  }
  return result;
}

function sqliteHeader(bytes) { return bytes.subarray(0, 16).equals(Buffer.from('SQLite format 3\0')); }

function knownPreference(value) {
  if (!value || typeof value !== 'object' || typeof value.enabled !== 'boolean' || !['compact', 'comfortable'].includes(value.density)
    || Object.keys(value).some(k => !['enabled', 'density'].includes(k))) C.fail('CLIENT_PREFERENCE_INVALID');
  return { enabled: value.enabled, density: value.density };
}

module.exports = { canonical, inside, id, projectKey, decodeSession, sessionPaths, yaml, entries, configPaths, sqliteHeader, knownPreference, os };
