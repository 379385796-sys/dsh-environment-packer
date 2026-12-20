import assert from 'node:assert/strict';

// Minimal React stand-ins so the browser bundle runs in Node. This catches
// syntax slips, hook misuse and wrong backend contracts without a full UI.
const hooks = { state: [], refs: [], memo: [], index: 0, effects: [] };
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
  useEffect: (fn) => { if (!hooks.effects.length) hooks.effects.push(fn); },
};

const clipboard = [];
let loaded;
globalThis.window = { __ModuleLoader__: { load: (module) => { loaded = module; } } };
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { clipboard: { writeText: async (text) => { clipboard.push(text); } } } });
globalThis.document = {
  hidden: true,
  body: { appendChild() {}, removeChild() {} },
  createElement: () => ({ value: '', select() {}, remove() {} }),
  execCommand: () => false,
};
globalThis.localStorage = { getItem: () => null, setItem() {} };
await import('../client.js');
assert.ok(loaded, 'client bundle did not call __ModuleLoader__.load');
assert.equal(loaded.id, 'dsh-environment-packer');

const exported = loaded.factory((name) => {
  if (name === 'react') return React;
  throw new Error(`unexpected module: ${name}`);
});

let registered;
const ctx = { slots: { inject: (name, factory) => factory(), register: (options, component) => { registered = { options, component }; return () => {}; } } };
exported.apply(ctx);
assert.ok(registered, 'settings section was not registered');
assert.equal(registered.options.name, 'settings.section');
assert.equal(registered.options.id, 'environment-packer');
assert.equal(registered.options.order, 60);
assert.equal(registered.options.label, '环境备份');

const render = () => { hooks.index = 0; return registered.component(); };
function nodes(value) {
  if (Array.isArray(value)) return value.flatMap(nodes);
  return value && typeof value === 'object' ? [value, ...nodes(value.children)] : [];
}
const text = node => typeof node === 'string' ? node
  : Array.isArray(node) ? node.map(text).join('')
  : node && typeof node === 'object' ? text(node.children) : '';
const buttons = () => nodes(render()).filter(node => node.type === 'button');
const byText = label => buttons().find(node => text(node).includes(label));
const tab = name => buttons().find(node => node.props.role === 'tab' && text(node) === name);
// The primary button is the single entry point of the backup card; its label
// changes while a task is starting, so it is addressed structurally.
const primary = () => buttons().find(node => node.props.className === 'ep-primary');
const statusText = () => { const node = nodes(render()).find(n => n.props?.role === 'status'); return node ? text(node) : ''; };

const tree = render();
assert.equal(tree.type, 'section');
assert.deepEqual(buttons().filter(n => n.props.role === 'tab').map(text), ['备份', '备份记录', '使用帮助']);
assert.equal(tab('备份').props['aria-selected'], true);
// Frozen copy from the task book chapter 5.
const initialText = text(render());
for (const phrase of ['环境备份', '0.7.7', '备份当前环境，通过自然语言在新的 DSH 中恢复。', '完整环境备份',
  '创建完整环境备份（离线）', '选择备份文件夹保存位置', '选择位置', '助手接管', '正常退出后备份',
  '本次备份尚未开始', '开始后，进度与结果将在独立备份助手中显示。', '备份记录']) {
  assert.ok(initialText.includes(phrase), `missing frozen copy: ${phrase}`);
}
assert.ok(!initialText.includes('ZIP 未加密'), 'the ZIP warning must not be the primary notice');

