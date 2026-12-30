import assert from 'node:assert/strict';

// Minimal React stand-ins. Effects are run explicitly so the component stays a
// pure function of state and the fetch contract stays visible to the test.
const hooks = { state: [], refs: [], memo: [], index: 0, effects: [], lastDeps: [], cleanups: [] };
const React = {
  createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
  useState: (initial) => {
    const slot = hooks.index++;
    if (!(slot in hooks.state)) hooks.state[slot] = typeof initial === 'function' ? initial() : initial;
    return [hooks.state[slot], (value) => { hooks.state[slot] = typeof value === 'function' ? value(hooks.state[slot]) : value; }];
  },
  useRef: (initial) => {
    const slot = hooks.index++;
    if (!(slot in hooks.refs)) hooks.refs[slot] = { current: initial };
    return hooks.refs[slot];
  },
  useCallback: (fn) => {
    const slot = hooks.index++;
    if (!(slot in hooks.memo)) hooks.memo[slot] = fn;
    return hooks.memo[slot];
  },
  useEffect: (fn, deps = []) => {
    const slot = hooks.index++;
    hooks.effects[slot] = { fn, deps };
  },
};
function flushEffects() {
  for (let i = 0; i < hooks.effects.length; i += 1) {
    const effect = hooks.effects[i];
    if (!effect) continue;
    const prev = hooks.lastDeps[i];
    const changed = !prev || prev.length !== effect.deps.length || effect.deps.some((value, j) => value !== prev[j]);
    if (!changed) continue;
    if (hooks.cleanups[i]) { try { hooks.cleanups[i](); } catch {} }
    hooks.lastDeps[i] = [...effect.deps];
    const result = effect.fn();
    hooks.cleanups[i] = typeof result === 'function' ? result : null;
  }
}

const intervals = new Map();
let nextInterval = 1;
globalThis.setInterval = (fn, ms) => { const id = nextInterval++; intervals.set(id, { fn, ms }); return id; };
globalThis.clearInterval = id => { intervals.delete(id); };
const tickPoll = () => { for (const { fn } of intervals.values()) fn(); };

const store = new Map();
globalThis.window = {
  __ModuleLoader__: { load: (module) => { globalThis.__loaded = module; } },
  addEventListener() {}, removeEventListener() {},
  matchMedia: () => ({ matches: false }),
};
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { clipboard: { writeText: async (text) => { globalThis.__clipboard.push(text); } } } });
globalThis.__clipboard = [];
globalThis.document = {
  hidden: false,
  body: { appendChild() {}, removeChild() {} },
  createElement: () => ({ value: '', select() {}, remove() {} }),
  execCommand: () => false,
};
globalThis.localStorage = { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, String(value)) };

await import('../client.js');
const loaded = globalThis.__loaded;
assert.ok(loaded, 'client bundle did not call __ModuleLoader__.load');
assert.equal(loaded.id, 'dsh-environment-packer');
const exported = loaded.factory((name) => {
  if (name === 'react') return React;
  throw new Error(`unexpected module: ${name}`);
});
let registered;
const ctx = { slots: { inject: (name, factory) => factory(), register: (options, component) => { registered = { options, component }; return () => {}; } } };
exported.apply(ctx);
assert.equal(registered.options.name, 'settings.section');
assert.equal(registered.options.id, 'environment-packer');
assert.equal(registered.options.order, 60);
assert.equal(registered.options.label, '环境备份');

const render = () => { hooks.index = 0; hooks.effects = []; return registered.component(); };
function nodes(value) {
  if (Array.isArray(value)) return value.flatMap(nodes);
  if (!value || typeof value !== 'object') return [];
  if (value.type === 'style') return [];
  return [value, ...nodes(value.children)];
}
const text = node => typeof node === 'string' ? node
  : Array.isArray(node) ? node.map(text).join('')
  : node && typeof node === 'object' ? (node.type === 'style' ? '' : text(node.children)) : '';
