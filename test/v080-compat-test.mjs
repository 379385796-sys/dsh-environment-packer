// v0.8.0 compatibility-range evaluation guards. The evaluator mirrors DSH 0.3's
// own rules: npm semver with includePrerelease, engines.dsh first, DSH peers
// otherwise, invalid/empty ranges are unmet.
import assert from 'node:assert/strict';
import { compareVersions, satisfiesRange, evaluatePluginCompatibility } from '../lib/compat.js';

assert.equal(compareVersions('0.3.0-rc.4', '0.3.0-rc.1'), 1);
assert.equal(compareVersions('0.3.0', '0.3.0-rc.4'), 1);
assert.equal(compareVersions('0.4.0-0', '0.3.0-rc.4'), 1);

// Prerelease runtime participates in ranges (includePrerelease: true), exactly
// like DSH's semver.satisfies(runtime, range, { includePrerelease: true }).
assert.equal(satisfiesRange('0.3.0-rc.4', '*'), true);
assert.equal(satisfiesRange('0.3.0-rc.4', '>=0.3.0-rc.1 <0.4.0-0'), true);
assert.equal(satisfiesRange('0.3.0-rc.4', '>=0.2.2-rc.1 <0.4.0-0'), true, 'lower prerelease bound accepts later 0.3.0 rc');
assert.equal(satisfiesRange('0.3.0-rc.4', '>=0.2.2-rc.3'), true);
assert.equal(satisfiesRange('0.3.0-rc.4', '>=0.2.1-rc.1 <0.3.0-0'), false);
assert.equal(satisfiesRange('0.3.0-rc.4', '>=0.1.0-rc.6 <0.3.0'), true, 'includePrerelease admits 0.3.0-rc.4 below 0.3.0');
assert.equal(satisfiesRange('0.3.0-rc.4', '0.3.0-rc.4'), true);
assert.equal(satisfiesRange('0.3.0-rc.4', '=0.3.0-rc.4'), true);
assert.equal(satisfiesRange('0.3.0-rc.4', '^0.3.0-rc.1'), true);
assert.equal(satisfiesRange('0.3.0-rc.4', '~0.3.0-rc.1'), true);
assert.equal(satisfiesRange('0.3.5', '^0.3.0'), true);
assert.equal(satisfiesRange('0.4.0', '^0.3.0'), false);

// Partial versions and operators follow npm semver (external review item 1).
assert.equal(satisfiesRange('1.3.0', '^1.2'), true, '^1.2 means >=1.2.0 <2.0.0-0');
assert.equal(satisfiesRange('1.9.9', '^1.2'), true);
assert.equal(satisfiesRange('2.0.0', '^1.2'), false);
assert.equal(satisfiesRange('1.3.0', '>=1.2'), true, '>=1.2 means >=1.2.0');
assert.equal(satisfiesRange('1.2.5', '>1.2'), false, '>1.2 means >=1.3.0');
assert.equal(satisfiesRange('1.3.0', '>1.2'), true);
assert.equal(satisfiesRange('1.2.9', '<=1.2'), true);
assert.equal(satisfiesRange('1.3.0', '<=1.2'), false);
assert.equal(satisfiesRange('1.1.9', '<1.2'), true);
assert.equal(satisfiesRange('1.2.0', '<1.2'), false);
assert.equal(satisfiesRange('1.2.3', '1.2.x'), true);
assert.equal(satisfiesRange('1.2.3', '1.2.3 - 1.3'), true, 'hyphen range with partial upper bound');
assert.equal(satisfiesRange('1.3.9', '1.2.3 - 1.3'), true);
assert.equal(satisfiesRange('1.4.0', '1.2.3 - 1.3'), false);
assert.equal(satisfiesRange('1.2.3', '>= 1.0.0 < 2.0.0'), true, 'space after operator');
assert.equal(satisfiesRange('0.3.0-rc.4', '^0.3.0-rc.1 || >=0.4.0'), true);
assert.equal(satisfiesRange('1.2.3', '>=1.0.0 <2.0.0 || >=3.0.0'), true);
assert.equal(satisfiesRange('2.5.0', '>=1.0.0 <2.0.0 || >=3.0.0'), false);
assert.equal(satisfiesRange('1.2.3', '1.x'), true);
assert.equal(satisfiesRange('2.0.0', '1.x'), false);
assert.equal(satisfiesRange('not-a-version', '>=1.0.0'), null);
assert.equal(satisfiesRange('1.2.3', 'nonsense'), null);

