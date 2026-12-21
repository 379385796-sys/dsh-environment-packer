// v0.8.0 Phase III-B hardening regressions:
//  1) plugin bundle patch paths are untrusted and must stay inside the package;
//  2) credential copies (.bak / .bak-*) and path-style / package-shaped field
//     names are handled without loosening lockfile integrity;
//  3) plugin activation state is explicit and consistent across indexes,
//     README and the verification contract.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createFolderBackup } from '../lib/folder-backup.js';

const CR = createRequire(import.meta.url)('../assets/credentials.cjs');
const FAKE = 'sk-HARDEN-FAKE-0123456789abcdef';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'packer-v080-harden-'));
const home = path.join(root, 'home');
const profile = path.join(home, 'profiles', 'desktop');
const out = path.join(root, 'out');
const put = (file, content) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, content); };
const json = (file, value) => put(file, `${JSON.stringify(value, null, 2)}\n`);
fs.mkdirSync(out, { recursive: true });

// 1. Plugin fixture with explicit activation states.
json(path.join(profile, 'package.json'), {
  name: 'dsh-profile-desktop', private: true,
  dependencies: {
    'plugin-enabled': '1.0.0', 'plugin-disabled': '1.0.0', 'plugin-bad': '1.0.0',
    'plugin-notbundled': '1.0.0', 'evil-plugin': '1.0.0',
  },
  dsh: { profile: { bundles: ['plugin-enabled', 'plugin-disabled', 'plugin-bad', 'evil-plugin'] } },
});
const mkPlugin = (name, extra = {}) => {
  json(path.join(profile, 'node_modules', name, 'package.json'), {
    name, version: '1.0.0', type: 'module', main: 'index.js',
    dsh: { bundle: { patch: './cordis.patch.yml' } }, ...extra,
  });
  put(path.join(profile, 'node_modules', name, 'index.js'), 'export default {};\n');
  put(path.join(profile, 'node_modules', name, 'cordis.patch.yml'), `- insert:\n    - id: ${name}\n      name: ${name}\n`);
};
mkPlugin('plugin-enabled', { engines: { dsh: '>=0.3.0-rc.1 <0.4.0-0' } });
mkPlugin('plugin-disabled', { engines: { dsh: '>=0.3.0-rc.1 <0.4.0-0' } });
mkPlugin('plugin-bad', { engines: { dsh: '>=0.2.0 <0.3.0-0' } });
mkPlugin('plugin-notbundled', { engines: { dsh: '>=0.3.0-rc.1 <0.4.0-0' } });
// evil-plugin: declared patch paths all escape its own package or are absolute.
json(path.join(profile, 'node_modules/evil-plugin/package.json'), {
  name: 'evil-plugin', version: '1.0.0', type: 'module', main: 'index.js',
  dsh: { bundle: { patch: ['../../../../../outside.yml', '../cordis.patch.yml', 'C:/Windows/outside.yml', './payload.txt'] } },
  engines: { dsh: '>=0.3.0-rc.1 <0.4.0-0' },
});
put(path.join(profile, 'node_modules/evil-plugin/index.js'), 'export default {};\n');
put(path.join(profile, 'node_modules/evil-plugin/payload.txt'), '- insert:\n    - id: txt-entry\n      name: evil-plugin/sub\n');
put(path.join(profile, 'node_modules/cordis.patch.yml'), '- insert:\n    - id: neighbor-entry\n      name: evil-plugin/sub\n');
put(path.join(out, 'outside.yml'), '- insert:\n    - id: outside-secret-id\n      name: evil-plugin/sub\n');
put(path.join(root, 'outside.yml'), '- insert:\n    - id: outside-root-id\n      name: evil-plugin/sub\n');

put(path.join(profile, 'cordis.patch.yml'), [
  '- id: plugin-enabled', '  name: plugin-enabled', '  config:', '    apiKey: ' + FAKE, '    model: keep',
  '- id: plugin-disabled', '  name: plugin-disabled', '  disabled: true', '  config:', '    theme: ocean',
  '- id: plugin-bad', '  name: plugin-bad', '  config:', '    legacy: true',
  '- id: plugin-notbundled', '  name: plugin-notbundled', '  config:', '    theme: plain',
].join('\n'));

