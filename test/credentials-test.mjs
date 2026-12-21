// Credential policy: what counts as a credential, and what must survive.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const CR = createRequire(import.meta.url)('../assets/credentials.cjs');

// 1. Credential stores are excluded by name, from any directory.
for (const name of ['.credentials.yaml', '.credentials.yml', '.credentials.json', '.env', '.env.local',
  'data/home/.credentials.yaml', 'profile/.env.production', 'auth.json', 'cookies', 'id_rsa', 'secrets.json',
  'openai-credentials.json', 'my_token.txt', 'private-key.pem', 'session-cookie.json']) {
  assert.equal(CR.isCredentialFile(name), true, `must be excluded: ${name}`);
}
// 2. Ordinary data that merely mentions environment/keys is kept.
for (const name of ['environment.json', 'data/home/storages/workspace.json', 'package.json',
  'session.v4.jsonl.zstd', 'cordis.patch.yml', 'environment.md', 'token_total_history.json',
  'tokens.json', 'statistics.json']) {
  assert.equal(CR.isCredentialFile(name), false, `must be kept: ${name}`);
}
// 2b. Program code, installed packages and memory documents are not credential stores,
// even when their path or filename contains secret/token/cookie/credentials.
for (const name of [
  'data/profile/node_modules/dsh-environment-packer/assets/credentials.cjs',
  'data/profile/node_modules/dshmarket/lib/webdav-secret.js',
  'data/profile/node_modules/markdown-it/lib/token.mjs',
  'data/profile/node_modules/puppeteer-core/lib/cjs/puppeteer/common/Cookie.js',
  'data/profile/node_modules/chromium-bidi/lib/cjs/protocol/cookies.js',
  'data/profile/node_modules/mysql2/lib/auth_plugins/token.js',
  'data/profile/node_modules/dsh-cost-meter/token.json',
  'data/profile/node_modules/dsh-cost-meter/tokens.json',
  'data/profile/node_modules/pkg/public.pem',
  'data/profile/node_modules/pkg/ca-cert.pem',
  'data/profile/node_modules/pkg/cert.pem',
  'data/home/memory/dsh-auth-cookie-guard-dsh-0-2-1-rc-5-2026-12-01.md',
  'data/workspaces/memory-abc/data/note-secret-recipe.md',
  'data/home/skills/cookie-helper/SKILL.md',
  'plugins-local/my-plugin/lib/token-secret.js',
]) assert.equal(CR.isCredentialFile(name), false, `program/doc file must be kept: ${name}`);
// 2c. Real credential stores outside program code stay excluded.
for (const name of [
  'data/home/.credentials.yaml',
  'data/home/profiles/desktop/.env.local',
  'data/home/storages/dsh-market/credentials.json',
  'data/home/storages/plugin/session-cookie.json',
  'data/profile/local-packages/my-secret.txt',
  'data/home/profiles/desktop/auth.json',
  'data/profile/node_modules/pkg/.env',
  'data/home/node_modules/pkg/.credentials.yaml',
  'data/home/node_modules/pkg/id_rsa',
  'data/profile/node_modules/pkg/private-key.pem',
  'data/profile/node_modules/pkg/server.key',
  'data/profile/node_modules/pkg/certs/client.p12',
]) assert.equal(CR.isCredentialFile(name), true, `credential store must be excluded: ${name}`);
// 2d. Unknown/other extensions and keyword-named binary data are user files, not credential stores.
for (const name of [
  'data/home/memory/cookie-dough.bin', 'data/home/memory/secret-recipe.xyz',
  'data/home/memory/token-notes.dat', 'data/home/memory/cookie-pattern.canvas',
  'data/home/memory/token-log.jsonl', 'data/home/memory/secret.bak',
]) assert.equal(CR.isCredentialFile(name), false, `non-config file must be kept: ${name}`);

// 3. Secret key names: exact and suffixed only; near-misses are not secrets.
for (const key of ['apiKey', 'api_key', 'apikey', 'token', 'accessToken', 'refresh_token', 'clientSecret',
  'password', 'passwd', 'authorization', 'bearer', 'cookie', 'privateKey', 'openaiApiKey', 'github_token']) {
  assert.equal(CR.isSecretKey(key), true, `must be treated as a secret: ${key}`);
}
for (const key of ['maxTokens', 'apiKeyEnv', 'statsFooterTokenFormat', 'tokenCount', 'tokens', 'keyword',
  'density', 'enabled', 'model', 'apiBase', 'tokenizer', 'secretary']) {
  assert.equal(CR.isSecretKey(key), false, `must not be treated as a secret: ${key}`);
}