const pageText = () => text(render());
const buttons = () => nodes(render()).filter(node => node.type === 'button');
const button = label => buttons().find(node => text(node).trim() === label || text(node).includes(label));
const tabs = () => buttons().filter(node => node.props.role === 'tab');
const tab = name => tabs().find(node => text(node) === name);
const input = type => nodes(render()).find(node => node.type === 'input' && node.props.type === type);

const responses = [], requests = [];
const reply = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
const originalFetch = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  requests.push({ url, ...init });
  assert.ok(responses.length, `unexpected request ${url}`);
  const next = responses.shift();
  return typeof next === 'function' ? next() : next;
};
const settle = async () => { for (let i = 0; i < 8; i += 1) await new Promise(resolve => setImmediate(resolve)); };

const target = 'C:\\Users\\Demo\\Documents\\DSH-Backup-20261222-120000';
const preflightOk = {
  ok: true, readOnly: true, checkedAt: '2026-12-22T04:00:00.000Z', target,
  estimate: { bytes: null, files: null, sessions: 28, approximate: true, known: false },
  categories: [
    { id: 'sessions', label: '历史会话与附件', files: null, bytes: null, known: false },
    { id: 'plugins', label: '插件及持久化数据', files: null, bytes: null, known: false },
    { id: 'user', label: '用户配置、Agent 指令、Memory、Skills 与工作区数据', files: null, bytes: null, known: false },
  ],
  checks: [
    { id: 'source', label: '源目录可访问', status: 'ok' },
    { id: 'target-writable', label: '目标目录可写入', status: 'ok' },
    { id: 'space', label: '磁盘空间充足', status: 'ok' },
    { id: 'conflict', label: '未发现目录冲突', status: 'ok' },
  ],
  warnings: [{ code: 'CREDENTIALS_EXCLUDED', message: '已识别的凭据配置不会纳入备份。', detail: '2 个凭据文件不会被备份' }],
  blocking: [],
};
const baseDefaults = { ok: true, version: '0.8.4', profileDirectory: 'C:\\Users\\Demo\\.dsh\\profiles\\desktop', directory: 'C:\\Users\\Demo\\Documents', suggestedFolder: target };
const historyOverview = {
  state: 'no-lock', current: null,
  history: [{
    id: 'synthetic-success', record: 'available', phase: 'success', files: 24941, error: null,
    result: {
      outcome: 'success', target, bytes: 754974720, files: 24941, sessions: 28, verified: true, integrity: 'verified',
      completedAt: Date.parse('2026-12-22T04:00:45Z'),
      details: { verified: true, files: 24941, bytes: 754974720, sessions: 28, domains: [], gaps: [], credentials: { excluded: 2, redacted: 1 } },
    },
  }, {
    id: 'synthetic-failed', record: 'available', phase: 'failed', files: 0, error: 'TARGET_VOLUME_FULL',
    result: { outcome: 'failed', target: null, bytes: null, files: 0, sessions: null, verified: false, integrity: 'unconfirmed', completedAt: Date.parse('2026-12-21T03:00:00Z') },
  }],
};
try {
  // 1. Initial render never starts a backup or fetch by itself.
  const initial = pageText();
  const styleNode = render().children.find(child => child && child.type === 'style');
  const cssText = [].concat(styleNode.children).join('');
  assert.match(cssText, /\.ep-page\{[^}]*background:transparent/, 'page wrapper must not paint an extra gray backdrop inside the host settings panel');
  assert.ok(!/\.ep-page\{[^}]*background:var\(--bg\)/.test(cssText), 'gray page backdrop must stay removed');
  assert.match(cssText, /\.ep-main\{[^}]*background:var\(--surface\)/, 'inner content card keeps its confirmed surface');
  assert.match(cssText, /\.ep \.ep-panel\{/, 'inner functional panels keep their border hierarchy');
  assert.equal(requests.length, 0);
  assert.deepEqual(tabs().map(text), ['备份', '记录与帮助']);
  assert.equal(tab('备份').props['aria-selected'], true);
  for (const phrase of ['环境备份', '0.8.4', '尽可能完整地备份，按你的意愿恢复。', '当前 Profile', '本地环境', '完整环境备份',
    '将会话、用户资料、Agent 指令、插件及配置保存为 Agent 可直接读取的环境文件夹。', '创建备份',
    '备份前先检查环境与保存位置；正式备份需要正常退出 DSH。', '最近一次备份', '查看全部',
    '备份会过滤已识别的凭据配置，但仍可能包含私人会话、用户资料及插件数据。请妥善保管，不要公开分享。',
    '备份完成后，将备份文件夹提供给目标环境的 Agent，即可按需恢复。', '查看记录与帮助 →']) {
    assert.ok(initial.includes(phrase), `home missing copy: ${phrase}`);
  }
  for (const forbidden of ['设计原型', '示例记录', '立即恢复', '完整环境备份（离线）', '使用帮助']) {
    assert.ok(!initial.includes(forbidden), `prototype/old copy leaked: ${forbidden}`);
  }

  // 2. Defaults load fills the real profile/version and empty recent state.
  responses.push(reply({ ...baseDefaults, taskOverview: { state: 'no-records', current: null, history: [] } }));
  flushEffects(); await settle();
  const loadedText = pageText();
  for (const phrase of ['0.8.4', 'desktop', '当前 Profile', '本地环境', '暂无备份记录', '完成备份后可在这里查看最近一次备份。']) {
    assert.ok(loadedText.includes(phrase), `loaded home missing: ${phrase}`);
  }

  // 3. Create backup opens prep and starts a read-only preflight.
  responses.push(reply({ ok: true, version: '0.8.4', preflight: preflightOk }));
  button('创建备份').props.onClick();
  await settle();
  const prepText = pageText();
  for (const phrase of ['备份准备', '预检为快速只读检查，立即完成；DSH 完全退出后仍会执行正式盘点与校验。', '准备阶段', '保存位置', '选择文件夹',
    '预计备份范围', '未知', '28', '预计大小', '预计文件', '会话', '预检只做快速目录计数',
    '历史会话与附件', '插件及持久化数据', '用户配置、Agent 指令、Memory、Skills 与工作区数据',
    '预检结果', '源目录可访问', '目标目录可写入', '磁盘空间充足', '未发现目录冲突',
    '已识别的凭据配置不会纳入备份。', '预检为只读操作，不会修改源数据或提前创建正式备份。',
    '备份前须知', '请保存未完成的工作，并停止相关外部数据库及其他写入程序。启动助手后，须通过菜单或托盘正常退出所有 DSH 实例。人工确认不能绕过进程检测。',
    '备份可能包含私人数据；已识别凭据配置将被过滤。不会覆盖已有备份。文件校验不等于恢复验证。',
    '我已了解上述事项，并明确授权本次完整离线环境备份。', '取消', '启动备份助手']) {
    assert.ok(prepText.includes(phrase), `prep missing: ${phrase}`);
  }
  assert.equal(tabs().filter(t => t.props['aria-selected']).length, 0, 'prep is a sub-view without an active top tab');
  assert.match(requests.at(-1).url, /\/preflight$/);
  assert.deepEqual(JSON.parse(requests.at(-1).body), {
    directory: 'C:\\Users\\Demo\\Documents', folderName: 'DSH-Backup-20261222-120000',
    clientPreferences: { 'dsh-chat-comfort.settings.v1': { enabled: true, density: 'comfortable' } },
  });
  assert.equal(button('启动备份助手').props.disabled, true, 'launch is disabled before authorization');
  assert.equal(input('checkbox').props.checked, false);

  // 4. Authorization enables launch, and the request carries the explicit flag.
  input('checkbox').props.onChange({ target: { checked: true } });
  render();
  assert.equal(button('启动备份助手').props.disabled, false);
  assert.equal(input('checkbox').props.checked, true);

  // 5. Launch hands off; home reflects the real running task state.
  const runningOverview = {
    state: 'lock-present',
    current: { id: 'synthetic-task', record: 'available', phase: 'waiting', files: 0, error: null, result: null },
    history: [],
  };
  responses.push(reply({ ok: true, taskId: 'synthetic-task', target }, 202));
  responses.push(reply({ ...baseDefaults, taskOverview: runningOverview }));
  button('启动备份助手').props.onClick();
  await settle();
  const launchRequest = requests.find(r => /\/cold-backup$/.test(r.url));
  assert.ok(launchRequest, 'cold-backup request missing');
  assert.deepEqual(JSON.parse(launchRequest.body), {
    directory: 'C:\\Users\\Demo\\Documents', folderName: 'DSH-Backup-20261222-120000', authorized: true,
    clientPreferences: { 'dsh-chat-comfort.settings.v1': { enabled: true, density: 'comfortable' } },
  });
  let homeText = pageText();
  assert.ok(homeText.includes('等待 DSH 正常退出'), 'home reflects the real task phase');
  assert.ok(homeText.includes('任务进行中'));
  flushEffects();
  assert.ok(intervals.size >= 1, 'running task arms the silent poll');

  // 6. Polling refreshes the overview: recent success and records use real data.
  responses.push(reply({ ...baseDefaults, taskOverview: historyOverview }));
  tickPoll();
  await settle();
  homeText = pageText();
  assert.ok(homeText.includes('✓ 完整性校验通过'));
  assert.ok(homeText.includes('720.00 MB · 24,941 个文件'));

  tab('记录与帮助').props.onClick();
  render();
  tab('记录与帮助').props.onClick();
  const records = pageText();
  for (const phrase of ['记录与帮助', '查看最近 5 次备份记录，了解如何在目标环境中恢复。', '完整环境备份', '✓ 校验通过', target, '打开文件夹', '备份失败', '错误码 TARGET_VOLUME_FULL',
    '如何使用备份', '无需安装恢复器，也无需提前安装本插件。', '将完整备份文件夹复制到目标电脑。',
    '打开 DeepSeek Harness，将备份文件夹路径提供给 Agent。', '发送以下指令，由 Agent 检查环境并完成恢复。',
    '请读取这个 DSH 环境备份文件夹，并根据本机实际环境完成恢复。遇到无法确定的事项，请暂停并询问我。', '复制恢复指令',
    '备份可能包含私人会话、附件及第三方插件数据，请妥善保管。目标环境中的 API Key 等凭据需要重新配置。']) {
    assert.ok(records.includes(phrase), `records/help missing: ${phrase}`);
  }
  assert.ok(!records.includes('以上记录为设计演示数据'), 'prototype demo note must not ship');
  const openBtn = buttons().find(node => text(node).trim() === '打开文件夹');
  responses.push(reply({ ok: true, path: target }));
  await openBtn.props.onClick();
  assert.match(requests.at(-1).url, /\/open-folder$/);
  assert.deepEqual(JSON.parse(requests.at(-1).body), { taskId: 'synthetic-success' });

  const copyBtn = buttons().find(node => text(node).trim() === '复制恢复指令');
  await copyBtn.props.onClick();
  await settle();
  assert.equal(globalThis.__clipboard.at(-1), '请读取这个 DSH 环境备份文件夹，并根据本机实际环境完成恢复。遇到无法确定的事项，请暂停并询问我。');
  assert.ok(text(render()).includes('已复制'));

  // 7. Independent theme system is removed: follows host tokens and never renders a theme toggle.
  assert.equal(buttons().some(node => text(node).trim() === '切换主题'), false, 'theme toggle button must be removed');
  store.set('dsh-packer.ui.theme', 'dark');
  const root = render();
  assert.equal(root.props.className, 'ep', 'independent ep-dark class and localStorage theme must be ignored');
  assert.ok(!cssText.includes('.ep-dark'), 'ep-dark CSS rules must be removed');
  for (const stale of ['#eef0f4', '#171920', '#23262f', '#4f60ed', '#9aa6ff', '#dce0e7']) {
    assert.ok(!cssText.includes(stale), `hardcoded legacy palette leaked: ${stale}`);
  }
  assert.match(cssText, /var\(--dsw-alias-bg-layer-1/);
  assert.match(cssText, /var\(--dsw-alias-label-primary/);
  assert.match(cssText, /var\(--dsw-alias-button-primary-fill/);

  // 8. Folder picker resets authorization and preflight updates; blocking disables launch.
  tab('备份').props.onClick(); render();
  responses.push(reply({
    ok: true, version: '0.8.4',
    preflight: {
      ...preflightOk, ok: false,
      checks: preflightOk.checks.map(c => c.id === 'conflict' ? { ...c, status: 'error', detail: '目标文件夹已存在，请重新选择；不会覆盖已有备份。' } : c),
      blocking: [{ code: 'TARGET_EXISTS', message: '目标文件夹已存在，请重新选择；不会覆盖已有备份。' }],
    },
  }));
  button('创建备份').props.onClick();
  await settle();
  const blocked = pageText();
  assert.ok(blocked.includes('目标文件夹已存在'));
  input('checkbox').props.onChange({ target: { checked: true } }); render();
  assert.equal(button('启动备份助手').props.disabled, true, 'blocking preflight disables launch even after authorization');

  responses.push(reply({ ok: true, directory: 'E:\\Backups', suggestedFolder: 'E:\\Backups\\DSH-Backup-20261222-130000' }));
  responses.push(reply({ ok: true, preflight: { ...preflightOk, target: 'E:\\Backups\\DSH-Backup-20261222-130000' } }));
  button('选择文件夹').props.onClick();
  await settle();
  const pickText = pageText();
  assert.ok(pickText.includes('E:\\Backups\\DSH-Backup-20261222-130000'));
  assert.equal(input('checkbox').props.checked, false, 'changing destination re-requires authorization');
  assert.equal(button('启动备份助手').props.disabled, true);
  assert.match(requests.at(-2).url, /\/choose-folder$/);

  // Cancelled picker does not change the target or start a preflight.
  const preflightCount = requests.filter(r => /\/preflight$/.test(r.url)).length;
  responses.push(reply({ ok: false, cancelled: true }));
  button('选择文件夹').props.onClick();
  await settle();
  assert.equal(requests.filter(r => /\/preflight$/.test(r.url)).length, preflightCount);
  assert.ok(pageText().includes('E:\\Backups\\DSH-Backup-20261222-130000'));

  // Cancel returns home without touching the backend.
  const countBeforeCancel = requests.length;
  button('取消').props.onClick();
  render();
  assert.equal(requests.length, countBeforeCancel);
  assert.ok(pageText().includes('完整环境备份'));

  // 9. Prep copy shows unknown instead of fabricated numbers when scan is unavailable.
  responses.push(reply({
    ok: true, preflight: {
      ok: false, readOnly: true, checkedAt: '2026-12-22T05:00:00.000Z', target,
      estimate: { bytes: null, files: null, sessions: null, approximate: true, known: false },
      categories: [{ id: 'sessions', label: '历史会话与附件', files: null, bytes: null, known: false }],
      checks: [{ id: 'source', label: '源目录不可访问', status: 'error', detail: '源数据目录不可访问。' }],
      warnings: [], blocking: [{ code: 'SOURCE_UNAVAILABLE', message: '源数据目录不可访问。' }],
    },
  }));
  button('创建备份').props.onClick();
  await settle();
  const unknownText = pageText();
  assert.ok(unknownText.includes('未知'), 'unknown estimates are labelled explicitly');
  assert.ok(unknownText.includes('源目录不可访问'));

  console.log(JSON.stringify({ status: 'PASS', checks: 54, tabs: 2, screens: ['home', 'records', 'prep'] }));
} finally {
  globalThis.fetch = originalFetch;
  delete globalThis.window;
  delete globalThis.navigator;
  delete globalThis.document;
  delete globalThis.localStorage;
}