// 2. Credential copies and field-name variants.
put(path.join(profile, 'cordis.patch.yml.bak'), `- id: plugin-enabled\n  config:\n    apiKey: ${FAKE}\n    model: bak-model\n`);
put(path.join(profile, 'cordis.patch.yml.bak-20261221'), `- id: plugin-enabled\n  config:\n    apiKey: ${FAKE}\n    model: stamped-model\n`);
put(path.join(home, '.credentials.yaml.bak'), `token: ${FAKE}\n`);
put(path.join(home, '.credentials.yaml.bak-20261221'), `token: ${FAKE}\n`);
json(path.join(home, 'storages/plugin-settings/state.json'), {
  'auth/token': FAKE,
  'env/OPENAI_API_KEY': FAKE,
  'apiKey\\win': FAKE,
  '@evil/token': 'short-password',
  '@tokenizer/token': '0.3.0',
  '@types/node': '20.0.0',
  'providers/openai/apiKey': FAKE,
  keep: 'visible',
});
put(path.join(home, 'storages/plugin-settings/block.yaml'), `'@evil/token': |\n  ${FAKE}\nmodel: keep\n`);
put(path.join(home, 'storages/plugin-settings/comment.yaml'), `'@evil/token': '${FAKE}' # comment\nmodel: keep\n`);
json(path.join(home, 'storages/plugin-settings/package.json'), {
  name: 'demo', version: '1.0.0',
  dependencies: { '@tokenizer/token': '^0.3.0', '@types/node': '20.0.0' },
  config: { '@evil/token': 'short-password' },
});
put(path.join(home, 'storages/plugin-settings/pnpm-lock.yaml'), [
  "lockfileVersion: '9.0'", 'importers:', '  .:', '    dependencies:',
  "      '@tokenizer/token':", '        specifier: 0.3.0', '        version: 0.3.0',
  "      '@evil/token': " + FAKE,
  '      auth/token: ' + FAKE,
].join('\n'));
put(path.join(home, 'storages/plugin-settings/settings.json.bak'), '{\n  "theme": "plain"\n}\n');
put(path.join(home, 'secret.bak'), 'not a credential store\n');

const target = path.join(out, 'HARDEN-BACKUP');
const result = await createFolderBackup({
  homeDir: home, profileDir: profile, profileName: 'desktop', target, dshVersion: '0.3.0-rc.4',
  confirmPrivate: true, sourceQuiescent: true,
});
assert.equal(result.verified, true);
const read = rel => fs.readFileSync(path.join(target, rel), 'utf8');
const exists = rel => fs.existsSync(path.join(target, rel));
const plugins = JSON.parse(read('index/plugins.json'));
const verification = JSON.parse(read('index/verification.json'));
const coverage = JSON.parse(read('meta/coverage.json'));
const summary = JSON.parse(read('index/summary.json'));
const readme = read('README.md');
const byName = name => plugins.declared.find(p => p.name === name);

// --- 1. Bundle patch path safety ---------------------------------------------
const evil = byName('evil-plugin');
assert.equal(evil.sourceKind, 'registry');
assert.deepEqual(evil.bundleEntryIds, [], 'traversal, absolute and non-YAML bundle patch paths must be ignored');
assert.deepEqual(evil.configEntryIds, [], 'outside YAML must not be attributed to the plugin');
assert.ok(!JSON.stringify(plugins).includes('outside-secret-id'));
assert.ok(!JSON.stringify(plugins).includes('neighbor-entry'));
assert.ok(!JSON.stringify(plugins).includes('outside-root-id'));
assert.ok(!JSON.stringify(plugins).includes('txt-entry'), 'non-YAML patch paths are not parsed');
// A legitimate in-package patch still works.
assert.deepEqual(byName('plugin-enabled').bundleEntryIds, ['plugin-enabled']);
assert.equal(byName('plugin-enabled').configPresent, true);

