// v0.7.7 DSH 0.3.0-rc.4 compatibility guards: package exports for the client
// loader, DSH_HOME normalization, same-origin alias handling, server route
// re-registration and installed-version resolution.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { apply, __internals } from '../index.js';
import { readAsarVersion, resolveDshVersion } from '../lib/collect-version.js';

const root = fs.mkdtempSync(path.join(process.env.DSH_PACKER_TEST_ROOT || os.tmpdir(), 'packer-compat-v077-'));
const project = path.resolve(import.meta.dirname, '..');

// 1. package.json exports package.json so DSH 0.3 client-modules can read the manifest.
{
  const pkg = JSON.parse(fs.readFileSync(path.join(project, 'package.json'), 'utf8'));
  assert.equal(pkg.version, '0.7.7');
  assert.equal(pkg.exports['./package.json'], './package.json');
  assert.ok(pkg.engines?.dsh, 'engines.dsh must be declared');
  assert.equal(pkg.peerDependencies, undefined, 'DSH peerDependencies are intentionally absent');
  const profile = path.join(root, 'profile');
  const modDir = path.join(profile, 'node_modules', 'dsh-environment-packer');
  fs.mkdirSync(modDir, { recursive: true });
  fs.copyFileSync(path.join(project, 'package.json'), path.join(modDir, 'package.json'));
  const req = createRequire(path.join(profile, 'package.json'));
  assert.equal(req.resolve('dsh-environment-packer/package.json'), path.join(modDir, 'package.json'));
  // 0.3.0 semver includePrerelease semantics: >=0.3.0-rc.4 <0.4.0-0 accepts rc.4/0.3.0/0.3.1, rejects 0.4.0-rc.1.
  const S = await import('../lib/semver-lite.js');
  assert.equal(S.satisfies('0.3.0-rc.4', pkg.engines.dsh), true);
  assert.equal(S.satisfies('0.3.0', pkg.engines.dsh), true);
  assert.equal(S.satisfies('0.4.0-rc.1', pkg.engines.dsh), false);
  assert.equal(S.satisfies('0.2.2-rc.5', pkg.engines.dsh), false);
  assert.equal(S.validRange('>=1.0.0 ||'), true, 'empty alternative matches node-semver wildcard semantics');
  assert.equal(S.satisfies('9.9.9', '>=1.0.0 ||'), true, 'empty alternative matches node-semver wildcard semantics');
  assert.equal(S.satisfies('0.3.0-rc.4', '0.3.x'), true);
  assert.equal(S.satisfies('0.3.0-rc.4', '>=0.3'), true);
  assert.equal(S.satisfies('0.3.0-rc.4', '<=0.3'), true);
  assert.equal(S.satisfies('0.3.0-rc.4', '>0.3'), false);
  assert.equal(S.satisfies('0.4.0-rc.1', '<0.4'), false);
  assert.equal(S.satisfies('0.3.0-rc.4', '0.3 - 0.4'), true);
  assert.equal(S.satisfies('1.0.0-rc.1', '1 - 1'), true);
  assert.equal(S.satisfies('1.3.0', '^1.2'), true);
  assert.equal(S.satisfies('2.0.0-rc.1', '^1.2'), false);
}

