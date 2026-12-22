import assert from 'node:assert/strict';

// Synthetic-record layout contract for the "记录与帮助" page.
// The visual box metrics (max-height / internal scroll / 0-1-3-10-100 records)
// are measured in a real headless browser; this suite locks the DOM structure,
// the CSS contract and that every record keeps its actions.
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
    hooks.lastDeps[i] = [...effect.deps];
    const result = effect.fn();
    hooks.cleanups[i] = typeof result === 'function' ? result : null;
  }
}

const store = new Map();
globalThis.window = {
  __ModuleLoader__: { load: (module) => { globalThis.__loaded = module; } },
  addEventListener() {}, removeEventListener() {},
  matchMedia: () => ({ matches: false }),
};
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { clipboard: { writeText: async () => {} } } });
globalThis.document = {
  hidden: false,
  body: { appendChild() {}, removeChild() {} },
  createElement: () => ({ value: '', select() {}, remove() {} }),
  execCommand: () => false,
};
globalThis.localStorage = { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, String(value)) };

await import('../client.js');
const exported = globalThis.__loaded.factory((name) => {
  if (name === 'react') return React;
  throw new Error(`unexpected module: ${name}`);
});
let registered;
exported.apply({ slots: { inject: (name, factory) => factory(), register: (options, component) => { registered = { options, component }; return () => {}; } } });

let defaults = null;
globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => defaults });
const render = () => { hooks.index = 0; hooks.effects = []; return registered.component(); };

function walk(node, visit, parents = []) {
  if (Array.isArray(node)) { for (const child of node) walk(child, visit, parents); return; }
  if (!node || typeof node !== 'object') return;
  visit(node, parents);
  const next = [...parents, node];
  if (node.children) for (const child of node.children) walk(child, visit, next);
}
const nodes = (tree) => { const out = []; walk(tree, (node, parents) => out.push({ node, parents })); return out; };
const text = node => typeof node === 'string' ? node
  : Array.isArray(node) ? node.map(text).join('')
  : node && typeof node === 'object' ? (node.type === 'style' ? '' : text(node.children)) : '';
const hasClass = (node, name) => typeof node?.props?.className === 'string' && node.props.className.split(/\s+/).includes(name);

const record = index => ({
  id: `synthetic-${String(index).padStart(3, '0')}`,
  record: 'available', phase: 'success', files: 20000 - index, error: null,
  result: {
    outcome: 'success', target: `C:\\Synthetic\\DSH-Backup-2026-${String(index).padStart(4, '0')}`,
    bytes: 700000000 - index, files: 20000 - index, sessions: 28, verified: true, integrity: 'verified',
    completedAt: Date.parse('2026-12-22T04:00:45Z') - index * 3600000,
    details: { verified: true, files: 20000 - index, bytes: 700000000, sessions: 28, domains: [], gaps: [], credentials: { excluded: 2, redacted: 1 } },
  },
});
const makeDefaults = count => ({
  ok: true, version: '0.8.1', profileDirectory: 'C:\\Synthetic\\.dsh\\profiles\\desktop',
  directory: 'C:\\Synthetic', suggestedFolder: 'C:\\Synthetic\\DSH-Backup-20261222-120000',
  taskOverview: { state: 'no-lock', current: null, history: Array.from({ length: count }, (_, index) => record(index)), displayOnly: true },
});
const settle = async () => { for (let i = 0; i < 8; i += 1) await new Promise(resolve => setImmediate(resolve)); };
const showRecords = () => {
  const tree = render();
  const tab = nodes(tree).map(entry => entry.node).find(node => node.type === 'button' && node.props.role === 'tab' && text(node).trim() === '记录与帮助');
  assert.ok(tab, 'records tab must exist');
  tab.props.onClick();
  return render();
};

