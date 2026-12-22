// Smoke test for the BUILT package (no test runner, so it also runs on Node 18).
//   node scripts/smoke-dist.mjs             -> tests ../dist next to this script
//   node <path>/smoke-dist.mjs --installed  -> tests `react-lens-cache` installed in the cwd
// Peer dependencies (react, react-dom, react-redux, redux) are resolved from the cwd.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const req = createRequire(join(process.cwd(), 'package.json'));
const distDir = process.argv.includes('--installed')
  ? join(dirname(req.resolve('react-lens-cache/package.json')), 'dist')
  : join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');

const React = req('react');
const { renderToString } = req('react-dom/server');
const { Provider } = req('react-redux');
const redux = req('redux');
const createStore = redux.legacy_createStore ?? redux.createStore;
const h = React.createElement;

const esm = await import(pathToFileURL(join(distDir, 'index.js')).href);
const cjs = req(join(distDir, 'index.cjs'));

const EXPECTED = [
  'LRU', 'LensProvider', 'applyLensEnhancer', 'applyRTKLensEnhancer', 'createEntityLens',
  'createProxySelector', 'createSmartSelector', 'createTypedSmartSelectorHook', 'diffTopLevel',
  'dispatchTransition', 'getLensMetrics', 'logLastDirty', 'resetLensMetrics', 'shallowEqual',
  'useLensConfig', 'useSmartSelector'
];

for (const [format, m] of [['esm', esm], ['cjs', cjs]]) {
  assert.deepEqual(Object.keys(m).filter((k) => k !== 'default' && k !== '__esModule').sort(), EXPECTED, `${format} exports`);

  const reducer = (s = { user: { name: 'client' }, other: { n: 0 } }, a) =>
    a.type === 'inc' ? { ...s, other: { n: s.other.n + 1 } } : s;
  const store = createStore(reducer, m.applyLensEnhancer());
  function Name() {
    return h('b', null, m.useSmartSelector((s) => s.user.name));
  }
  const tree = (props) => h(Provider, { store, ...props }, h(m.LensProvider, null, h(Name)));
  assert.equal(renderToString(tree({})), '<b>client</b>', `${format} SSR`);
  assert.equal(renderToString(tree({ serverState: { user: { name: 'server' } } })), '<b>server</b>', `${format} serverState`);

  store.dispatch({ type: 'inc' });
  assert.deepEqual(m.getLensMetrics(store).sliceDirtyCounts, { other: 1 }, `${format} metrics`);
  m.resetLensMetrics(store);
  assert.equal(m.getLensMetrics(store).totalDispatches, 0, `${format} reset`);

  let runs = 0;
  const sel = m.createProxySelector((s) => { runs++; return s.user.name; });
  const s1 = Object.freeze({ user: Object.freeze({ name: 'a' }), other: 1 });
  sel(s1);
  sel(Object.freeze({ ...s1, other: 2 }));
  assert.equal(runs, 1, `${format} proxy selector reuse`);

  const lens = m.createEntityLens('todos');
  const todos = { ids: ['a'], entities: { a: { id: 'a' } } };
  const all = lens.selectAll({ todos });
  assert.equal(lens.selectAll({ todos: { ...todos, status: 'loading' } }), all, `${format} entity lens memo`);
  assert.notEqual(lens.selectAll({ todos: { ...todos, entities: { a: { id: 'a' } } } }), all);

  const smart = m.createSmartSelector((a, b) => a + b);
  assert.equal(smart(1, 2), 3);
  assert.equal(smart.getStats().misses, 1);
}

console.log(`smoke ok: ${process.version}, react ${React.version}, react-redux ${req('react-redux/package.json').version}, redux ${req('redux/package.json').version}`);
