'use strict';
// Credential handling for v0.7.7.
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

const fs = require('node:fs');

/** File names that are credentials by definition, anywhere in the tree. */
const CREDENTIAL_FILES = new Set([
  '.credentials.yaml', '.credentials.yml', '.credentials.json',
  '.env', '.env.local', '.env.development', '.env.production', '.env.test',
  'auth.json', 'cookies', 'cookies.txt', 'id_rsa', 'id_ed25519', 'id_ecdsa',
  'credentials.json', 'secrets.json', '.netrc', '_netrc',
]);

/** Extensions whose content is program code, documentation, media or opaque
 * data rather than a credential store. A file named `token.mjs` or
 * `webdav-secret.js` is an implementation file, and a memory document named
 * `...-cookie-...md` is user data — matching a keyword in those names must
 * never erase them from the environment backup. */
const NON_CREDENTIAL_EXTENSIONS = /\.(?:js|cjs|mjs|jsx|ts|tsx|mts|cts|css|scss|less|sass|html?|xhtml|vue|svelte|map|md|markdown|mdx|rst|adoc|py|pyc|pyo|rb|go|rs|java|class|jar|kt|kts|cs|vb|sh|bash|zsh|fish|ps1|psm1|psd1|bat|cmd|lua|php|pl|pm|r|swift|dart|scala|clj|ex|exs|erl|hs|ml|fs|fsx|sql|wasm|node|dll|exe|so|dylib|png|jpe?g|gif|webp|svg|ico|bmp|tiff?|woff2?|ttf|otf|eot|mp3|wav|flac|ogg|m4a|mp4|mov|avi|mkv|webm|pdf|zip|tgz|gz|bz2|xz|7z|rar|zst|zstd|log|lock|db|db3|sqlite3?|db-wal|db-shm|bin|dat|bak|canvas|jsonl)$/i;

/** Extensions capable of holding a named credential store or configuration.
 * Keyword matching is limited to these (or extensionless files) so a filename
 * such as `token.mjs` or `readme-secret.md` cannot be misclassified as a store. */
const CONFIG_DATA_EXTENSIONS = /\.(?:json|jsonc|json5|ya?ml|toml|ini|conf|cfg|txt|properties|env|key|pem|p12|pfx|jks|keystore|xml)$/i;

/** Above this size a configuration file is not parsed/rewritten in memory:
 * if a streaming scan finds a secret assignment it is excluded; otherwise it
 * is copied unchanged and explicitly recorded as opaque. */
const MAX_REDACT_BYTES = 64 * 1024 * 1024;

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

/** Key/certificate stores inside node_modules are hidden by keyword-free
 * extension rules: private key material is a credential even when bundled in a
 * package. Public certificates (public/cert/ca/chain/root prefixed names) are
 * ordinary data and stay. */
const KEY_STORE_EXTENSION = /\.(?:pem|key|p12|pfx|jks|keystore)$/i;
const PUBLIC_KEY_FILE = /^(?:public|pub|cert|certificate|ca|chain|root)([._-]|$)/i;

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
  const normalized = relative.replace(/\\/g, '/');
  const base = normalized.split('/').pop().toLowerCase();
  if (NOT_CREDENTIAL_FILES.has(base)) return false;
  // Exact credential stores stay excluded everywhere, including inside a
  // package directory (.env, private keys, .credentials.*, auth.json, ...).
  if (CREDENTIAL_FILES.has(base)) return true;
  if (base.startsWith('.env')) return true;
  if (/(^|[._-])env(\.|$)/.test(base) && /\.(json|ya?ml|txt|ini|conf)$/.test(base) && !base.startsWith('.env')) {
    // `environment.json` style names are ordinary data; only `.env*` and
    // `*.env` are treated as credential files.
    return base.endsWith('.env');
  }
  // Installed plugin code and its bundled assets are program files, never a
  // user credential store by keyword: `assets/credentials.cjs`,
  // `lib/webdav-secret.js`, `markdown-it/lib/token.mjs` and
  // `puppeteer-core/.../cookies.js` are code that plugins import at runtime.
  // Excluding them by keyword broke imports after a real restore. Exact
  // credential stores above still apply, and private key material shipped
  // inside a package is still excluded as a real secret (public certificates
  // such as public.pem/ca.pem/cert.pem are kept). Field redaction still applies.
  const inNodeModules = normalized.split('/').some(part => part.toLowerCase() === 'node_modules');
  if (inNodeModules) {
    if (KEY_STORE_EXTENSION.test(base) && !PUBLIC_KEY_FILE.test(base)) return true;
    return false;
  }
  // Program code, documentation, media and binary data are never credential
  // stores by keyword. This protects memory documents and runtime modules
  // whose names happen to contain `token`, `secret`, `cookie` or `credentials`.
  if (NON_CREDENTIAL_EXTENSIONS.test(base)) return false;
  // Keyword matching applies only to configuration/data extensions or files
  // with no extension (a dotfile such as `.token` counts as extensionless).
  const lastDot = base.lastIndexOf('.');
  const hasExtension = lastDot > 0;
  if (hasExtension && !CONFIG_DATA_EXTENSIONS.test(base)) return false;
  return CREDENTIAL_PATTERN.test(base);
}