// 4. JSON redaction keeps structure and non-secret values, clears only strings.
const json = JSON.stringify({
  provider: 'deepseek',
  apiKey: 'sk-test-0123456789',
  apiBase: 'https://api.example.invalid/v1',
  model: 'demo-large',
  maxTokens: 4096,
  nested: { token: 'sk-test-0123456789', keep: 'visible', count: 7, enabled: true },
  list: [{ password: 'p', label: 'a' }],
}, null, 2);
const redactedJson = CR.redactJsonText(json);
assert.deepEqual(redactedJson.removed.sort(), ['apiKey', 'list[0].password', 'nested.token']);
const value = JSON.parse(redactedJson.text);
assert.equal(value.apiKey, '');
assert.equal(value.nested.token, '');
assert.equal(value.nested.keep, 'visible');
assert.equal(value.nested.count, 7);
assert.equal(value.nested.enabled, true);
assert.equal(value.maxTokens, 4096);
assert.equal(value.apiBase, 'https://api.example.invalid/v1');
assert.equal(value.model, 'demo-large');
assert.ok(!redactedJson.text.includes('sk-test'), 'the secret value must be gone');
assert.equal(CR.redactJsonText('{ not json'), null, 'unparseable JSON is reported, not guessed');

// 5. YAML redaction rewrites only the matched value line.
const yaml = [
  '# a comment that must stay',
  '- id: demo',
  '  name: demo',
  '  config:',
  '    apiKey: "sk-test-0123456789"  # inline comment is lost with the value',
  '    apiKeyEnv: DEMO_API_KEY',
  '    apiBase: https://api.example.invalid/v1',
  '    maxTokens: 4096',
  '    models:',
  '      - name: fast',
  '        token: sk-test-0123456789',
  '    prompt: |',
  '      keep this multiline text',
  '      it is user content, not a key',
  '',
].join('\n');
const redactedYaml = CR.redactLineText(yaml);
assert.deepEqual(redactedYaml.removed.sort(), ['apiKey', 'token']);
assert.ok(redactedYaml.text.includes('# a comment that must stay'));
assert.ok(redactedYaml.text.includes('apiKeyEnv: DEMO_API_KEY'));
assert.ok(redactedYaml.text.includes('apiBase: https://api.example.invalid/v1'));
assert.ok(redactedYaml.text.includes('maxTokens: 4096'));
assert.ok(redactedYaml.text.includes('      keep this multiline text'), 'block scalar of a non-secret key survives');
assert.ok(!redactedYaml.text.includes('sk-test'), 'no secret value may remain');

// A secret whose value is a block scalar loses the whole body.
const blockSecret = ['token: |', '  sk-test-line-1', '  sk-test-line-2', 'keep: yes', ''].join('\n');
const redactedBlock = CR.redactLineText(blockSecret);
assert.ok(!redactedBlock.text.includes('sk-test'));
assert.ok(redactedBlock.text.includes('keep: yes'));

// 6. Dispatch + opaque handling.
const kept = CR.redactConfig('data/home/storages/demo/state.json', Buffer.from('{"theme":"dark"}'));
assert.equal(kept.status, 'unchanged');
const changed = CR.redactConfig('data/home/storages/demo/state.json', Buffer.from('{"openaiApiKey":"sk-test-1","theme":"dark"}'));
assert.equal(changed.status, 'redacted');
assert.ok(!changed.text.includes('sk-test-1'));
assert.equal(CR.redactConfig('docs/readme.md', Buffer.from('apiKey: sk-test-1')).status, 'unchanged', 'only JSON/YAML are parsed');
assert.equal(CR.redactConfig('data/home/x/broken.json', Buffer.from('{"apiKey": ')).status, 'opaque');
assert.equal(CR.isRewritableConfig('data/profile/node_modules/pkg/package.json', 100), false, 'installed packages are never rewritten');
assert.equal(CR.isRewritableConfig('data/home/storages/a.json', 5 * 1024 * 1024), true, 'ordinary multi-MiB configs are redacted, not skipped');
assert.equal(CR.isRewritableConfig('data/home/storages/a.json', 65 * 1024 * 1024), false, 'oversize blobs are scanned/excluded or marked opaque');
assert.equal(CR.isRewritableConfig('data/home/storages/a.bin', 1024), false, 'non-config data is never parsed');