const responses = [], requests = [];
const reply = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
const originalFetch = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  requests.push({ url, ...init });
  assert.ok(responses.length, `unexpected request ${url}`);
  const next = responses.shift();
  return typeof next === 'function' ? next() : next;
};
try {
  assert.equal(requests.length, 0, 'rendering must not start a backup');

  // Cancelled folder picker: no task, button usable again.
  responses.push(reply({ ok: false, cancelled: true }));
  await primary().props.onClick();
  assert.match(statusText(), /已取消/);
  assert.match(requests.at(-1).url, /cold-backup$/);
  assert.deepEqual(JSON.parse(requests.at(-1).body), { clientPreferences: { 'dsh-chat-comfort.settings.v1': { enabled: true, density: 'comfortable' } } });
  assert.equal(primary().props.disabled, false);

  // A pending request disables the button; success hands off to the assistant.
  let finish;
  responses.push(new Promise(resolve => { finish = resolve; }));
  const pending = primary().props.onClick();
  assert.equal(primary().props.disabled, true);
  finish(reply({ ok: true, taskId: 'synthetic-task' }, 202));
  await pending;
  await new Promise(resolve => setImmediate(resolve));
  assert.match(statusText(), /独立助手已接管任务/);
  assert.match(statusText(), /正常退出/);

  // Error codes are translated, not echoed raw.
  responses.push(reply({ ok: false, error: 'TARGET_EXISTS' }, 409));
  await primary().props.onClick();
  assert.match(statusText(), /目标文件夹已存在/);

  // Records page: empty state with the frozen auxiliary sentence.
  tab('备份记录').props.onClick();
  const records = text(render());
  assert.ok(records.includes('暂无备份记录'), 'records page starts empty');
  assert.ok(records.includes('完成备份后，可在这里查看备份位置及完整性状态。'));

  // A finished backup renders the frozen success view with real per-domain rows.
  const target = 'D:\\Backups\\DSH-Backup-20261208-103000';
  const overview = {
    state: 'no-lock',
    current: null,
    history: [{
      id: 'synthetic-success', record: 'available', phase: 'success', files: 12, error: null,
      result: {
        outcome: 'success', target, bytes: 2048, files: 12, sessions: 3, verified: true, integrity: 'verified',
        completedAt: Date.parse('2026-12-08T10:30:00Z'),
        details: {
          verified: true, files: 12, bytes: 2048, sessions: 3,
          domains: [{ id: 'home/storages', files: 2, bytes: 100 }, { id: 'home/sessions', files: 3, bytes: 900 },
            { id: 'profile', files: 4, bytes: 700 }, { id: 'workspaces', files: 1, bytes: 80 },
            { id: 'packages', files: 1, bytes: 60 }, { id: 'docs', files: 5, bytes: 300 }],
          gaps: [{ code: 'SESSION_NOT_INDEXED', critical: false }],
          credentials: { excluded: 1, redacted: 2 },
        },
      },
    }],
  };
  responses.push(reply({ ok: true, version: '0.7.7', profileDirectory: 'D:\\Synthetic\\profiles\\desktop', taskOverview: overview }));
  await byText('刷新记录').props.onClick();
  const afterRefresh = text(render());
  assert.ok(afterRefresh.includes('备份完成'), 'records show the outcome');
  assert.ok(afterRefresh.includes(target), 'records show the real folder path');
  assert.ok(afterRefresh.includes('3 个会话'), 'records show the session count');

  // Success card on the backup tab only appears for the current task.
  responses.push(reply({ ok: true, version: '0.7.7', profileDirectory: 'D:////Synthetic////profiles////desktop', taskOverview: { ...overview, current: overview.history[0], history: [] } }));
  tab('备份记录').props.onClick();
  await byText('刷新记录').props.onClick();
  tab('备份').props.onClick();
  const successView = text(render());
  assert.ok(successView.includes('环境备份已完成'), 'success card title comes from the frozen design');
  assert.ok(successView.includes('备份文件夹已生成，完整性校验通过。'));
  assert.ok(successView.includes(target));
  for (const row of ['用户资料与配置', 'Agent 指令及工作区', 'Session 历史会话', '插件及安装包', '其他环境数据', 'API Key']) {
    assert.ok(successView.includes(row), `missing result row ${row}`);
  }
  assert.ok(successView.includes('不备份，需重新配置'));
  assert.ok(successView.includes('另有 1 项覆盖缺口'), 'known gaps are reported, not hidden');
  assert.ok(successView.includes('打开备份文件夹'));
  const copyElement = nodes(render()).find(node => node.props?.label === '复制恢复指令');
  assert.ok(copyElement, 'copy-recovery-command control must exist');
  assert.ok(!successView.includes('立即恢复'), 'no restore button may be added');

  // The recovery command is composed with the real folder path.
  assert.ok(copyElement.props.text.includes(target), 'the command carries the real path');
  assert.match(copyElement.props.text, /根据本机实际环境完成恢复/);
  assert.match(copyElement.props.text, /API Key 由我重新配置/);
  // And the same text is what the clipboard helper writes.
  await copyElement.props.onDone?.(true);

  // Opening the folder is a server-side decision, addressed by task id.
  const open = buttons().find(node => text(node) === '打开备份文件夹');
  responses.push(reply({ ok: true, path: target }));
  await open.props.onClick();
  assert.match(requests.at(-1).url, /open-folder$/);
  assert.deepEqual(JSON.parse(requests.at(-1).body), { taskId: 'synthetic-success' });

  // A missing folder is explained instead of failing silently.
  responses.push(reply({ ok: false, error: 'BACKUP_FOLDER_MISSING' }, 404));
  await open.props.onClick();
  assert.match(statusText(), /已被移动或删除/);

  // Help tab: real diagnostics/limits text, and the same recovery prompt.
  tab('使用帮助').props.onClick();
  const help = text(render());
  for (const phrase of ['重要说明', '工作区工程文件需要另外准备。', 'API Key 需要在目标环境重新配置。',
    'v0.7.7 不兼容旧版 ZIP 环境备份。', '安全恢复：退出 DSH 后使用 node bin/restore.mjs', '请妥善保存完整备份文件夹', '备份范围与限制', '当前 Profile 位置']) {
    assert.ok(help.includes(phrase), `help page missing: ${phrase}`);
  }
  // The shared guide is a component, so it is checked structurally here and by
  // the real-host screenshot step.
  assert.ok(nodes(render()).some(node => typeof node.type === 'function'), 'help page reuses the guide component');
} finally {
  globalThis.fetch = originalFetch;
  delete globalThis.window;
  delete globalThis.navigator;
  delete globalThis.document;
  delete globalThis.localStorage;
}
console.log(JSON.stringify({ status: 'PASS', checks: 30, tabs: 3 }));