// 2. DSH_HOME normalization matches DSH 0.3 resolveDshHome.
{
  const saved = process.env.DSH_HOME;
  const home = os.homedir();
  try {
    process.env.DSH_HOME = '';
    assert.equal(__internals.resolveDshHome(), path.resolve(home, '.dsh'));
    process.env.DSH_HOME = '   ';
    assert.equal(__internals.resolveDshHome(), path.resolve(home, '.dsh'));
    process.env.DSH_HOME = '~';
    assert.equal(__internals.resolveDshHome(), path.resolve(home));
    process.env.DSH_HOME = '~\\synthetic-dsh-home';
    assert.equal(__internals.resolveDshHome(), path.resolve(home, 'synthetic-dsh-home'));
    process.env.DSH_HOME = 'relative-home';
    assert.equal(__internals.resolveDshHome(), path.resolve('relative-home'));
    process.env.DSH_HOME = path.join(root, 'abs-home');
    assert.equal(__internals.resolveDshHome(), path.join(root, 'abs-home'));
  } finally {
    if (saved === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = saved;
  }
}

// 3. sameOrigin accepts the localhost alias while the server reports 127.0.0.1.
{
  const server = { getOrigin: () => 'http://127.0.0.1:4512' };
  const req = (origin, host) => ({ headers: { ...(origin ? { origin } : {}), ...(host ? { host } : {}) } });
  assert.equal(__internals.sameOrigin(req(undefined, '127.0.0.1:4512'), server), true);
  assert.equal(__internals.sameOrigin(req('http://localhost:4512', 'localhost:4512'), server), true);
  assert.equal(__internals.sameOrigin(req('http://127.0.0.1:4512', '127.0.0.1:4512'), server), true);
  assert.equal(__internals.sameOrigin(req('http://evil.example:4512', 'localhost:4512'), server), false);
  assert.equal(__internals.sameOrigin(req('http://localhost:9999', 'localhost:4512'), server), false);
  assert.equal(__internals.sameOrigin(req('http://evil.example:4512', 'evil.example:4512'), server), false, 'DNS rebinding with matching evil Origin and Host must be refused');
  assert.equal(__internals.sameOrigin(req('http://evil.example:9999', 'evil.example:9999'), server), false);
  assert.equal(__internals.sameOrigin(req('http://127.0.0.1:4512', 'localhost:4512'), server), false, 'Origin/Host authority mismatch refused');
  assert.equal(__internals.sameOrigin(req('not a url', 'localhost:4512'), server), false);
  assert.equal(__internals.sameOrigin(req('http://127.0.0.1:4512'), server), true, 'no Host header falls back to getOrigin');
  const otherServer = { getOrigin: () => 'https://public.example:8443' };
  assert.equal(__internals.sameOrigin(req('https://public.example:8443', 'public.example:8443'), otherServer), true);
  assert.equal(__internals.sameOrigin(req('https://localhost:8443', 'localhost:8443'), otherServer), false, 'loopback alias is only accepted when the bound host is loopback');
}

// 4. Replacing webServer re-registers the route on the new instance.
{
  const savedHome = process.env.DSH_HOME;
  process.env.DSH_HOME = path.join(root, 'compat-home');
  try {
    const calls = [];
    const makeServer = name => ({ register(route) { calls.push(['register', name, route.path]); return () => calls.push(['dispose', name, route.path]); } });
    const servers = { one: makeServer('one'), two: makeServer('two') };
    let current = servers.one;
    const handlers = new Map();
    const ctx = {
      get(name) { return name === 'webServer' ? current : undefined; },
      on(name, fn) { const list = handlers.get(name) ?? []; list.push(fn); handlers.set(name, list); return () => {}; },
      effect(fn) { fn(); },
    };
    apply(ctx, {});
    assert.deepEqual(calls, [['register', 'one', '/plugins/dsh-environment-packer']]);
    current = servers.two;
    for (const fn of handlers.get('internal/service') ?? []) fn('webServer', servers.two);
    assert.deepEqual(calls, [
      ['register', 'one', '/plugins/dsh-environment-packer'],
      ['dispose', 'one', '/plugins/dsh-environment-packer'],
      ['register', 'two', '/plugins/dsh-environment-packer'],
    ]);
    for (const fn of handlers.get('internal/service') ?? []) fn('webServer', servers.two);
    assert.equal(calls.length, 3, 'same server instance is not re-registered twice');
  } finally {
    if (savedHome === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = savedHome;
  }
}

// 5. Installed version resolution: Desktop asar, argv-embedded asar, and synthetic asar fallback.
{
  // Build a tiny valid asar with dsh/package.json {"version":"0.3.0-rc.4"}.
  const asarPath = path.join(root, 'app.asar');
  const content = Buffer.from(JSON.stringify({ name: '@deepseek-ai/dsh', version: '0.3.0-rc.4' }));
  const header = Buffer.from(JSON.stringify({ files: { dsh: { files: { 'package.json': { size: content.length, offset: '0' } } } } }));
  const headerSize = 8 + header.length; // 4 (uint32) + 4 (headerSize field) + json size + json
  const head = Buffer.alloc(16);
  head.writeUInt32LE(4, 0);
  head.writeUInt32LE(headerSize, 4);
  head.writeUInt32LE(4, 8);
  head.writeUInt32LE(header.length, 12);
  fs.writeFileSync(asarPath, Buffer.concat([head, header, content]));
  assert.equal(readAsarVersion(asarPath), '0.3.0-rc.4');
  const appRoot = path.join(root, 'fake-app');
  fs.mkdirSync(path.join(appRoot, 'resources'), { recursive: true });
  fs.copyFileSync(asarPath, path.join(appRoot, 'resources', 'app.asar'));
  assert.equal(resolveDshVersion({ appRoot, execPath: path.join(root, 'node.exe'), argv: ['node'] }), '0.3.0-rc.4');
  // execPath anchor (Desktop/Electron): dirname(execPath)/resources/app.asar
  assert.equal(resolveDshVersion({ execPath: path.join(appRoot, 'DeepSeek Harness.exe'), argv: ['exe'] }), '0.3.0-rc.4');
  // argv anchor (CLI launched with embedded app.asar path), even when execPath is system node.
  assert.equal(resolveDshVersion({ execPath: path.join(root, 'node.exe'), argv: ['node', path.join(appRoot, 'resources', 'app.asar', 'dsh', 'node_modules', '@deepseek-ai', 'dsh-desktop-host', 'lib', 'cli.js')] }), '0.3.0-rc.4');
  assert.equal(resolveDshVersion({ appRoot: path.join(root, 'missing'), execPath: path.join(root, 'node.exe'), argv: ['node'] }), null);
}

console.log(JSON.stringify({ status: 'PASS', checks: 5 }));
