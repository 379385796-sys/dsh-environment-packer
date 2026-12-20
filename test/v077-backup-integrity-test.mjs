// v0.7.7 backup integrity: credential false-positive regressions, Mnemon native
// runtime capture, required plugin runtime-file gaps and coverage completeness.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createFolderBackup } from '../lib/folder-backup.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'packer-v077-integrity-'));
const out = path.join(root, 'out');
fs.mkdirSync(out, { recursive: true });
const FAKE = 'sk-test-0123456789abcdef-INTEGRITY-FAKE';
const put = (file, content) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, content); };
const json = (file, value) => put(file, `${JSON.stringify(value, null, 2)}\n`);

function makeSource(tag, { brokenEntry = false, mnemonRuntime = true, mnemonMissing = false, bigConfigs = false } = {}) {
  const base = path.join(root, tag);
  const home = path.join(base, 'home');
  const profile = path.join(home, 'profiles', 'desktop');
  const dataRoot = path.join(base, 'data-root');
  const deps = {
    dshmarket: '1.88.1', 'markdown-it': '14.0.0', 'puppeteer-core': '24.0.0', 'mysql2': '3.11.0',
    'dsh-cost-meter': '1.9.110', 'dsh-environment-packer': '0.7.7', 'chromium-bidi': '0.6.0', 'dsh-mnemon': '0.2.0',
  };
  json(path.join(profile, 'package.json'), {
    name: 'dsh-profile-desktop', private: true, dependencies: deps,
    dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', 'dshmarket', 'dsh-environment-packer'] } },
  });
  const pkgs = {
    dshmarket: { files: ['lib/webdav-secret.js', 'lib/webdav.js', 'package.json'] },
    'markdown-it': { files: ['lib/token.mjs', 'lib/index.mjs', 'package.json'] },
    'puppeteer-core': { files: ['lib/cjs/puppeteer/common/Cookie.js', 'lib/cjs/puppeteer/puppeteer-core.js', 'package.json'] },
    mysql2: { files: ['lib/auth_plugins/token.js', 'lib/pool.js', 'package.json'] },
    'dsh-cost-meter': { files: ['lib/index.js', 'token.json', 'package.json'] },
    'chromium-bidi': { files: ['lib/cjs/protocol/cookies.js', 'lib/cjs/bidi.js', 'package.json'] },
    'dsh-mnemon': { files: ['lib/index.js', 'package.json'] },
    'dsh-environment-packer': {
      files: ['assets/credentials.cjs', 'client.js', 'index.js', 'cordis.patch.yml', 'icon.svg', 'locale/zh.json', 'locale/en.json', 'package.json'],
      manifest: {
        name: 'dsh-environment-packer', version: '0.7.7', type: 'module',
        exports: { '.': './index.js', './client': './client.js', './locale/*.json': './locale/*.json', './icon': './icon.svg' },
        dsh: { bundle: { patch: './cordis.patch.yml' } },
      },
    },
  };
  for (const [name, info] of Object.entries(pkgs)) {
    const dir = path.join(profile, 'node_modules', name);
    for (const f of info.files) {
      const content = f.endsWith('.json') ? (info.manifest ?? { name, version: deps[name], main: 'index.js' }) : '// runtime code ' + f + '\n';
      put(path.join(dir, f), typeof content === 'string' ? content : `${JSON.stringify(content, null, 2)}\n`);
    }
    if (!info.manifest) put(path.join(dir, 'index.js'), '// entry\n');
  }
  // Private key material bundled inside a package stays excluded; public certs stay.
  put(path.join(profile, 'node_modules', 'dshmarket', 'private-key.pem'), 'SYNTHETIC-KEY-MATERIAL\n');
  put(path.join(profile, 'node_modules', 'dshmarket', 'server.key'), 'SYNTHETIC-KEY-MATERIAL\n');
  put(path.join(profile, 'node_modules', 'dshmarket', 'public.pem'), 'SYNTHETIC-PUBLIC-CERT\n');
  // Private key material bundled inside a package stays excluded; public certs stay.
  put(path.join(profile, 'node_modules', 'dshmarket', 'private-key.pem'), '-----BEGIN PRIVATE KEY-----\nFAKE\n-----END PRIVATE KEY-----\n');
  put(path.join(profile, 'node_modules', 'dshmarket', 'server.key'), 'FAKE-KEY-BYTES');
  put(path.join(profile, 'node_modules', 'dshmarket', 'public.pem'), '-----BEGIN PUBLIC KEY-----\nPUBLIC\n-----END PUBLIC KEY-----\n');
  if (brokenEntry) {
    const p = path.join(profile, 'node_modules', 'dshmarket', 'package.json');
    const m = JSON.parse(fs.readFileSync(p, 'utf8'));
    m.exports = { '.': './lib/webdav.js', './missing': './lib/not-shipped.js' };
    json(p, m);
  }
  // Real credential stores and redacted config values.
  put(path.join(home, '.credentials.yaml'), `apiKey: ${FAKE}\n`);
  put(path.join(home, 'storages', 'dsh-market', 'credentials.json'), JSON.stringify({ apiKey: FAKE }));
  put(path.join(home, 'storages', 'demo', 'session-cookie.json'), JSON.stringify({ value: FAKE }));
  // User memory document whose name contains cookie/secret keywords — must survive.
  put(path.join(home, 'memory', 'dsh-auth-cookie-guard-dsh-0-2-1-rc-5-notes.md'), '# memory\nremember the cookie policy\n');
  json(path.join(home, 'memory', 'index.json'), { note: 'visible', token: FAKE });
  // Plugin data carrying a real secret file that must stay excluded, plus redaction.
  put(path.join(home, 'storages', 'demo', 'state.json'), JSON.stringify({ openaiApiKey: FAKE, theme: 'dark', token: 42 }));
  put(path.join(home, 'storages', 'demo', 'tokens.json'), JSON.stringify({ tokens: 123, label: 'usage' }));
  if (bigConfigs) {
    // Multi-MiB config with nested secret must be redacted (no longer skipped at 4 MiB).
    put(path.join(home, 'storages', 'demo', 'big-config.json'), JSON.stringify({ pad: 'x'.repeat(5 * 1024 * 1024), nested: { apiKey: FAKE, label: 'keep' } }));
    // Oversize configs: secret-bearing one is excluded and recorded; clean one is opaque and recorded.
    put(path.join(home, 'storages', 'demo', 'oversize-key.json'), `{"apiKey":${JSON.stringify(FAKE)},"pad":"${'x'.repeat(65 * 1024 * 1024)}"}`);
    put(path.join(home, 'storages', 'demo', 'oversize-clean.json'), `{"theme":"dark","pad":"${'x'.repeat(65 * 1024 * 1024)}"}`);
  }
  const cliPath = path.join(dataRoot, 'packages', 'native-mnemon', 'mnemon.exe');
  let status;
  if (mnemonRuntime) put(cliPath, Buffer.from('MZ-synthetic-mnemon-runtime'));
  status = mnemonRuntime;
  put(path.join(profile, 'cordis.patch.yml'), [
    '- id: dshmarket', '  name: dshmarket', '  config:', `    webdavPassword: ${FAKE}`, '    baseUrl: https://example.invalid',
    '    "quotedToken": "' + FAKE + '"', '    flow: { token: "' + FAKE + '", model: "keep" }', '',
    '- id: mnemon', '  name: dsh-mnemon', '  config:',
    ...(mnemonRuntime || mnemonMissing ? [`    cliPath: ${JSON.stringify(cliPath)}`] : []),
    `    dataDir: ${JSON.stringify(path.join(dataRoot, 'memory'))}`, '',
  ].join('\n'));
  put(path.join(dataRoot, 'memory', 'memory.md'), '# synthetic memory\n');
  return { home, profile, target: path.join(out, `DSH-Backup-${tag}`), cliPath };
}

