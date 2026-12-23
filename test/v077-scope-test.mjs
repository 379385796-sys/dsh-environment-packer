// Product-boundary regression for the v0.7.7 scope correction:
// Packer backs up; an Agent restores through natural language only.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');
const pkg = JSON.parse(read('package.json'));

// 1. Exact host compatibility claim, version and no restore-oriented declarations.
assert.equal(pkg.version, '0.8.2');
assert.equal(pkg.engines?.dsh, '0.3.0-rc.4', 'only the validated host version is declared');
assert.equal(pkg.peerDependencies, undefined);
assert.equal(pkg.exports['./package.json'], './package.json', 'DSH 0.3 client-loader compatibility must survive');
assert.equal(pkg.exports['./client'], './client.js');
assert.ok(!/restore\s*CLI|restore engine|safe restore/i.test(pkg.description), 'description must not claim restore execution');
assert.equal(pkg.dsh.client.platform, 'web');
assert.ok(!pkg.bin, 'no restore CLI command entry');

// 2. No native restore execution system in the product tree or whitelist.
for (const gone of ['lib/restore.js', 'bin/restore.mjs', 'lib/semver-lite.js', 'test/restore-test.mjs', 'test/restore-host-test.mjs']) {
  assert.equal(fs.existsSync(path.join(root, gone)), false, `unauthorized restore execution file still present: ${gone}`);
}
assert.equal(pkg.files.some(f => /restore/i.test(f)), false, 'no restore files in package whitelist');
const productSources = ['index.js', 'client.js', ...fs.readdirSync(path.join(root, 'lib')).map(f => 'lib/' + f),
  ...fs.readdirSync(path.join(root, 'assets')).map(f => 'assets/' + f),
  ...fs.readdirSync(path.join(root, 'bin')).filter(f => /\.(mjs|ps1)$/.test(f)).map(f => 'bin/' + f)];
for (const rel of productSources) {
  const text = read(rel);
  assert.ok(!/restoreBackup|bin\/restore\.mjs|--apply|--force|RESTORE_RECOVERY_INCOMPLETE|ops\.ndjson/.test(text), `restore-execution residue in ${rel}`);
}
// "--recover" is the original cold-task recovery route (backup task lock), not a restore CLI flag.

// 3. Permanent product specification is written into the required documents.
for (const rel of ['AGENTS.md', 'README.md', 'README.en.md', 'docs/AGENT-RECOVERY.md', 'docs/BACKUP-FORMAT.md']) {
  assert.ok(fs.existsSync(path.join(root, rel)), `missing product-spec document: ${rel}`);
}
const spec = ['AGENTS.md', 'README.md', 'README.en.md'].map(read).join('\n');
assert.match(spec, /Packer 负责备份|Agent 通过自然语言|Packer backs up|natural language|自然语言恢复/);
assert.ok(!/node bin\/restore\.mjs/.test(spec), 'READMEs must not advertise a native restore CLI');
assert.match(read('AGENTS.md'), /不得|禁止|唯一正式支持/);
const guide = read('docs/AGENT-RECOVERY.md') + read('lib/backup-docs.js');
assert.ok(!/bin\/restore\.mjs|--apply|--force/.test(guide), 'recovery guide must not instruct a Packer CLI');
for (const phrase of ['完整性', '版本', '现有数据', '冲突', '凭据', '不兼容插件', '验证']) {
  assert.ok(guide.includes(phrase), `recovery guide must cover: ${phrase}`);
}

// 4. Legitimate backup/compatibility mechanisms remain.
for (const keep of ['lib/folder-backup.js', 'lib/backup-docs.js', 'lib/collect-version.js', 'lib/ui-overview.js',
  'assets/credentials.cjs', 'assets/backup-scan.cjs', 'assets/backup-core.cjs', 'assets/backup-data.cjs',
  'bin/cold-processes.ps1', 'lib/preflight.js', 'docs/RELEASE-0.8.2.md']) {
  assert.ok(fs.existsSync(path.join(root, keep)), `legitimate file must remain: ${keep}`);
}
const scan = read('assets/backup-scan.cjs');
assert.match(scan, /PLUGIN_RUNTIME_FILE_MISSING/, 'plugin runtime coverage audit retained');
assert.match(read('assets/credentials.cjs'), /NON_CREDENTIAL_EXTENSIONS|node_modules/);
assert.match(read('lib/folder-backup.js'), /coverage\.audit|complete:/);

console.log(JSON.stringify({ status: 'PASS', checks: 8, productBoundary: 'backup-only / natural-language restore' }));
