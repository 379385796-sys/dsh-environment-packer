'use strict';
// Credential handling for v0.7.6.
//
// Product rule: API keys are never backed up. This module is the single place
// that decides what "credential" means, so the scan, the manifest and the tests
// cannot drift apart.
//
// Two mechanisms, applied at the collection layer before anything is written:
//   1. Whole-file exclusion, for files whose purpose is to hold credentials.
//   2. Field-level redaction, for configuration files that mix settings and
//      secrets (a Loader patch, a plugin state blob, a provider table).
//
// The redactor keeps every non-secret field and the surrounding structure, so a
// target machine still learns provider, model, base URL and parameters. It does
// not attempt to scrub free text, session transcripts or unknown binary data;
// those are reported as known limits instead of being silently destroyed.

/** File names that are credentials by definition, anywhere in the tree. */
const CREDENTIAL_FILES = new Set([
  '.credentials.yaml', '.credentials.yml', '.credentials.json',
  '.env', '.env.local', '.env.development', '.env.production', '.env.test',
  'auth.json', 'cookies', 'cookies.txt', 'id_rsa', 'id_ed25519', 'id_ecdsa',
  'credentials.json', 'secrets.json', '.netrc', '_netrc',
]);

/** Substrings that mark a file as a credential store rather than user data.
 *
 * Separators may be `-` or `_` (a real profile contains `private-key.pem` and
 * `session-cookie.json`). Plural forms are deliberately not matched here: a
 * counter file named `tokens.json` is data, while `cookies`/`cookies.txt` are
 * listed explicitly above.
 */
const CREDENTIAL_PATTERN = /(^|[._-])(credential|credentials|secret|secrets|token|password|passwd|cookie|api[._-]?key|private[._-]?key)([._-]|$)/i;

/** DSH's own counter files whose names contain a credential word but hold no
 *  secret. Excluding them would silently drop usage history from the backup. */
const NOT_CREDENTIAL_FILES = new Set(['token_total_history.json']);

/** Extensions whose content can be parsed and rewritten safely. */
const TEXT_CONFIG = /\.(json|yml|yaml)$/i;

/**
 * Key names whose value is a secret. Matching is exact after normalising
 * separators, plus a suffix rule for names such as `openaiApiKey` or
 * `github_token`. Suffix matching deliberately ignores plural/derived names, so
 * `maxTokens`, `apiKeyEnv` and `statsFooterTokenFormat` survive untouched.
 */
const EXACT_SECRET_KEYS = new Set([
  'apikey', 'token', 'accesstoken', 'refreshtoken', 'idtoken', 'authtoken', 'bearertoken', 'sessiontoken',
  'secret', 'clientsecret', 'secretkey', 'privatekey', 'accesskey', 'accesskeyid', 'secretaccesskey',
  'password', 'passwd', 'pwd', 'authorization', 'bearer', 'cookie', 'sessioncookie', 'credential', 'credentials',
]);
// A name ending in the word itself (`github_token`, `openaiSecret`). Plural and
// derived forms (`maxTokens`, `tokenCount`, `apiKeyEnv`) do not end with it.
const SUFFIX_SECRET = /(apikey|token|secret|password|passwd|authorization)$/;

function normalizeKey(name) {
  return String(name).replace(/[_\-\s]/g, '').toLowerCase();
}

function isSecretKey(name) {
  if (typeof name !== 'string' || !name) return false;
  const normalized = normalizeKey(name);
  if (!normalized) return false;
  if (EXACT_SECRET_KEYS.has(normalized)) return true;
  return SUFFIX_SECRET.test(normalized);
}

function isCredentialFile(relative) {
  if (typeof relative !== 'string') return false;
  const base = relative.split('/').pop().toLowerCase();
  if (NOT_CREDENTIAL_FILES.has(base)) return false;
  if (CREDENTIAL_FILES.has(base)) return true;
  if (base.startsWith('.env')) return true;
  if (/(^|[._-])env(\.|$)/.test(base) && /\.(json|ya?ml|txt|ini|conf)$/.test(base) && !base.startsWith('.env')) {
    // `environment.json` style names are ordinary data; only `.env*` and
    // `*.env` are treated as credential files.
    return base.endsWith('.env');
  }
  return CREDENTIAL_PATTERN.test(base);
}

/** Whether a file can be inspected/rewritten by the redactor. */
function isRewritableConfig(relative, bytes) {
  if (typeof relative !== 'string' || !TEXT_CONFIG.test(relative)) return false;
  if (relative.split('/').includes('node_modules')) return false;
  return typeof bytes === 'number' ? bytes <= 4 * 1024 * 1024 : true;
}

