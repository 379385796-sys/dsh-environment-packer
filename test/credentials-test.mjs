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
assert.equal(CR.isRewritableConfig('data/home/storages/a.json', 5 * 1024 * 1024), false, 'large blobs are not silently rewritten');
assert.equal(CR.isRewritableConfig('data/home/storages/a.json', 1024), true);

// 7. A hint used to detect secrets inside otherwise opaque files.
assert.equal(CR.looksLikeSecretAssignment('{"openaiApiKey":"sk-test-abc"}'), true);
assert.equal(CR.looksLikeSecretAssignment('{"theme":"dark","count":3}'), false);
assert.equal(CR.looksLikeSecretAssignment('apiKey: ""\n'), false, 'an already-empty value is not a finding');
assert.equal(CR.looksLikeSecretAssignment('token: sk-test-x\n'), true);

console.log(JSON.stringify({ status: 'PASS', checks: 7 }));
