// Declaration-level plugin compatibility for backup-time facts.
//
// The range evaluator is vendored node-semver (MIT, see vendor/semver.LICENSE),
// evaluated with `includePrerelease: true` and `engines.dsh`-first precedence —
// exactly the rules DSH 0.3's own plugin manager uses
// (`@deepseek-ai/dsh-app-boot` evaluatePluginCompatibility). Packer never
// installs, loads or executes a plugin; it only records whether the plugin's
// declared ranges accept the source DSH version, plus the raw declarations so a
// restoring Agent can re-evaluate a different target DSH version.

import semver from '../vendor/semver.mjs';

export function compareVersions(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') throw new Error('INVALID_VERSION');
  if (semver.valid(a) === null || semver.valid(b) === null) throw new Error('INVALID_VERSION');
  return semver.compare(a, b);
}

/**
 * Evaluate a range against a version with the same semantics as DSH:
 * npm semver, prereleases included in ranges.
 * Returns true/false, or null when the version or range cannot be parsed
 * (the caller decides how to treat an invalid declaration).
 */
export function satisfiesRange(version, range) {
  if (typeof version !== 'string' || semver.valid(version) === null) return null;
  if (typeof range !== 'string' || range.trim() === '' || semver.validRange(range) === null) return null;
  return semver.satisfies(version, range, { includePrerelease: true });
}

const DSH_PEER = name => name === '@deepseek-ai/dsh' || name.startsWith('@deepseek-ai/dsh-');
const WORKSPACE_RANGES = new Set(['workspace:^', 'workspace:~', 'workspace:*']);

function dshPeersOf(peerDependencies) {
  if (!peerDependencies || typeof peerDependencies !== 'object' || Array.isArray(peerDependencies)) return [];
  return Object.entries(peerDependencies).filter(([name]) => DSH_PEER(name));
}

function evaluatePeer(targetDshVersion, name, range) {
  if (typeof range !== 'string') {
    return { kind: `peer ${name}`, range: range ?? null, satisfies: null, detail: 'range is not a string' };
  }
  const effective = WORKSPACE_RANGES.has(range) ? targetDshVersion : range;
  const ok = satisfiesRange(targetDshVersion, effective);
  return {
    kind: `peer ${name}`,
    range,
    satisfies: ok,
    ...(ok === null ? { detail: 'range is empty or not a valid semver range' } : {}),
  };
}

/**
 * Declaration-level compatibility of a plugin with a DSH version.
 *
 * Mirrors DSH 0.3's evaluator:
 *   - an own `engines.dsh` decides alone; `@deepseek-ai/dsh*` peer ranges are
 *     then informational only (DSH ignores them when engines.dsh exists);
 *   - otherwise every `@deepseek-ai/dsh` / `@deepseek-ai/dsh-*` peer range must
 *     accept the runtime version; `workspace:^/~/*` means the runtime itself;
 *   - invalid or empty ranges are unmet (incompatible), never "unknown";
 *   - prereleases participate in ranges (includePrerelease: true).
 *
 * Runtime API incompatibilities cannot be proven from package metadata; the
 * verdict is explicitly scoped to these declarations.
 */
export function evaluatePluginCompatibility({ enginesDsh, enginesDshPresent = enginesDsh !== undefined && enginesDsh !== null, peerDependencies = {}, targetDshVersion = null } = {}) {
  const checks = [];
  if (!targetDshVersion || typeof targetDshVersion !== 'string' || semver.valid(targetDshVersion) === null) {
    return {
      testedAgainst: null,
      scope: 'declaration-only',
      verdict: 'unknown',
      evidence: 'source DSH version is missing or not a valid semantic version; evaluate engines.dsh / DSH peer ranges against the target version',
      checks,
    };
  }
  const peers = dshPeersOf(peerDependencies);
  const hasEngines = enginesDshPresent === true;

  if (hasEngines) {
    if (typeof enginesDsh !== 'string') {
      checks.push({ kind: 'engines.dsh', range: enginesDsh ?? null, satisfies: null, detail: 'engines.dsh is not a string' });
      return { testedAgainst: targetDshVersion, scope: 'declaration-only', verdict: 'unknown', evidence: 'engines.dsh is present but not a string; DSH rejects this manifest', checks };
    }
    const ok = satisfiesRange(targetDshVersion, enginesDsh);
    checks.push({
      kind: 'engines.dsh', range: enginesDsh, satisfies: ok,
      ...(ok === null ? { detail: 'range is empty or not a valid semver range' } : {}),
    });
    // Informational: DSH ignores peers when engines.dsh exists. Keep only
    // conflicting peers (full ranges are already in dshPeers) so a large plugin
    // does not duplicate dozens of satisfied peer entries into the index.
    const conflicting = peers.map(([name, range]) => ({ ...evaluatePeer(targetDshVersion, name, range), enforcedByHost: false })).filter(c => c.satisfies !== true);
    for (const check of conflicting) checks.push(check);
    if (ok === true) {
      const conflictingPeers = conflicting.map(c => c.kind.replace(/^peer /, ''));
      return {
        testedAgainst: targetDshVersion,
        scope: 'declaration-only',
        verdict: 'compatible',
        evidence: `engines.dsh ${enginesDsh} accepts ${targetDshVersion}`
          + (conflictingPeers.length ? `; note: DSH peer range(s) ${conflictingPeers.join(', ')} would exclude it, but DSH ignores peers when engines.dsh is declared` : ''),
        checks,
      };
    }
    if (ok === false) {
      return { testedAgainst: targetDshVersion, scope: 'declaration-only', verdict: 'incompatible', evidence: `engines.dsh ${enginesDsh} excludes ${targetDshVersion}`, checks };
    }
    return { testedAgainst: targetDshVersion, scope: 'declaration-only', verdict: 'incompatible', evidence: `engines.dsh ${JSON.stringify(enginesDsh)} is empty or not a valid semver range; DSH treats it as unmet for ${targetDshVersion}`, checks };
  }

  if (peers.length) {
    const unmet = [];
    for (const [name, range] of peers) {
      const check = evaluatePeer(targetDshVersion, name, range);
      if (check.satisfies !== true) {
        checks.push(check);
        unmet.push({ name, range, reason: check.satisfies === null ? 'invalid-or-empty-range' : 'excluded' });
      }
    }
    if (unmet.length) {
      const detail = unmet.map(u => `peer ${u.name} ${JSON.stringify(u.range)} ${u.reason === 'invalid-or-empty-range' ? 'is empty or not a valid semver range' : `excludes ${targetDshVersion}`}`).join('; ');
      return { testedAgainst: targetDshVersion, scope: 'declaration-only', verdict: 'incompatible', evidence: detail, checks };
    }
    // All peers satisfied: one summary instead of repeating ranges already in dshPeers.
    checks.push({ kind: 'peers', total: peers.length, satisfies: true });
    return { testedAgainst: targetDshVersion, scope: 'declaration-only', verdict: 'compatible', evidence: `DSH peer ranges accept ${targetDshVersion}`, checks };
  }
  return {
    testedAgainst: targetDshVersion,
    scope: 'declaration-only',
    verdict: 'compatible',
    evidence: 'no engines.dsh or @deepseek-ai/dsh peer restriction declared',
    checks,
  };
}

export const __internals = { DSH_PEER, WORKSPACE_RANGES };