const engines = evaluatePluginCompatibility({ enginesDsh: '0.3.0-rc.4', targetDshVersion: '0.3.0-rc.4' });
assert.equal(engines.verdict, 'compatible');
assert.equal(engines.scope, 'declaration-only');
assert.equal(engines.checks[0].kind, 'engines.dsh');
assert.equal(engines.checks[0].satisfies, true);

const bad = evaluatePluginCompatibility({ enginesDsh: '>=0.2.1-rc.1 <0.3.0-0', targetDshVersion: '0.3.0-rc.4' });
assert.equal(bad.verdict, 'incompatible');
assert.match(bad.evidence, /excludes/);

// engines.dsh decides alone (DSH ignores peers then), but peer conflicts are
// still reported as informational checks (external review item 2).
const enginesWithPeer = evaluatePluginCompatibility({
  enginesDsh: '>=0.3.0-rc.1 <0.4.0-0',
  peerDependencies: { '@deepseek-ai/dsh-tools': '>=0.1.0 <0.3.0-0', react: '^18' },
  targetDshVersion: '0.3.0-rc.4',
});
assert.equal(enginesWithPeer.verdict, 'compatible');
assert.equal(enginesWithPeer.checks.length, 2);
assert.equal(enginesWithPeer.checks[1].enforcedByHost, false);
assert.equal(enginesWithPeer.checks[1].satisfies, false);
assert.match(enginesWithPeer.evidence, /ignores peers/);

// Invalid or empty declarations are unmet in DSH, never "unknown".
const emptyEngines = evaluatePluginCompatibility({ enginesDsh: '', targetDshVersion: '0.3.0-rc.4' });
assert.equal(emptyEngines.verdict, 'incompatible');
const badEngines = evaluatePluginCompatibility({ enginesDsh: 'not a range', targetDshVersion: '0.3.0-rc.4' });
assert.equal(badEngines.verdict, 'incompatible');
const nonStringEngines = evaluatePluginCompatibility({ enginesDsh: 3, enginesDshPresent: true, targetDshVersion: '0.3.0-rc.4' });
assert.equal(nonStringEngines.verdict, 'unknown');

const peer = evaluatePluginCompatibility({ peerDependencies: { '@deepseek-ai/dsh-core': '>=0.3.0-rc.4 <0.4.0-0', react: '^18' }, targetDshVersion: '0.3.0-rc.4' });
assert.equal(peer.verdict, 'compatible');
assert.equal(peer.checks.length, 1, 'non-DSH peers are not used for DSH compatibility');
assert.equal(peer.checks[0].kind, 'peers');
assert.equal(peer.checks[0].total, 1);
const manyPeers = evaluatePluginCompatibility({ peerDependencies: { '@deepseek-ai/dsh': '>=0.3.0-rc.1', '@deepseek-ai/dsh-tools': '^0.3.0-rc.1', '@deepseek-ai/dsh-session': '>=0.3.0-rc.2' }, targetDshVersion: '0.3.0-rc.4' });
assert.equal(manyPeers.verdict, 'compatible');
assert.equal(manyPeers.checks.length, 1, 'satisfied peers are summarized, ranges stay in dshPeers');
assert.equal(manyPeers.checks[0].total, 3);

const peerUnmet = evaluatePluginCompatibility({
  peerDependencies: { '@deepseek-ai/dsh-tools': '>=0.1.0-rc.6 <0.3.0-0', '@deepseek-ai/dsh': '>=0.1.5-rc.1' },
  targetDshVersion: '0.3.0-rc.4',
});
assert.equal(peerUnmet.verdict, 'incompatible');
assert.match(peerUnmet.evidence, /dsh-tools/);

const workspacePeer = evaluatePluginCompatibility({ peerDependencies: { '@deepseek-ai/dsh-tools': 'workspace:^' }, targetDshVersion: '0.3.0-rc.4' });
assert.equal(workspacePeer.verdict, 'compatible');

const none = evaluatePluginCompatibility({ targetDshVersion: '0.3.0-rc.4' });
assert.equal(none.verdict, 'compatible');
assert.match(none.evidence, /no engines\.dsh/);

const unknownTarget = evaluatePluginCompatibility({ enginesDsh: '0.3.0-rc.4', targetDshVersion: null });
assert.equal(unknownTarget.verdict, 'unknown');
assert.equal(unknownTarget.testedAgainst, null);

console.log(JSON.stringify({ status: 'PASS', checks: 45 }));