/** Whether a path is a text configuration the redactor may inspect. */
function isConfigPath(relative) {
  if (typeof relative !== 'string' || !TEXT_CONFIG.test(relative)) return false;
  return !relative.replace(/\\/g, '/').split('/').some(part => part.toLowerCase() === 'node_modules');
}

/** Whether a file can be inspected/rewritten by the redactor in memory. */
function isRewritableConfig(relative, bytes) {
  if (!isConfigPath(relative)) return false;
  return typeof bytes === 'number' ? bytes <= MAX_REDACT_BYTES : true;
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

// Quoted keys (`"apiKey": "..."`) and unquoted keys are both supported.
const YAML_KEY_LINE = /^(\s*(?:-\s+)?)((?:[A-Za-z0-9_.$/-]{1,80})|(?:"[^"]{1,80}")|(?:'[^']{1,80}'))(\s*:\s*)(.*)$/;
// A flow-mapping entry such as `{ token: "abc", model: "x" }`.
const FLOW_SECRET_ENTRY = /([{,]\s*)(["']?)([A-Za-z0-9_.$/-]{1,80})\2(\s*:\s*)("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^,}\]]+)/g;

function stripQuotes(value) {
  return String(value).replace(/^["']|["']$/g, '');
}

function redactFlowInLine(line, removed) {
  let changed = false;
  const text = line.replace(FLOW_SECRET_ENTRY, (full, lead, quote, key, colon, rawValue) => {
    if (!isSecretKey(key)) return full;
    const inner = stripQuotes(rawValue).trim();
    if (!inner) return full;
    changed = true;
    removed.push(key);
    return `${lead}${quote}${key}${quote}${colon}""`;
  });
  return { text, changed };
}

/**
 * Redact secret values in a line-oriented YAML/INI-ish document.
 *
 * Only the value on a matched `key: value` line (or flow mapping entry) is
 * replaced, so comments, ordering, anchors and the rest of the file stay
 * byte-identical. A block scalar under a secret key is removed entirely,
 * because its body is the value.
 */
function redactLineText(text) {
  const lines = text.split(/\r?\n/);
  const removed = [];
  for (let i = 0; i < lines.length; i++) {
    const match = lines[i].match(YAML_KEY_LINE);
    if (match) {
      const [, lead, key, colon, rest] = match;
      if (isSecretKey(stripQuotes(key))) {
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
        continue;
      }
    }
    const flow = redactFlowInLine(lines[i], removed);
    if (flow.changed) lines[i] = flow.text;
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
  if (result.removed.length) return { status: 'redacted', ...result };
  if (looksLikeSecretAssignment(text)) return { status: 'opaque', removed: [] };
  return { status: 'unchanged', text, removed: [] };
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
    if (m && isSecretKey(stripQuotes(m[2])) && /[^\s"']/.test(m[4])) return true;
    FLOW_SECRET_ENTRY.lastIndex = 0;
    let fm;
    while ((fm = FLOW_SECRET_ENTRY.exec(line)) !== null) {
      if (isSecretKey(fm[3]) && stripQuotes(fm[5]).trim() !== '') return true;
    }
  }
  return false;
}

/**
 * Streaming secret-assignment scan for oversize configuration files. Returns
 * true when the file appears to assign a non-empty secret value; the caller
 * must then exclude the file rather than copy a potential credential.
 */
function fileMayContainSecret(filePath) {
  const keyRe = /(?:^|[{,\s])["']?([A-Za-z0-9_.$/-]{1,80})["']?\s*:\s*/g;
  const fd = fs.openSync(filePath, 'r');
  try {
    const chunk = Buffer.allocUnsafe(1024 * 1024);
    let carry = '', position = 0;
    for (;;) {
      const n = fs.readSync(fd, chunk, 0, chunk.length, position);
      if (!n) break;
      position += n;
      const text = carry + chunk.subarray(0, n).toString('latin1');
      keyRe.lastIndex = 0;
      let match;
      while ((match = keyRe.exec(text)) !== null) {
        if (!isSecretKey(match[1])) continue;
        const next = text[keyRe.lastIndex];
        if (next === undefined) continue; // value may continue in the next chunk
        if (next === '"' || next === "'") {
          if (text[keyRe.lastIndex + 1] === next) continue; // empty string
          return true;
        }
        if (next === '{' || next === '[' || next === '}' || next === ',' || next === '\r' || next === '\n') continue;
        return true; // non-empty unquoted scalar or block indicator
      }
      carry = text.slice(-256);
    }
    return false;
  } finally {
    fs.closeSync(fd);
  }
}

module.exports = {
  CREDENTIAL_FILES,
  MAX_REDACT_BYTES,
  isCredentialFile,
  isConfigPath,
  isSecretKey,
  isRewritableConfig,
  redactConfig,
  redactJsonText,
  redactLineText,
  looksLikeSecretAssignment,
  fileMayContainSecret,
};
