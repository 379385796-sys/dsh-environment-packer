/**
 * Small SemVer comparator used only to preflight plugin DSH compatibility
 * against a target runtime. It follows node-semver's comparison order with
 * `includePrerelease: true`, which is what DSH 0.3.0 uses for `engines.dsh`
 * and DSH peer ranges.
 *
 * Supported range grammar is the subset that appears in plugin manifests:
 * exact versions, comparators (`>`, `>=`, `<`, `<=`, `=`), caret, tilde,
 * hyphen ranges, `x`/`*` wildcards, and `||` alternatives. Build metadata is
 * ignored for precedence, as SemVer requires.
 */

const VERSION = /^[v=\s]*(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;
const PARTIAL = /^[v=\s]*(\d+|[xX*])(?:\.(\d+|[xX*]))?(?:\.(\d+|[xX*]))?(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

function parsePrerelease(text) {
  if (!text) return [];
  return text.split('.').map(part => (/^\d+$/.test(part) ? Number(part) : part));
}

export function parseVersion(value) {
  if (typeof value !== 'string') return null;
  const m = value.trim().match(VERSION);
  if (!m) return null;
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]), prerelease: parsePrerelease(m[4]) };
}

function compareIdentifiers(a, b) {
  const an = typeof a === 'number', bn = typeof b === 'number';
  if (an && bn) return a === b ? 0 : a < b ? -1 : 1;
  if (an) return -1;
  if (bn) return 1;
  return a === b ? 0 : a < b ? -1 : 1;
}

export function compareVersions(a, b) {
  const av = typeof a === 'string' ? parseVersion(a) : a;
  const bv = typeof b === 'string' ? parseVersion(b) : b;
  if (!av || !bv) throw new Error('INVALID_SEMVER');
  for (const key of ['major', 'minor', 'patch']) {
    if (av[key] !== bv[key]) return av[key] < bv[key] ? -1 : 1;
  }
  const ap = av.prerelease, bp = bv.prerelease;
  if (!ap.length && !bp.length) return 0;
  if (!ap.length) return 1;
  if (!bp.length) return -1;
  for (let i = 0; i < Math.max(ap.length, bp.length); i++) {
    if (i >= ap.length) return -1;
    if (i >= bp.length) return 1;
    const c = compareIdentifiers(ap[i], bp[i]);
    if (c) return c;
  }
  return 0;
}

/** Parse a possibly partial version into concrete lower/upper bounds. */
function parsePartial(text) {
  const m = String(text).trim().match(PARTIAL);
  if (!m) return null;
  const isWild = part => part === undefined || part === '' || /^[xX*]$/.test(part);
  const major = isWild(m[1]) ? null : Number(m[1]);
  const minor = major === null || isWild(m[2]) ? null : Number(m[2]);
  const patch = minor === null || isWild(m[3]) ? null : Number(m[3]);
  const prerelease = patch === null ? [] : parsePrerelease(m[4]);
  return { major, minor, patch, prerelease };
}

function build(major, minor, patch, prerelease = []) {
  return `${major}.${minor}.${patch}${prerelease.length ? '-' + prerelease.join('.') : ''}`;
}

function comparator(op, version) {
  const parsed = parseVersion(version);
  if (!parsed) throw new Error('INVALID_SEMVER_RANGE');
  return { op, version: parsed };
}

function testComparator(cmp, version) {
  const c = compareVersions(version, cmp.version);
  switch (cmp.op) {
    case '>': return c > 0;
    case '>=': return c >= 0;
    case '<': return c < 0;
    case '<=': return c <= 0;
    case '=': return c === 0;
    default: return false;
  }
}

