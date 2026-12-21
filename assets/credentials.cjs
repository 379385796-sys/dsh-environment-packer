'use strict';
// Credential handling for v0.7.7+ (v0.8.0 adds .bak copy handling, path-style
// field matching and value-aware scoped-package-key exemptions).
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

/** Config files are often copied beside themselves as `cordis.patch.yml.bak-<stamp>`.
 * Treat those backups as configuration too, so a historical copy cannot smuggle
 * an API key past redaction or whole-file exclusion. */
function configBaseName(name) {
  let base = String(name);
  for (let i = 0; i < 4; i += 1) {
    const next = base.replace(/\.bak(?:[-.][^/]*)?$/i, '');
    if (next === base) break;
    base = next;
  }
  return base;
}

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

// A scoped npm package name, as used for dependency keys in lockfiles
// (`'@tokenizer/token': 0.3.0`). Package-shaped keys are NOT exempt by their
// value's appearance: they are only treated as dependency identities inside a
// confirmed lockfile or a package.json dependency map, and a scalar value must
// then still look like a dependency spec/version.
const SCOPED_PACKAGE_KEY = /^@[A-Za-z0-9][A-Za-z0-9._-]{0,63}\/[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const LOCKFILE_NAMES = new Set(['pnpm-lock.yaml', 'pnpm-lock.yml', 'package-lock.json', 'npm-shrinkwrap.json']);
const DEPENDENCY_MAP_KEYS = new Set(['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies', 'overrides', 'resolutions']);
const DEPENDENCY_TAG = /^(?:latest|next|beta|alpha|rc|canary|stable)$/i;

function isPackageKey(name) {
  return typeof name === 'string' && SCOPED_PACKAGE_KEY.test(name);
}

function isLockfilePath(relative) {
  if (typeof relative !== 'string') return false;
  const base = configBaseName(relative.replace(/\\/g, '/').split('/').pop()).toLowerCase();
  return LOCKFILE_NAMES.has(base);
}

function isPackageJsonPath(relative) {
  if (typeof relative !== 'string') return false;
  const base = configBaseName(relative.replace(/\\/g, '/').split('/').pop()).toLowerCase();
  return base === 'package.json';
}

/** Remove a trailing YAML/JSON `# comment` outside quotes. */
function stripTrailingComment(value) {
  const text = String(value);
  let quote = null;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === quote) {
        if (quote === "'" && text[i + 1] === "'") { i += 1; continue; }
        if (quote === '"' && text[i - 1] === '\\') continue;
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === '#' && (i === 0 || /\s/.test(text[i - 1]))) return text.slice(0, i).trim();
  }
  return text.trim();
}

/** A dependency version/spec/range as found in package.json or lockfiles.
 * This is an allowlist for dependency fields, not a secret detector. */