// Quoted keys and flow mappings are redacted too (v0.7.7 regression).
const quotedYaml = [
  '- id: demo',
  '  config:',
  '    "apiKey": "sk-test-quoted-0123456789"',
  "    'clientSecret': 'sk-test-single-0123456789'",
  '    flow: { token: "sk-test-flow-0123456789", model: "keep-me" }',
  '    keep: visible',
  '',
].join('\n');
const quotedResult = CR.redactLineText(quotedYaml);
assert.ok(!quotedResult.text.includes('sk-test'), 'quoted/flow YAML secrets must be removed');
assert.deepEqual(quotedResult.removed.sort(), ['"apiKey"', "'clientSecret'", 'token']);
assert.ok(quotedResult.text.includes('model: "keep-me"'), 'non-secret flow field survives');
assert.ok(quotedResult.text.includes('keep: visible'));
assert.equal(CR.looksLikeSecretAssignment('config: { token: "sk-test-flow-0123456789" }'), true);
assert.equal(CR.looksLikeSecretAssignment('"apiKey": "sk-test-quoted-0123456789"'), true);
const quotedConfig = CR.redactConfig('data/profile/cordis.patch.yml', Buffer.from(quotedYaml));
assert.equal(quotedConfig.status, 'redacted');
assert.ok(!quotedConfig.text.includes('sk-test'));

// 7. A hint used to detect secrets inside otherwise opaque files.
assert.equal(CR.looksLikeSecretAssignment('{"openaiApiKey":"sk-test-abc"}'), true);
assert.equal(CR.looksLikeSecretAssignment('{"theme":"dark","count":3}'), false);
assert.equal(CR.looksLikeSecretAssignment('apiKey: ""\n'), false, 'an already-empty value is not a finding');
assert.equal(CR.looksLikeSecretAssignment('token: sk-test-x\n'), true);

// 8. Streaming scan for oversize configs.
{
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const dir = fs.mkdtempSync(path.join(process.env.DSH_PACKER_TEST_ROOT || os.tmpdir(), 'packer-cred-scan-'));
  const secretFile = path.join(dir, 'big-secret.json');
  const cleanFile = path.join(dir, 'big-clean.json');
  fs.writeFileSync(secretFile, JSON.stringify({ pad: 'x'.repeat(20000), nested: { apiKey: 'sk-test-big-0123456789' } }));
  fs.writeFileSync(cleanFile, JSON.stringify({ pad: 'x'.repeat(20000), theme: 'dark', count: 3 }));
  assert.equal(CR.fileMayContainSecret(secretFile), true);
  assert.equal(CR.fileMayContainSecret(cleanFile), false);
}

// 7. A hint used to detect secrets inside otherwise opaque files.
assert.equal(CR.looksLikeSecretAssignment('{"openaiApiKey":"sk-test-abc"}'), true);
assert.equal(CR.looksLikeSecretAssignment('{"theme":"dark","count":3}'), false);
assert.equal(CR.looksLikeSecretAssignment('apiKey: ""\n'), false, 'an already-empty value is not a finding');
assert.equal(CR.looksLikeSecretAssignment('token: sk-test-x\n'), true);

