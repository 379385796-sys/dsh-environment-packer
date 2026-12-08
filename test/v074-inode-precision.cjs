'use strict';
// Directory identity precision, still relevant to the v0.7.6 walk.
//
// NTFS file ids exceed 2^53, where a Number stops being lossless, so two
// neighbouring ids can read as one value and a healthy tree can look like
// PACKAGE_LINK_CYCLE. The folder scanner keeps the same bigint identity for its
// ancestor stack. Synthetic data only: no real Home, Profile or backup.
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const C = require('../assets/backup-core.cjs');
const SCAN = require('../assets/backup-scan.cjs');
const root = process.env.DSH_PACKER_TEST_ROOT;
if (!root || !path.isAbsolute(root)) throw Error('Explicit isolated test root required');
const realLstat = fs.lstatSync;
const COLLAPSED = 9288674231748432; // > 2^53: an id a Number cannot round-trip

const write = (p, body) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))); };
const checks = [], skipped = [];
const ok = (name, fn) => { fn(); checks.push(name); };

function fixture(name) {
  const dir = fs.mkdtempSync(path.join(root, 'v074-' + name + '-'));
  const home = path.join(dir, 'home'), profile = path.join(home, 'profiles/desktop');
  write(path.join(profile, 'package.json'), { name: 'dsh-profile-desktop', private: true, dependencies: {}, dsh: { profile: { bundles: [] } } });
  write(path.join(profile, 'cordis.patch.yml'), '- id: nothing\n');
  write(path.join(profile, 'node_modules/alpha/package.json'), { name: 'alpha', version: '1.0.0' });
  write(path.join(profile, 'node_modules/alpha/index.js'), 'module.exports=1\n');
  write(path.join(profile, 'node_modules/alpha/src/index.js'), 'module.exports=2\n');
  write(path.join(home, 'AGENTS.md'), '# x\n');
  write(path.join(home, 'sessions/--E-X--/session-s1/session.v4.jsonl'), `${JSON.stringify({ type: 'session', version: 4, id: 'session-s1', cwd: 'E:\\X' })}\n`);
  return { dir, home, profile };
}

// A Stats proxy whose Number identity collapses to one value while the bigint
// form keeps the real, distinct ids: exactly what NTFS looks like above 2^53.
function shadow(st) { return new Proxy(st, { get: (target, key) => key === 'ino' ? COLLAPSED : Reflect.get(target, key, target) }); }

function collectDirs(base, prefix, out = []) {
  if (!fs.existsSync(base)) return out;
  out.push(prefix);
  for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    if (entry.name === '.pnpm' && path.basename(base) === 'node_modules') continue;
    collectDirs(path.join(base, entry.name), `${prefix}/${entry.name}`, out);
  }
  return out;
}

function junction(target, link) {
  try { fs.symlinkSync(target, link, 'junction'); return true; } catch (e) { if (['EPERM', 'ENOTSUP', 'EACCES', 'ENOENT'].includes(e.code)) return false; throw e; }
}