// 1. CSS contract: bounded list, internal scroll, compact margins, narrow breakpoint.
{
  const tree = render();
  const css = [].concat(tree.children).find(child => child && child.type === 'style').children.join('');
  assert.match(css, /\.ep-history\{[^}]*max-height:min\(648px,72vh\)/, 'history list needs a bounded max-height sized for about three records');
  assert.match(css, /\.ep-history\{[^}]*overflow-y:auto/, 'history list must scroll internally');
  assert.match(css, /\.ep-history\{[^}]*display:flex/, 'history list keeps record cards stacked with a stable gap');
  assert.match(css, /\.ep-history>\.ep-panel\{[^}]*margin:0/, 'record cards inside the list must not add outer margins');
  assert.match(css, /@media\(max-width:600px\)\{[\s\S]*?\.ep-history\{max-height:min\(792px,72vh\)\}/, 'narrow host windows get a taller bounded list');
}

for (const count of [0, 1, 3, 10, 100]) {
  hooks.state.length = 0; hooks.refs.length = 0; hooks.memo.length = 0; hooks.lastDeps.length = 0; hooks.cleanups.length = 0;
  store.clear();
  defaults = makeDefaults(count);
  const loading = render();
  flushEffects();
  await settle();
  const tree = showRecords();

  const all = nodes(tree);
  const histories = all.filter(entry => hasClass(entry.node, 'ep-history'));
  const guides = all.filter(entry => entry.node.type === 'div' && hasClass(entry.node, 'ep-panel') && text(entry.node).includes('如何使用备份'));
  assert.equal(guides.length, 1, `count=${count}: usage guide must render exactly once`);
  const guide = guides[0];
  assert.equal(guide.parents.some(parent => hasClass(parent, 'ep-history')), false, `count=${count}: usage guide must stay outside the history scroll container`);

  if (count === 0) {
    assert.equal(histories.length, 0, 'no history container when there are no records');
    assert.match(text(tree), /暂无备份记录/, 'empty state stays available');
    assert.equal(all.some(entry => entry.node.type === 'button' && text(entry.node).trim() === '打开文件夹'), false);
    continue;
  }

  assert.equal(histories.length, 1, `count=${count}: exactly one history scroll container`);
  const history = histories[0].node;
  const cards = (history.children || []).flatMap(child => Array.isArray(child) ? child : [child]).filter(child => child && typeof child === 'object');
  assert.equal(cards.length, count, `count=${count}: every record stays in the history list`);
  assert.ok(cards.every(card => hasClass(card, 'ep-panel')), `count=${count}: record cards keep the panel styling`);
  assert.equal(all.filter(entry => entry.node.type === 'button' && text(entry.node).trim() === '打开文件夹').length, count, `count=${count}: every successful record keeps its open-folder action`);
  assert.equal(all.some(entry => entry.node.type === 'button' && text(entry.node).trim() === '复制恢复指令'), true, `count=${count}: guide copy action remains available`);
  assert.equal(all.filter(entry => entry.node.type === 'button' && entry.node.props.role === 'tab').length, 2, `count=${count}: both tabs remain`);
  for (const r of Array.from({ length: Math.min(count, 5) }, (_, index) => record(index))) {
    assert.ok(text(history).includes(r.result.target), `count=${count}: record ${r.id} keeps its backup path`);
  }
  // The order is: history list first, then the usage guide and notice.
  const view = all.find(entry => hasClass(entry.node, 'ep-view'));
  const orderedChildren = (view.node.children || []).flatMap(child => Array.isArray(child) ? child : [child]).filter(child => child && typeof child === 'object');
  const historyIndex = orderedChildren.findIndex(child => hasClass(child, 'ep-history'));
  const guideIndex = orderedChildren.findIndex(child => child.type === 'div' && hasClass(child, 'ep-panel') && text(child).includes('如何使用备份'));
  assert.ok(historyIndex >= 0 && guideIndex > historyIndex, `count=${count}: usage guide follows the history list as a sibling`);
}

console.log('PASS history layout structure: synthetic 0/1/3/10/100 records, bounded scroll container, actions preserved, guide outside');