// 9. Scoped package-shaped keys are only dependency identities in a confirmed
// lockfile or package.json dependency map; generic config keeps them secret.
{
  const S = 'sk-FAKE-0123456789abcdef';
  const jsonShort = CR.redactConfig('data/home/storages/demo/state.json', Buffer.from('{"@evil/token":"short-password"}'));
  assert.equal(jsonShort.status, 'redacted');
  assert.ok(!jsonShort.text.includes('short-password'));
  const block = CR.redactConfig('data/home/storages/demo/state.yaml', Buffer.from(`'@evil/token': |\n  ${S}\nmodel: keep\n`));
  assert.equal(block.status, 'redacted');
  assert.ok(!block.text.includes(S));
  assert.ok(block.text.includes('model: keep'));
  const commented = CR.redactConfig('data/home/storages/demo/comment.yaml', Buffer.from(`'@evil/token': '${S}' # comment\nmodel: keep\n`));
  assert.equal(commented.status, 'redacted');
  assert.ok(!commented.text.includes(S));
  assert.ok(commented.text.includes('model: keep'));
  const lockText = ["lockfileVersion: '9.0'", 'importers:', '  .:', '    dependencies:', "      '@tokenizer/token':", '        specifier: 0.3.0', '        version: 0.3.0', "      '@types/node': '^20.0.0' # keep comment", ''].join('\n');
  const lock = CR.redactConfig('data/profile/pnpm-lock.yaml', Buffer.from(lockText));
  assert.equal(lock.status, 'unchanged', 'normal pnpm lockfile package keys/specs are preserved');
  assert.equal(lock.text, lockText);
  const lockBak = CR.redactConfig('data/profile/pnpm-lock.yaml.bak', Buffer.from(lockText));
  assert.equal(lockBak.status, 'unchanged', '.bak lockfile copy uses the same dependency context');
  const badLock = CR.redactConfig('data/profile/pnpm-lock.yaml', Buffer.from(lockText.replace("      '@types/node': '^20.0.0' # keep comment", "      '@evil/token': short-password")));
  assert.equal(badLock.status, 'redacted', 'a non-spec scalar under a package key in a lockfile is redacted');
  assert.ok(!badLock.text.includes('short-password'));
  const pkgText = JSON.stringify({ name: 'demo', dependencies: { '@tokenizer/token': '^0.3.0', '@types/node': '20.0.0' }, config: { '@evil/token': 'short-password' } }, null, 2);
  const pkg = CR.redactConfig('data/profile/package.json', Buffer.from(pkgText));
  assert.equal(pkg.status, 'redacted');
  const pkgValue = JSON.parse(pkg.text);
  assert.equal(pkgValue.dependencies['@tokenizer/token'], '^0.3.0');
  assert.equal(pkgValue.dependencies['@types/node'], '20.0.0');
  assert.equal(pkgValue.config['@evil/token'], '');
  const pkgBak = CR.redactConfig('data/profile/package.json.bak', Buffer.from(pkgText));
  assert.equal(JSON.parse(pkgBak.text).dependencies['@tokenizer/token'], '^0.3.0');
  const plainScoped = CR.redactConfig('data/home/storages/demo/state.json', Buffer.from('{"@types/node":"20.0.0","theme":"dark"}'));
  assert.equal(plainScoped.status, 'unchanged', 'non-secret scoped package names are not redacted');
  assert.equal(CR.isSecretKey('@types/node'), false);
  assert.equal(CR.isSecretKey('@evil/token'), true);
  assert.equal(CR.isSecretField('@tokenizer/token', '0.3.0'), true, 'generic context treats scoped token-shaped key as secret');
  assert.equal(CR.isSecretField('@tokenizer/token', '0.3.0', { allowPackageKey: true }), false);
  assert.equal(CR.isSecretField('@evil/token', 'short-password', { allowPackageKey: true }), true);
}

// 10. Streaming scan uses the same generic vs lockfile rules.
{
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const dir = fs.mkdtempSync(path.join(process.env.DSH_PACKER_TEST_ROOT || os.tmpdir(), 'packer-cred-stream-'));
  const bigGeneric = path.join(dir, 'big-state.json');
  fs.writeFileSync(bigGeneric, JSON.stringify({ pad: 'x'.repeat(70000), '@evil/token': 'short-password' }));
  assert.equal(CR.fileMayContainSecret(bigGeneric), true, 'oversize generic JSON with package-shaped secret is detected');
  const lockClean = path.join(dir, 'pnpm-lock.yaml');
  fs.writeFileSync(lockClean, `lockfileVersion: '9.0'\n# ${'x'.repeat(70000)}\nimporters:\n  .:\n    dependencies:\n      '@tokenizer/token': '0.3.0'\n`);
  assert.equal(CR.fileMayContainSecret(lockClean), false, 'normal lockfile package key/spec is not treated as a secret while streaming');
  const lockSecret = path.join(dir, 'pnpm-lock.yaml.bak');
  fs.writeFileSync(lockSecret, `lockfileVersion: '9.0'\nimporters:\n  .:\n    dependencies:\n      '@evil/token': short-password\n`);
  assert.equal(CR.fileMayContainSecret(lockSecret), true, '.bak lockfile non-spec scalar under package key is detected');
  const bigPkg = path.join(dir, 'package.json');
  fs.writeFileSync(bigPkg, JSON.stringify({ name: 'p', pad: 'x'.repeat(70000), dependencies: { '@tokenizer/token': '^0.3.0' } }));
  assert.equal(CR.fileMayContainSecret(bigPkg), false, 'oversize package.json dependency declaration is preserved');
  fs.writeFileSync(bigPkg, JSON.stringify({ name: 'p', pad: 'x'.repeat(70000), config: { '@evil/token': 'short-password' } }));
  assert.equal(CR.fileMayContainSecret(bigPkg), true, 'oversize package.json non-dependency package-shaped secret is detected');
  const lockBlock = path.join(dir, 'pnpm-lock.yml');
  fs.writeFileSync(lockBlock, `lockfileVersion: '9.0'\nimporters:\n  .:\n    dependencies:\n      '@evil/token': |\n        sk-FAKE-stream-block\n`);
  assert.equal(CR.fileMayContainSecret(lockBlock), true, 'lockfile package key with block scalar is detected');
}

console.log(JSON.stringify({ status: 'PASS', checks: 7 }));