function looksLikeDependencySpec(value) {
  if (typeof value !== 'string') return false;
  const uncommented = stripTrailingComment(value);
  if (!uncommented) return false;
  const v = stripQuotes(uncommented).trim();
  if (!v) return false;
  if (DEPENDENCY_TAG.test(v)) return true;
  if (/^(?:workspace|link|file|portal|patch|npm|jsr|github|gitlab|bitbucket|git\+https?|git\+ssh|https?):\S+$/i.test(v)) return true;
  if (/^[A-Za-z0-9][A-Za-z0-9._-]*\/[A-Za-z0-9._-]+(?:#.*)?$/.test(v)) return true;
  if (/^(?:[~^]|>=?|<=?|=)?\s*v?\d+(?:\.\d+){0,3}(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?(?:\([^)]*\))?(?:\s+(?:[~^]|>=?|<=?|=)?\s*v?\d+(?:\.\d+){0,3}(?:-[0-9A-Za-z.-]+)?(?:\([^)]*\))?)*$/.test(v)) return true;
  if (/^(?:[xX*]|\d+(?:\.(?:\d+|[xX*])){0,2})$/.test(v)) return true;
  return false;
}

function keySegmentIsSecret(segment) {
  const normalized = normalizeKey(segment);
  if (!normalized) return false;
  if (EXACT_SECRET_KEYS.has(normalized)) return true;
  return SUFFIX_SECRET.test(normalized);
}

function isSecretKey(name) {
  if (typeof name !== 'string' || !name) return false;
  // Package/path keys are never blanket-exempt: a path-style credential field
  // (`auth/token`, `env/OPENAI_API_KEY`, `providers/openai/apiKey`) is still a
  // secret field. Scoped package keys (`@scope/name`) return true here and are
  // resolved by context in isSecretField().
  const segments = name.split(/[\\/]+/).filter(Boolean);
  if (!segments.length) return false;
  if (segments.length > 1) return segments.some(keySegmentIsSecret);
  return keySegmentIsSecret(name);
}

/** Whether a key/value pair is a credential field.
 * `context.allowPackageKey === true` is set only by the redactor for a
 * confirmed lockfile or package.json dependency map. */
function isSecretField(name, value, context = {}) {
  if (!isSecretKey(name)) return false;
  if (isPackageKey(name)) {
    if (context.allowPackageKey !== true) return true;
    return typeof value === 'string' ? !looksLikeDependencySpec(value) : false;
  }
  return true;
}

function isCredentialFile(relative) {
  if (typeof relative !== 'string') return false;
  const normalized = relative.replace(/\\/g, '/');
  const rawBase = normalized.split('/').pop().toLowerCase();
  // A backup copy such as `.credentials.yaml.bak` or `.credentials.yaml.bak-20261114`
  // is still a credential store; evaluate the original config name, not only the
  // suffixed file name.
  const base = configBaseName(rawBase);
  const backupCopy = base !== rawBase;
  if (NOT_CREDENTIAL_FILES.has(rawBase) || NOT_CREDENTIAL_FILES.has(base)) return false;
  // Exact credential stores stay excluded everywhere, including inside a
  // package directory (.env, private keys, .credentials.*, auth.json, ...).
  if (CREDENTIAL_FILES.has(base)) return true;
  if (base.startsWith('.env')) return true;
  // A `.bak` copy of an extensionless name (`secret.bak`) is generic user data:
  // keep it rather than guessing from a keyword in a bare file name.
  if (backupCopy && !(base.lastIndexOf('.') > 0)) return false;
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
  if (typeof relative !== 'string') return false;
  const normalized = relative.replace(/\\/g, '/');
  const base = configBaseName(normalized.split('/').pop());
  if (!TEXT_CONFIG.test(base)) return false;
  return !normalized.split('/').some(part => part.toLowerCase() === 'node_modules');
}

/** Whether a path is a YAML configuration, including .bak copies. */
function isYamlConfigPath(relative) {
  if (typeof relative !== 'string') return false;
  const base = configBaseName(relative.replace(/\\/g, '/').split('/').pop());
  return /\.(yml|yaml)$/i.test(base);
}

/** Whether a file can be inspected/rewritten by the redactor in memory. */
function isRewritableConfig(relative, bytes) {
  if (!isConfigPath(relative)) return false;
  return typeof bytes === 'number' ? bytes <= MAX_REDACT_BYTES : true;
}

const JSON_SECRET_HINT = /"([A-Za-z0-9_.@/\\-]{1,64})"\s*:\s*"((?:[^"\\]|\\.){8,})"/g;

/**
 * Redact a JSON document without changing any non-secret value.
 * `context` carries file-level dependency context (`lockfile` / `packageJson`).
 * Returns `{text, removed}` or `null` when the document cannot be parsed.
 */