// ---- 1. False positives fixed, real credentials redacted/excluded, coverage complete.
{
  const src = makeSource('main', { bigConfigs: true });
  const result = await createFolderBackup({
    homeDir: src.home, profileDir: src.profile, profileName: 'desktop', target: src.target,
    dshVersion: '0.3.0-rc.4', confirmPrivate: true, sourceQuiescent: true,
  });
  assert.equal(result.verified, true);
  const manifest = JSON.parse(fs.readFileSync(path.join(src.target, 'manifest.json'), 'utf8'));
  assert.equal(manifest.coverage.complete, true, `expected complete coverage; gaps=${JSON.stringify(manifest.gaps)}`);
  assert.equal(manifest.coverage.audit.state, 'complete');
  assert.ok(!manifest.gaps.some(g => g.code === 'PLUGIN_RUNTIME_FILE_MISSING'));
  const p = rel => path.join(src.target, rel.split('/').join(path.sep));
  for (const rel of [
    'data/profile/node_modules/dsh-environment-packer/assets/credentials.cjs',
    'data/profile/node_modules/dsh-environment-packer/client.js',
    'data/profile/node_modules/dshmarket/lib/webdav-secret.js',
    'data/profile/node_modules/markdown-it/lib/token.mjs',
    'data/profile/node_modules/puppeteer-core/lib/cjs/puppeteer/common/Cookie.js',
    'data/profile/node_modules/mysql2/lib/auth_plugins/token.js',
    'data/profile/node_modules/dsh-cost-meter/token.json',
    'data/profile/node_modules/chromium-bidi/lib/cjs/protocol/cookies.js',
    'data/home/memory/dsh-auth-cookie-guard-dsh-0-2-1-rc-5-notes.md',
    'data/home/storages/demo/tokens.json',
  ]) assert.ok(fs.existsSync(p(rel)), `runtime/user file must be captured: ${rel}`);
  assert.ok(!fs.existsSync(p('data/home/.credentials.yaml')), 'credential file excluded');
  assert.ok(!fs.existsSync(p('data/home/storages/dsh-market/credentials.json')), 'codename credential store excluded');
  assert.ok(!fs.existsSync(p('data/home/storages/demo/session-cookie.json')), 'cookie store excluded');
  assert.equal(fs.readFileSync(p('data/home/storages/demo/state.json'), 'utf8').includes(FAKE), false, 'JSON secret cleared');
  assert.equal(fs.readFileSync(p('data/profile/cordis.patch.yml'), 'utf8').includes(FAKE), false, 'YAML secret cleared');
  const memoryJson = JSON.parse(fs.readFileSync(p('data/home/memory/index.json'), 'utf8'));
  assert.equal(memoryJson.token, '');
  assert.equal(memoryJson.note, 'visible');
  // Big configs: 5 MiB JSON is redacted; >64 MiB secret config excluded; >64 MiB clean config opaque.
  const bigConfig = JSON.parse(fs.readFileSync(p('data/home/storages/demo/big-config.json'), 'utf8'));
  assert.equal(bigConfig.nested.apiKey, '');
  assert.equal(bigConfig.nested.label, 'keep');
  assert.equal(fs.readFileSync(p('data/home/storages/demo/big-config.json'), 'utf8').includes(FAKE), false);
  assert.ok(!fs.existsSync(p('data/home/storages/demo/oversize-key.json')), 'oversize config with secret must be excluded');
  assert.ok(fs.existsSync(p('data/home/storages/demo/oversize-clean.json')), 'oversize clean config copied as opaque');
  const cov = JSON.parse(fs.readFileSync(path.join(src.target, 'meta', 'coverage.json'), 'utf8'));
  assert.equal(cov.complete, true);
  assert.ok(cov.audit && typeof cov.audit === 'object');
  assert.deepEqual(cov.audit, manifest.coverage.audit, 'meta/coverage.json audit must equal manifest.coverage.audit');
  assert.equal(manifest.coverage.audit.writtenFiles, manifest.counts.files, 'writtenFiles matches final content-file count');
  assert.equal(manifest.coverage.audit.excludedCredentialFiles, manifest.credentials.excludedFiles);
  assert.equal(manifest.coverage.audit.redactedConfigFiles, manifest.credentials.redactedFiles);
  assert.equal(manifest.coverage.audit.opaqueConfigFiles, manifest.credentials.opaqueFiles);
  assert.equal(cov.audit.excludedCredentialFiles, cov.credentials.excluded.length);
  assert.equal(cov.audit.redactedConfigFiles, cov.credentials.redacted.length);
  assert.equal(cov.audit.opaqueConfigFiles, cov.credentials.opaque.length);
  assert.ok(cov.audit.excludedCredentialFiles >= 5, 'write-loop exclusions are reflected in the audit counts');
  assert.ok(cov.audit.redactedConfigFiles >= 2, 'redacted files are reflected in the audit counts');
  assert.equal(cov.audit.opaqueConfigFiles, 1, 'one opaque oversize config is reflected in the audit counts');
  assert.ok(cov.credentials.excluded.some(e => e.path.endsWith('private-key.pem') && e.reason === 'credential-file'));
  assert.ok(cov.credentials.excluded.some(e => e.path.endsWith('oversize-key.json') && e.reason === 'large-config-with-secret'));
  assert.ok(cov.credentials.opaque.some(e => e.path.endsWith('oversize-clean.json') && e.reason === 'large-config-not-redacted'));
  assert.equal(fs.readFileSync(p('data/profile/cordis.patch.yml'), 'utf8').includes(FAKE), false);
  // Mnemon runtime captured from the configured cliPath, not the absent npm global dir.
  assert.ok(fs.existsSync(p('data/packages/native-mnemon/mnemon.exe')), 'mnemon runtime captured');
  assert.ok(!manifest.gaps.some(g => g.code === 'MNEMON_RUNTIME_NOT_CAPTURED'));
  const wsRoot = fs.readdirSync(path.join(src.target, 'data/workspaces')).find(d => d.startsWith('memory-'));
  assert.ok(wsRoot && fs.existsSync(path.join(src.target, 'data/workspaces', wsRoot, 'data', 'memory.md')), 'external memory root captured');
  const tools = JSON.parse(fs.readFileSync(path.join(src.target, 'index/plugins.json'), 'utf8')).nativeTools;
  assert.equal(tools.length, 1);
  assert.equal(tools[0].source, 'configured-cli-path');
  assert.equal(tools[0].archivePath, 'data/packages/native-mnemon/mnemon.exe');
  const coverage = JSON.parse(fs.readFileSync(path.join(src.target, 'meta/coverage.json'), 'utf8'));
  assert.ok(coverage.credentials.excluded.some(e => e.path.includes('.credentials.yaml')));
  assert.ok(coverage.credentials.redacted.length >= 2);
}