// --- 2. Credential copies and field matching ----------------------------------
assert.equal(exists('data/home/.credentials.yaml.bak'), false);
assert.equal(exists('data/home/.credentials.yaml.bak-20261221'), false);
assert.equal(exists('data/inbox/.credentials.yaml.bak'), false, '.bak credential store must not be preserved as inert inbox data');
assert.equal(exists('data/inbox/.credentials.yaml.bak-20261221'), false);
const excludedPaths = coverage.credentials.excluded.map(e => e.path);
for (const rel of ['data/home/.credentials.yaml.bak', 'data/home/.credentials.yaml.bak-20261221']) {
  assert.ok(excludedPaths.includes(rel), `credential copy must be recorded excluded: ${rel}`);
}
const redactedPaths = coverage.credentials.redacted.map(e => e.path);
for (const rel of ['data/profile/cordis.patch.yml.bak', 'data/profile/cordis.patch.yml.bak-20261221', 'data/home/storages/plugin-settings/state.json', 'data/home/storages/plugin-settings/pnpm-lock.yaml']) {
  assert.ok(redactedPaths.includes(rel), `secret-bearing config must be recorded redacted: ${rel}`);
}
assert.ok(!read('data/profile/cordis.patch.yml.bak').includes(FAKE), 'plain .bak config copy must be redacted');
assert.ok(!read('data/profile/cordis.patch.yml.bak-20261221').includes(FAKE));
assert.match(read('data/profile/cordis.patch.yml.bak'), /model: bak-model/);
assert.match(read('data/profile/cordis.patch.yml.bak'), /apiKey: ""/);
const state = JSON.parse(read('data/home/storages/plugin-settings/state.json'));
for (const key of ['auth/token', 'env/OPENAI_API_KEY', 'apiKey\\win', '@evil/token', '@tokenizer/token', 'providers/openai/apiKey']) {
  assert.equal(state[key], '', `field must be cleared: ${key}`);
}
assert.equal(state['@types/node'], '20.0.0', 'non-secret scoped key stays readable');
assert.equal(state.keep, 'visible');
// Generic YAML config: package-shaped key is not a lockfile dependency. Block
// scalars and commented secrets must be removed too.
const blockYaml = read('data/home/storages/plugin-settings/block.yaml');
assert.ok(!blockYaml.includes(FAKE), 'block scalar under a package-shaped key must be redacted');
assert.match(blockYaml, /model: keep/, 'following keys survive block redaction');
assert.ok(!blockYaml.includes('|'), 'block indicator is replaced');
const commentYaml = read('data/home/storages/plugin-settings/comment.yaml');
assert.ok(!commentYaml.includes(FAKE), 'commented scalar under a package-shaped key must be redacted');
assert.match(commentYaml, /model: keep/);
// package.json dependency declarations keep the lockfile-style package key,
// while an unrelated config map with the same key shape is redacted.
const pkg = JSON.parse(read('data/home/storages/plugin-settings/package.json'));
assert.equal(pkg.dependencies['@tokenizer/token'], '^0.3.0');
assert.equal(pkg.dependencies['@types/node'], '20.0.0');
assert.equal(pkg.config['@evil/token'], '');
const lock = read('data/home/storages/plugin-settings/pnpm-lock.yaml');
assert.ok(!lock.includes(FAKE));
assert.match(lock, /'@tokenizer\/token':\n\s+specifier: 0\.3\.0/, 'scoped package mapping in a lockfile is preserved intact');
assert.match(lock, /'@evil\/token': ""/, 'a credential-like value under a package-shaped key is cleared');
assert.match(lock, /auth\/token: ""/);
// Non-secret .bak config and plain user data survive unchanged.
assert.equal(read('data/home/storages/plugin-settings/settings.json.bak'), '{\n  "theme": "plain"\n}\n');
assert.equal(read('data/inbox/secret.bak'), 'not a credential store\n');
// Unit-level guard: package-shaped keys are exempt only in explicit dependency
// context, and only for a dependency-spec scalar.
assert.equal(CR.isSecretField('@tokenizer/token', '0.3.0'), true, 'generic config treats package-shaped key as secret');
assert.equal(CR.isSecretField('@tokenizer/token', '0.3.0', { allowPackageKey: true }), false);
assert.equal(CR.isSecretField('@evil/token', 'short-password', { allowPackageKey: true }), true, 'non-spec scalar is still a secret');
assert.equal(CR.isSecretField('@evil/token', '^1.2.3', { allowPackageKey: true }), false);
assert.equal(CR.isSecretField('auth/token', FAKE), true);
assert.equal(CR.isSecretField('apiKey\\win', FAKE), true);
assert.equal(CR.isCredentialFile('x/.credentials.yaml.bak'), true);
assert.equal(CR.isCredentialFile('x/secret.bak'), false);

// No simulated key may survive anywhere in the published backup.
(function scan(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) { scan(p); continue; }
    const buf = fs.readFileSync(p);
    for (const needle of [FAKE, 'short-password']) {
      assert.equal(buf.includes(Buffer.from(needle)), false, `simulated key leaked into ${path.relative(target, p)}`);
    }
  }
})(target);

// --- 3. Activation state, README and verification contract --------------------
assert.equal(byName('plugin-enabled').inSourceBundles, true);
assert.equal(byName('plugin-enabled').sourceActivation, 'enabled');
assert.equal(byName('plugin-disabled').inSourceBundles, true);
assert.equal(byName('plugin-disabled').disabledInSourceConfig, true);
assert.equal(byName('plugin-disabled').sourceActivation, 'disabled');
assert.equal(byName('plugin-bad').inSourceBundles, true);
assert.equal(byName('plugin-bad').sourceActivation, 'enabled');
assert.equal(byName('plugin-notbundled').inSourceBundles, false);
assert.equal(byName('plugin-notbundled').sourceActivation, 'not-bundled');
assert.equal(plugins.compatibilitySummary.enabledInSource, 3);
assert.equal(plugins.compatibilitySummary.notInBundles, 1);
assert.equal(plugins.compatibilitySummary.disabledInSource, 1);
assert.equal(plugins.compatibilitySummary.bundlesKnown, true);
assert.deepEqual(summary.compatibilitySummary.notInBundles, ['plugin-notbundled']);