(async () => {
  // ---- 1. Collapsing 64-bit ids are not mistaken for a cycle ----
  const f = fixture('precision'), alpha = path.join(f.profile, 'node_modules/alpha'), alphaSrc = path.join(alpha, 'src');
  let walked;
  try {
    fs.lstatSync = function (target, options) {
      const st = realLstat.apply(fs, arguments);
      return !(options && options.bigint) && (target === alpha || target === alphaSrc) ? shadow(st) : st;
    };
    walked = await SCAN.inventory({ homeDir: f.home, profileDir: f.profile });
  } finally { fs.lstatSync = realLstat; }
  ok('collapsed Number ids no longer abort the walk', () => {
    assert.equal(C.identity(shadow(realLstat(alpha))), C.identity(shadow(realLstat(alphaSrc))));
    assert.notEqual(C.identityExact(alpha), C.identityExact(alphaSrc));
    assert(walked.files.some(x => x.path === 'data/profile/node_modules/alpha/src/index.js'));
  });

  // ---- 2. A real package-root link is materialized and recorded ----
  const linksSupported = (() => { const p = fixture('probe'); const from = path.join(p.dir, 'from'); fs.mkdirSync(from); const l = path.join(p.dir, 'to'); const made = junction(from, l); if (made) fs.unlinkSync(l); return made; })();
  if (!linksSupported) skipped.push('junction tests (volume without junction support)');
  else {
    const p = fixture('package-link'), outside = path.join(p.dir, 'external-pkg');
    write(path.join(outside, 'package.json'), { name: 'external-pkg', version: '2.0.0' });
    write(path.join(outside, 'index.js'), 'module.exports=3\n');
    write(path.join(outside, 'lib', 'x.js'), 'module.exports=4\n');
    assert.equal(junction(outside, path.join(p.profile, 'node_modules/ext')), true);
    const linked = await SCAN.inventory({ homeDir: p.home, profileDir: p.profile });
    ok('a package-root link is materialized with its files and recorded once', () => {
      assert.deepEqual(linked.links.filter(l => l.path === 'data/profile/node_modules/ext'), [{ path: 'data/profile/node_modules/ext', action: 'materialized-package-link' }]);
      assert(linked.files.some(x => x.path === 'data/profile/node_modules/ext/index.js'));
      assert(linked.files.some(x => x.path === 'data/profile/node_modules/ext/lib/x.js'));
    });

    // ---- 3. A link inside package data, and a linked profile root, still fail ----
    const q = fixture('refused');
    write(path.join(q.dir, 'payload', 'secret.txt'), 'x\n');
    junction(path.join(q.dir, 'payload'), path.join(q.profile, 'node_modules/alpha/extra'));
    await assert.rejects(SCAN.inventory({ homeDir: q.home, profileDir: q.profile }), e => e.code === 'SOURCE_LINK_REFUSED');
    checks.push('a link inside package data is still SOURCE_LINK_REFUSED');

    const linkedRoot = path.join(q.dir, 'linked-profile');
    junction(q.profile, linkedRoot);
    await assert.rejects(SCAN.inventory({ homeDir: q.home, profileDir: linkedRoot }), e => e.code === 'REPARSE_REFUSED');
    checks.push('a profile reached through a reparse point is still REPARSE_REFUSED');

    // ---- 4. A genuine cycle is still refused ----
    const cyc = fixture('cycle');
    junction(cyc.profile, path.join(cyc.profile, 'node_modules/alpha/loop'));
    await assert.rejects(SCAN.inventory({ homeDir: cyc.home, profileDir: cyc.profile }), e => ['PACKAGE_LINK_CYCLE', 'SOURCE_LINK_REFUSED'].includes(e.code));
    checks.push('a real cycle is still refused');
  }

  // ---- 5. The walk stays complete: no directory is dropped, ids are unique ----
  const tree = fixture('complete');
  const inventory = await SCAN.inventory({ homeDir: tree.home, profileDir: tree.profile });
  ok('every directory is enumerated and each exact id is unique', () => {
    const expectedProfile = collectDirs(tree.profile, 'data/profile', []).filter(rel => rel !== 'data/profile');
    const expectedHome = collectDirs(path.join(tree.home, 'sessions'), 'data/home/sessions', []);
    const actualProfile = inventory.directories.filter(d => d.startsWith('data/profile/')).sort();
    assert.equal(JSON.stringify(actualProfile), JSON.stringify(expectedProfile.sort()), 'profile directories must match the walk');
    const actualHome = inventory.directories.filter(d => d.startsWith('data/home/sessions')).sort();
    assert.equal(JSON.stringify(actualHome), JSON.stringify(expectedHome.sort()), 'session directories must match the walk');
    const ids = inventory.directories.map(rel => {
      if (rel.startsWith('data/home/')) return C.identityExact(path.join(tree.home, rel.slice('data/home/'.length)));
      if (rel.startsWith('data/profile')) return C.identityExact(path.join(tree.profile, rel.slice('data/profile'.length).replace(/^[\\/]/, '')));
      return null;
    }).filter(Boolean);
    assert.equal(new Set(ids).size, ids.length);
    assert.equal(inventory.files.some(x => x.path === 'data/home/sessions/--E-X--/session-s1/session.v4.jsonl'), true);
    assert.equal(inventory.files.some(x => x.path === 'data/profile/node_modules/alpha/src/index.js'), true);
  });

  fs.writeFileSync(path.join(root, 'v074-inode-precision-result.json'), JSON.stringify({ status: 'PASS', checks, skipped, syntheticOnly: true, realHomeUntouched: true }, null, 2));
  console.log('PASS exact directory identity: ' + checks.length + ' checks' + (skipped.length ? ', skipped: ' + skipped.length : ''));
})().catch(e => { console.error(e); process.exitCode = 1; });