// ---- 2. Missing required plugin entry is a critical gap, never "complete".
{
  const src = makeSource('broken', { brokenEntry: true });
  await createFolderBackup({
    homeDir: src.home, profileDir: src.profile, profileName: 'desktop', target: src.target,
    dshVersion: '0.3.0-rc.4', confirmPrivate: true, sourceQuiescent: true,
  });
  const manifest = JSON.parse(fs.readFileSync(path.join(src.target, 'manifest.json'), 'utf8'));
  assert.equal(manifest.coverage.complete, false, 'missing runtime entry must make coverage incomplete');
  assert.equal(manifest.coverage.audit.state, 'critical-gaps');
  const gap = manifest.gaps.find(g => g.code === 'PLUGIN_RUNTIME_FILE_MISSING');
  assert.ok(gap && gap.critical === true && gap.plugin === 'dshmarket' && gap.path.includes('lib/not-shipped.js'), JSON.stringify(manifest.gaps));
  assert.ok(gap.detail.includes('dshmarket'));
}

// ---- 3. Mnemon runtime absent: non-critical gap with explicit reinstall guidance.
{
  const src = makeSource('nomnemon', { mnemonRuntime: false, mnemonMissing: true });
  await createFolderBackup({
    homeDir: src.home, profileDir: src.profile, profileName: 'desktop', target: src.target,
    dshVersion: '0.3.0-rc.4', confirmPrivate: true, sourceQuiescent: true,
  });
  const manifest = JSON.parse(fs.readFileSync(path.join(src.target, 'manifest.json'), 'utf8'));
  const gap = manifest.gaps.find(g => g.code === 'MNEMON_RUNTIME_NOT_CAPTURED');
  assert.ok(gap, 'missing mnemon runtime must be reported');
  assert.equal(gap.critical, false);
  assert.match(gap.detail, /reinstall/i);
  assert.ok(manifest.gaps.some(g => g.code === 'MNEMON_RUNTIME_SOURCE_MISSING'));
}

console.log(JSON.stringify({ status: 'PASS', checks: 3 }));