const JSON_SECRET_HINT = /"([A-Za-z0-9_.-]{1,64})"\s*:\s*"(?:[^"\\]|\\.){8,}"/g;

/**
 * Redact a JSON document without changing any non-secret value.
 * Returns `{text, removed}` or `null` when the document cannot be parsed.
 */
function redactJsonText(text) {
  let value;
  try { value = JSON.parse(text); } catch { return null; }
  const removed = [];
  const walk = (node, trail) => {
    if (Array.isArray(node)) { node.forEach((item, index) => walk(item, `${trail}[${index}]`)); return; }
    if (!node || typeof node !== 'object') return;
    for (const [key, inner] of Object.entries(node)) {
      const where = trail ? `${trail}.${key}` : key;
      // Only string values are secrets. Numbers and booleans under a
      // token-ish key are counters (`{token: 1234}` usage rows), and blanking
      // them would corrupt data rather than protect a credential.
      if (isSecretKey(key) && typeof inner === 'string' && inner.length > 0) {
        node[key] = '';
        removed.push(where);
      } else walk(inner, where);
    }
  };
  walk(value, '');
  return { text: `${JSON.stringify(value, null, 2)}\n`, removed };
}

const YAML_KEY_LINE = /^(\s*(?:-\s+)?)([A-Za-z0-9_.$/-]{1,80})(\s*:\s*)(.*)$/;

/**
 * Redact secret values in a line-oriented YAML/INI-ish document.
 *
 * Only the value on a matched `key: value` line is replaced, so comments,
 * ordering, anchors and the rest of the file stay byte-identical. A block
 * scalar under a secret key is removed entirely, because its body is the value.
 */
function redactLineText(text) {
  const lines = text.split(/\r?\n/);
  const removed = [];
  for (let i = 0; i < lines.length; i++) {
    const match = lines[i].match(YAML_KEY_LINE);
    if (!match) continue;
    const [, lead, key, colon, rest] = match;
    if (!isSecretKey(key.replace(/^["']|["']$/g, ''))) continue;
    const trimmed = rest.trim();
    if (!trimmed) {
      // `key:` followed by an indented block: drop the nested body.
      const indent = lead.length;
      let j = i + 1;
      while (j < lines.length && (lines[j].trim() === '' || (lines[j].match(/^\s*/)?.[0].length ?? 0) > indent)) j++;
      lines.splice(i + 1, j - i - 1);
      lines[i] = `${lead}${key}${colon}""`;
      removed.push(key);
      continue;
    }
    if (trimmed.startsWith('|') || trimmed.startsWith('>')) {
      const indent = lead.length;
      let j = i + 1;
      while (j < lines.length && (lines[j].trim() === '' || (lines[j].match(/^\s*/)?.[0].length ?? 0) > indent)) j++;
      lines.splice(i + 1, j - i - 1);
    }
    lines[i] = `${lead}${key}${colon}""`;
    removed.push(key);
  }
  return { text: lines.join('\n'), removed };
}

/**
 * Redact a configuration file, choosing the mechanism by extension.
 * `{status:'unchanged'|'redacted'|'opaque', ...}` — `opaque` means the file may
 * contain secrets but cannot be rewritten safely; the caller must record it as a
 * known gap rather than pretend it is clean.
 */
function redactConfig(relative, buffer) {
  const text = buffer.toString('utf8');
  if (/\.json$/i.test(relative)) {
    const result = redactJsonText(text);
    if (!result) return { status: 'opaque', removed: [] };
    return result.removed.length ? { status: 'redacted', ...result } : { status: 'unchanged', text, removed: [] };
  }
  if (!/\.(yml|yaml)$/i.test(relative)) return { status: 'unchanged', text, removed: [] };
  const result = redactLineText(text);
  return result.removed.length ? { status: 'redacted', ...result } : { status: 'unchanged', text, removed: [] };
}

/** Cheap hint that a text blob assigns something that looks like a secret. */
function looksLikeSecretAssignment(text) {
  if (typeof text !== 'string' || text.length > 8 * 1024 * 1024) return false;
  JSON_SECRET_HINT.lastIndex = 0;
  let match;
  while ((match = JSON_SECRET_HINT.exec(text)) !== null) {
    if (isSecretKey(match[1])) return true;
  }
  for (const line of text.split('\n')) {
    const m = line.match(YAML_KEY_LINE);
    if (m && isSecretKey(m[2].replace(/^["']|["']$/g, '')) && /[^\s"']/.test(m[4])) return true;
  }
  return false;
}

module.exports = {
  CREDENTIAL_FILES,
  isCredentialFile,
  isSecretKey,
  isRewritableConfig,
  redactConfig,
  redactJsonText,
  redactLineText,
  looksLikeSecretAssignment,
};