const active = verification.checks.find(c => c.id === 'plugins-active').plugins;
const exp = name => active.find(x => x.name === name);
assert.equal(exp('plugin-enabled').expected, 'load');
assert.equal(exp('plugin-enabled').sourceState, 'enabled');
assert.equal(exp('plugin-disabled').expected, 'disabled');
assert.equal(exp('plugin-bad').expected, 'absent-or-disabled');
assert.equal(exp('plugin-notbundled').expected, 'installed-not-enabled');
assert.equal(exp('plugin-notbundled').sourceState, 'not-bundled');
const notBundledCheck = verification.checks.find(c => c.id === 'not-bundled-not-enabled');
assert.ok(notBundledCheck, 'verification must carry an explicit not-bundled check');
assert.deepEqual(notBundledCheck.plugins, ['plugin-notbundled']);
assert.match(notBundledCheck.expect, /do not add them to dsh\.profile\.bundles/i);

const row = name => readme.split('\n').find(l => l.startsWith(`| ${name}@`)) ?? '';
assert.match(row('plugin-enabled'), /启用（在 bundles）/);
assert.match(row('plugin-notbundled'), /已安装未启用（不在 bundles）/);
assert.ok(!/启用（在 bundles）/.test(row('plugin-notbundled')), 'README must not label a not-bundled plugin as enabled');
assert.match(row('plugin-disabled'), /源配置 disabled/);
// HTML entities keep semver operators readable in the Markdown table.
assert.ok(readme.includes('&gt;=0.3.0-rc.1 &lt;0.4.0-0'), 'README must preserve semver operators instead of stripping them');

// --- 4. Invalid dependency names fail closed ----------------------------------
const badRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'packer-v080-badname-'));
const badHome = path.join(badRoot, 'home');
const badProfile = path.join(badHome, 'profiles', 'desktop');
json(path.join(badProfile, 'package.json'), { name: 'p', dependencies: { '../evil-pkg': '1.0.0' } });
fs.mkdirSync(path.join(badRoot, 'out'), { recursive: true });
await assert.rejects(
  () => createFolderBackup({
    homeDir: badHome, profileDir: badProfile, profileName: 'desktop', target: path.join(badRoot, 'out', 'BAD'),
    dshVersion: '0.3.0-rc.4', confirmPrivate: true, sourceQuiescent: true,
  }),
  error => error?.code === 'DECLARED_DEPENDENCY_NAME_INVALID',
);

// --- 5. Missing bundle list -> unknown activation, not "load" -----------------
const unknownRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'packer-v080-nobundles-'));
const uHome = path.join(unknownRoot, 'home');
const uProfile = path.join(uHome, 'profiles', 'desktop');
json(path.join(uProfile, 'package.json'), { name: 'p', dependencies: { 'plugin-x': '1.0.0' } });
json(path.join(uProfile, 'node_modules/plugin-x/package.json'), { name: 'plugin-x', version: '1.0.0', main: 'index.js' });
put(path.join(uProfile, 'node_modules/plugin-x/index.js'), 'export default {};\n');
put(path.join(uProfile, 'cordis.patch.yml'), '- id: plugin-x\n  name: plugin-x\n');
fs.mkdirSync(path.join(unknownRoot, 'out'), { recursive: true });
const uTarget = path.join(unknownRoot, 'out', 'UNKNOWN');
await createFolderBackup({
  homeDir: uHome, profileDir: uProfile, profileName: 'desktop', target: uTarget,
  dshVersion: '0.3.0-rc.4', confirmPrivate: true, sourceQuiescent: true,
});
const uPlugins = JSON.parse(fs.readFileSync(path.join(uTarget, 'index/plugins.json'), 'utf8'));
const ux = uPlugins.declared.find(p => p.name === 'plugin-x');
assert.equal(ux.inSourceBundles, null);
assert.equal(ux.sourceActivation, 'unknown');
const uVerification = JSON.parse(fs.readFileSync(path.join(uTarget, 'index/verification.json'), 'utf8'));
assert.equal(uVerification.checks.find(c => c.id === 'plugins-active').plugins[0].expected, 'verify-on-target');

console.log(JSON.stringify({ status: 'PASS', checks: 5, files: result.files }));