function expandToken(token) {
  // A hyphen range may arrive as three tokens (`a`, `-`, `b`); handled by caller.
  if (token === '*' || token === 'x' || token === 'X') return [];
  const m = token.match(/^(>=|<=|>|<|=|\^|~)?\s*(.+)$/);
  if (!m) return null;
  const op = m[1] || '';
  let raw = m[2].trim();
  const p = parsePartial(raw);
  if (!p) return null;
  if (p.major === null) return [];
  if (p.minor === null) {
    // `1`, `1.x`, `^1`, `~1` — include the prerelease floor (`-0`) the way
    // node-semver does under includePrerelease.
    const lower = build(p.major, 0, 0, [0]);
    const upper = build(p.major + 1, 0, 0, [0]);
    if (op === '^' || op === '~' || op === '' || op === '=') return [comparator('>=', lower), comparator('<', upper)];
    if (op === '>=') return [comparator('>=', lower)];
    if (op === '<') return [comparator('<', lower)];
    if (op === '<=') return [comparator('<', upper)];
    if (op === '>') return [comparator('>=', upper)];
    return [comparator(op, lower)];
  }
  if (p.patch === null) {
    // `1.2`, `1.2.x`, `^1.2`, `~1.2`
    const lower = build(p.major, p.minor, 0, [0]);
    let upper;
    if (op === '^') upper = p.major > 0 ? build(p.major + 1, 0, 0, [0]) : build(0, p.minor + 1, 0, [0]);
    else upper = build(p.major, p.minor + 1, 0, [0]);
    if (op === '^' || op === '~' || op === '' || op === '=') return [comparator('>=', lower), comparator('<', upper)];
    if (op === '>=') return [comparator('>=', lower)];
    if (op === '<') return [comparator('<', lower)];
    if (op === '<=') return [comparator('<', upper)];
    if (op === '>') return [comparator('>=', upper)];
    return [comparator(op, lower)];
  }
  const full = build(p.major, p.minor, p.patch, p.prerelease);
  if (op === '^') {
    let upper;
    if (p.major > 0) upper = build(p.major + 1, 0, 0, [0]);
    else if (p.minor > 0) upper = build(0, p.minor + 1, 0, [0]);
    else upper = build(0, 0, p.patch + 1, [0]);
    return [comparator('>=', full), comparator('<', upper)];
  }
  if (op === '~') {
    return [comparator('>=', full), comparator('<', build(p.major, p.minor + 1, 0, [0]))];
  }
  if (op === '' || op === '=') return [comparator('=', full)];
  return [comparator(op, full)];
}

function parseRangeSet(text) {
  let source = text.trim();
  if (!source) return [];
  // Normalize spaces after operators; keep hyphen-range operator spaces.
  source = source.replace(/(>=|<=|>|<|=|\^|~)\s+/g, '$1');
  const raw = source.split(/\s+/).filter(Boolean);
  const comparators = [];
  for (let i = 0; i < raw.length; i++) {
    if (i + 2 < raw.length && raw[i + 1] === '-') {
      const from = parsePartial(raw[i]), to = parsePartial(raw[i + 2]);
      if (!from || !to || from.major === null || to.major === null) throw new Error('INVALID_SEMVER_RANGE');
      const low = build(from.major, from.minor ?? 0, from.patch ?? 0, from.patch === null ? [0] : from.prerelease);
      let high;
      if (to.minor === null) high = build(to.major + 1, 0, 0, [0]);
      else if (to.patch === null) high = build(to.major, to.minor + 1, 0, [0]);
      else high = build(to.major, to.minor, to.patch, to.prerelease);
      comparators.push(comparator('>=', low));
      comparators.push(comparator(to.patch === null ? '<' : '<=', to.patch === null ? high : build(to.major, to.minor, to.patch, to.prerelease)));
      if (to.patch === null) comparators[comparators.length - 1] = comparator('<', high);
      i += 2;
      continue;
    }
    const expanded = expandToken(raw[i]);
    if (!expanded) throw new Error('INVALID_SEMVER_RANGE');
    comparators.push(...expanded);
  }
  return comparators;
}

function rangeSets(range) {
  if (typeof range !== 'string' || !range.trim()) return null;
  // node-semver treats an empty alternative such as `>=1 ||` as a wildcard
  // alternative; an entirely empty range is rejected by DSH before satisfies.
  return range.split('||').map(part => (part.trim() === '' ? '*' : part));
}

export function validRange(range) {
  const sets = rangeSets(range);
  if (!sets) return false;
  try {
    for (const set of sets) parseRangeSet(set);
    return true;
  } catch { return false; }
}

export function satisfies(version, range) {
  const parsed = parseVersion(version);
  if (!parsed) return false;
  const sets = rangeSets(range);
  if (!sets) return false;
  try {
    for (const set of sets) {
      const comparators = parseRangeSet(set);
      if (comparators.every(cmp => testComparator(cmp, parsed))) return true;
    }
    return false;
  } catch { return false; }
}