function redactJsonText(text, context = {}) {
  let value;
  try { value = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { return null; }
  const lockfile = context.lockfile === true;
  const packageJson = context.packageJson === true;
  const removed = [];
  const walk = (node, trail, dependencyContext) => {
    if (Array.isArray(node)) { node.forEach((item, index) => walk(item, `${trail}[${index}]`, dependencyContext)); return; }
    if (!node || typeof node !== 'object') return;
    for (const [key, inner] of Object.entries(node)) {
      const where = trail ? `${trail}.${key}` : key;
      const allowPackageKey = lockfile || (packageJson && dependencyContext);
      const nextDependencyContext = lockfile || (packageJson && (dependencyContext || DEPENDENCY_MAP_KEYS.has(key)));
      // Only string values are secrets. Numbers and booleans under a
      // token-ish key are counters (`{token: 1234}` usage rows), and blanking
      // them would corrupt data rather than protect a credential.
      if (isSecretField(key, inner, { allowPackageKey }) && typeof inner === 'string' && inner.length > 0) {
        node[key] = '';
        removed.push(where);
      } else walk(inner, where, nextDependencyContext);
    }
  };
  walk(value, '', false);
  return { text: `${JSON.stringify(value, null, 2)}\n`, removed };
}

// Quoted keys (`"apiKey": "..."`) and unquoted keys are both supported.
const YAML_KEY_LINE = /^(\s*(?:-\s+)?)((?:[A-Za-z0-9_.$@/\\-]{1,80})|(?:"[^"]{1,80}")|(?:'[^']{1,80}'))(\s*:\s*)(.*)$/;
// A flow-mapping entry such as `{ token: "abc", model: "x" }`.
const FLOW_SECRET_ENTRY = /([{,]\s*)(["']?)([A-Za-z0-9_.$@/\\-]{1,80})\2(\s*:\s*)("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^,}\]]+)/g;

function stripQuotes(value) {
  return String(value).replace(/^["']|["']$/g, '');
}

function redactFlowInLine(line, removed, context = {}) {
  let changed = false;
  const allowPackageKey = context.lockfile === true;
  const text = line.replace(FLOW_SECRET_ENTRY, (full, lead, quote, key, colon, rawValue) => {
    const inner = stripQuotes(rawValue).trim();
    if (!inner || !isSecretField(key, inner, { allowPackageKey })) return full;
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
 *
 * Scoped package-shaped keys are only exempt inside a confirmed lockfile
 * (`context.lockfile`) and only when their scalar value is a dependency
 * spec/version or their value is a nested dependency mapping.
 */
function redactLineText(text, context = {}) {
  const lockfile = context.lockfile === true;
  const lines = text.split(/\r?\n/);
  const removed = [];
  for (let i = 0; i < lines.length; i++) {
    const match = lines[i].match(YAML_KEY_LINE);
    if (match) {
      const [, lead, key, colon, rest] = match;
      const bareKey = stripQuotes(key);
      const packageKey = isPackageKey(bareKey);
      const trimmed = rest.trim();
      if (isSecretKey(bareKey)) {
        if (packageKey && lockfile) {
          // A lockfile dependency mapping (`'@scope/pkg':` followed by
          // specifier/version lines) or a dependency scalar (`'@scope/pkg': '0.3.0'`)
          // is preserved. A block scalar or a non-spec scalar (for example a
          // password disguised under a package-shaped key) is redacted below.
          if (!trimmed) continue;
          if (!trimmed.startsWith('|') && !trimmed.startsWith('>') && looksLikeDependencySpec(trimmed)) continue;
        }
        if (!trimmed) {
          // Any other secret key followed by an indented block owns that body:
          // drop it. (A package-shaped key outside a lockfile is a secret key.)
          const indent = lead.length;
          let j = i + 1;
          while (j < lines.length && (lines[j].trim() === '' || (lines[j].match(/^\s*/)?.[0].length ?? 0) > indent)) j++;
          lines.splice(i + 1, j - i - 1);
          lines[i] = `${lead}${key}${colon}""`;
          removed.push(key);
          continue;
        }
        if (trimmed === '""' || trimmed === "''") continue;
        if (trimmed.startsWith('|') || trimmed.startsWith('>')) {
          const indent = lead.length;
          let j = i + 1;
          while (j < lines.length && (lines[j].trim() === '' || (lines[j].match(/^\s*/)?.[0].length ?? 0) > indent)) j++;
          if (j === i + 1) continue;
          lines.splice(i + 1, j - i - 1);
        }
        lines[i] = `${lead}${key}${colon}""`;
        removed.push(key);
        continue;
      }
    }
    const flow = redactFlowInLine(lines[i], removed, context);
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
  const base = configBaseName(String(relative).replace(/\\/g, '/').split('/').pop());
  const context = { lockfile: isLockfilePath(relative), packageJson: isPackageJsonPath(relative) };
  if (/\.json$/i.test(base)) {
    const result = redactJsonText(text, context);
    if (!result) return { status: 'opaque', removed: [] };
    return result.removed.length ? { status: 'redacted', ...result } : { status: 'unchanged', text, removed: [] };
  }
  if (!/\.(yml|yaml)$/i.test(base)) return { status: 'unchanged', text, removed: [] };
  const result = redactLineText(text, context);
  if (result.removed.length) return { status: 'redacted', ...result };
  if (looksLikeSecretAssignment(text, context)) return { status: 'opaque', removed: [] };
  return { status: 'unchanged', text, removed: [] };
}

/** Cheap hint that a text blob assigns something that looks like a secret. */
function looksLikeSecretAssignment(text, context = {}) {
  if (typeof text !== 'string' || text.length > 8 * 1024 * 1024) return false;
  const lockfile = context.lockfile === true;
  JSON_SECRET_HINT.lastIndex = 0;
  let match;
  while ((match = JSON_SECRET_HINT.exec(text)) !== null) {
    if (isSecretField(match[1], match[2], { allowPackageKey: lockfile })) return true;
  }
  for (const line of text.split('\n')) {
    const m = line.match(YAML_KEY_LINE);
    if (m && /[^\s"']/.test(m[4])) {
      const key = stripQuotes(m[2]);
      if (isSecretField(key, stripQuotes(m[4].trim()), { allowPackageKey: lockfile && isPackageKey(key) })) return true;
    }
    FLOW_SECRET_ENTRY.lastIndex = 0;
    let fm;
    while ((fm = FLOW_SECRET_ENTRY.exec(line)) !== null) {
      const value = stripQuotes(fm[5]).trim();
      if (value !== '' && isSecretField(fm[3], value, { allowPackageKey: lockfile })) return true;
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
  // Keep newlines out of the trailing whitespace so the next YAML key starts at
  // a fresh match boundary (`\s*` used to swallow the indent and skip it).
  const keyRe = /(?:^|[{,\s])["']?([A-Za-z0-9_.$@/\\-]{1,80})["']?[ \t]*:[ \t]*/g;
  const dependencyFile = isLockfilePath(filePath) || isPackageJsonPath(filePath);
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
        const key = match[1];
        if (!isSecretKey(key)) continue;
        const packageKey = isPackageKey(key);
        const lockDependency = packageKey && dependencyFile;
        const next = text[keyRe.lastIndex];
        if (next === undefined) continue; // value may continue in the next chunk
        if (next === '"' || next === "'") {
          let end = keyRe.lastIndex + 1;
          while (end < text.length && text[end] !== next && text[end] !== '\n') end += 1;
          if (end >= text.length || text[end] !== next) {
            // The quoted value runs past this chunk. A package-shaped key needs
            // its value to decide, so stay conservative and report a potential
            // secret rather than miss one split across chunks.
            if (packageKey) return true;
            continue;
          }
          const raw = text.slice(keyRe.lastIndex + 1, end);
          if (raw === '') continue; // empty string
          if (isSecretField(key, raw, { allowPackageKey: lockDependency })) return true;
          continue;
        }
        if (lockDependency) {
          // Lockfile package keys: a block scalar is treated as a secret; a
          // nested mapping/sequence or a dependency-spec scalar is preserved.
          if (next === '|' || next === '>') return true;
          if (next === '{' || next === '[' || next === '}' || next === ',' || next === '\r' || next === '\n') continue;
          const rest = text.slice(keyRe.lastIndex);
          const stop = rest.search(/[\r\n,}]/);
          const raw = (stop >= 0 ? rest.slice(0, stop) : rest).trim();
          if (looksLikeDependencySpec(raw)) continue;
          return true;
        }
        // A generic secret key whose value starts on the next line is a YAML
        // block body / pretty JSON value: redaction would remove it, so the
        // streaming scan must flag it (a lockfile package mapping is handled
        // above and preserved).
        if (next === '\r' || next === '\n') return true;
        if (next === '{' || next === '[' || next === '}' || next === ',') continue;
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
  configBaseName,
  isCredentialFile,
  isConfigPath,
  isYamlConfigPath,
  isLockfilePath,
  isPackageJsonPath,
  isPackageKey,
  isSecretKey,
  isSecretField,
  looksLikeDependencySpec,
  isRewritableConfig,
  redactConfig,
  redactJsonText,
  redactLineText,
  looksLikeSecretAssignment,
  fileMayContainSecret,
};
