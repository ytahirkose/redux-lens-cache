# react-lens-cache Full Guide

> Fine-grained, slice-aware Redux & Redux Toolkit selector with LRU caching and React 18/19 `useSyncExternalStore` support.

- **[Live Interactive Demo →](https://ytahirkose.github.io/redux-lens-cache/)**
- **[Package README →](https://github.com/ytahirkose/redux-lens-cache/blob/main/lib/README.md)**

---

## Why `react-lens-cache`?

In standard React Redux apps, every `store.dispatch()` notifies every mounted `useSelector` subscriber, causing unrelated selectors to recompute on every dispatch—and derived-object selectors to trigger unnecessary component re-renders.

`react-lens-cache` wraps your reducer with `applyLensEnhancer()` (`applyRTKLensEnhancer()`) to synchronously track per-slice version numbers during state reduction. `useSmartSelector()` checks only the slice versions that your selector actually reads (either via `{ slice }` hint or production-safe automatic Proxy access tracking).

---

## Performance Comparison

### Before (Normal Redux)

```tsx
function UserProfile() {
  const name = useSelector((state: RootState) => state.user.name);
  // Selector re-runs whenever ANY slice changes
  return <h1>{name}</h1>;
}

const ProductCard = React.memo(({ id }: { id: string }) => {
  const product = useSelector((state: RootState) => state.products.items[id]);
  // Re-runs on unrelated user or cart dispatches
  return <div>{product.name}</div>;
});
```

### After (`react-lens-cache`)

```tsx
function UserProfile() {
  const name = useSmartSelector((state: RootState) => state.user.name, { slice: 'user' });
  // Only recomputes when the 'user' slice version changes
  return <h1>{name}</h1>;
}

const ProductCard = React.memo(({ id }: { id: string }) => {
  const product = useSmartSelector(
    (state: RootState) => state.products.items[id],
    { slice: 'products' }
  );
  // Zero selector recomputations when unrelated slices dispatch
  return <div>{product.name}</div>;
});
```

### Benchmark Snapshot (50-component form / catalog benchmark)

| Metric | Normal Redux | `react-lens-cache` | Improvement |
|--------|--------------|--------------------|-------------|
| **Renders per keystroke** | 52 | 1 | **98.1% reduction** |
| **Total renders (5 keystrokes)** | 260 | 5 | **98.1% reduction** |
| **Render time per keystroke** | 10ms | 2ms | **80% faster** |
| **Total time (5 keystrokes)** | 50ms | 10ms | **80% faster** |

---

## Installation

```bash
npm install react-lens-cache
# or
pnpm add react-lens-cache
# or
yarn add react-lens-cache
```

Peer dependencies: `react >= 18`, `react-redux >= 8`, `redux >= 4` (and optional `@reduxjs/toolkit >= 1.9`). TypeScript definitions are bundled.

---

## Step-by-Step Setup

### 1. Attach the Store Enhancer

```ts
import { configureStore } from '@reduxjs/toolkit';
import { applyRTKLensEnhancer } from 'react-lens-cache';

export const store = configureStore({
  reducer: {
    user: userReducer,
    products: productsReducer,
    cart: cartReducer
  },
  enhancers: (getDefault) => getDefault().concat(applyRTKLensEnhancer())
});

export type RootState = ReturnType<typeof store.getState>;
```

For plain Redux (`legacy_createStore`), use `applyLensEnhancer()`:

```ts
import { legacy_createStore as createStore } from 'redux';
import { applyLensEnhancer } from 'react-lens-cache';

const store = createStore(rootReducer, applyLensEnhancer());
```

Optionally whitelist tracked top-level keys: `applyLensEnhancer({ paths: ['user', 'products'] })`.
Whitelisted keys get their own version; changes to any other top-level key bump a single shared
`__other__` version, so selectors reading non-whitelisted slices still update (they simply also
recompute when *another* non-whitelisted slice changes).

### 2. Optional `LensProvider` & Pre-Typed Hook

```tsx
import { Provider } from 'react-redux';
import { LensProvider, createTypedSmartSelectorHook } from 'react-lens-cache';
import type { RootState } from './store';

export const useAppSmartSelector = createTypedSmartSelectorHook<RootState>();
// or: useSmartSelector.withTypes<RootState>()

export function App() {
  return (
    <Provider store={store}>
      {/* dev.log: console-logs the dirty top-level slices after every state-changing dispatch */}
      <LensProvider dev={{ log: true, label: 'store' }}>
        <Dashboard />
      </LensProvider>
    </Provider>
  );
}
```

`dev.log` is opt-in and not tied to `NODE_ENV`, so gate it yourself (e.g. `log: import.meta.env.DEV`).
It requires `applyLensEnhancer()` on the store. `useLensConfig()` returns the provider's config.

### 3. Select State with `useSmartSelector`

```tsx
// Explicit single or multi-slice hints
const userName = useAppSmartSelector((s) => s.user.name, { slice: 'user' });
const summary = useAppSmartSelector(
  (s) => ({ name: s.user.name, count: s.cart.count }),
  { slice: ['user', 'cart'], shallow: true }
);

// Or omit `slice` for automatic multi-slice Proxy tracking in dev & production
const autoSummary = useAppSmartSelector((s) => `${s.user.name} (${s.cart.count})`);
```

If `slice` is given but the selector also reads another top-level slice, the component would miss updates
to that slice. In development, `useSmartSelector` warns about this once per component (`sliceCheck`).

---

## Recipes

### E-Commerce Product Catalog

```tsx
const ProductGrid = () => {
  const ids = useAppSmartSelector((s) => s.products.ids, { slice: 'products' });
  return (
    <div className="grid">
      {ids.map((id) => (
        <ProductCard key={id} id={id} />
      ))}
    </div>
  );
};

const ProductCard = React.memo(({ id }: { id: string }) => {
  const product = useAppSmartSelector((s) => s.products.byId[id], { slice: 'products' });
  return <div>{product.name}</div>;
});
```

### Redux Toolkit `createEntityAdapter` (`createEntityLens`)

`createEntityLens` wraps normalized `{ ids, entities }` entity slices in a `WeakMap` + bounded `LRU` cache so unrelated slice updates return cached entities and **reference-identical** `selectMany()` arrays in O(1):

```tsx
import { configureStore, createEntityAdapter, createSlice } from '@reduxjs/toolkit';
import {
  applyRTKLensEnhancer,
  createEntityLens,
  createTypedSmartSelectorHook
} from 'react-lens-cache';

interface Order {
  id: string;
  customer: string;
  total: number;
}

const ordersAdapter = createEntityAdapter<Order>();
const ordersSlice = createSlice({
  name: 'orders',
  initialState: ordersAdapter.getInitialState(),
  reducers: {
    ordersLoaded: ordersAdapter.setAll,
    orderUpdated: ordersAdapter.updateOne
  }
});

export const store = configureStore({
  reducer: { orders: ordersSlice.reducer, ui: uiReducer },
  enhancers: (getDefault) => getDefault().concat(applyRTKLensEnhancer())
});

export type RootState = ReturnType<typeof store.getState>;
const useAppSmartSelector = createTypedSmartSelectorHook<RootState>();

// Create one entity lens per normalized slice
export const ordersLens = createEntityLens<RootState, Order, 'orders'>('orders', {
  maxSize: 500
});

// O(1) row lookup — never re-runs when `ui` or other slices dispatch.
// `selectById(id)` / `selectMany(ids)` return cached, referentially stable selectors per
// argument, so calling them inline in render does not create a new selector each time.
function OrderRow({ id }: { id: string }) {
  const order = useAppSmartSelector(ordersLens.selectById(id), { slice: 'orders' });
  return order ? <div>{order.customer}: ${order.total}</div> : null;
}

// Stable array reference while the `orders` slice object & requested IDs are unchanged
function PinnedOrders({ ids }: { ids: string[] }) {
  const pinned = useAppSmartSelector(ordersLens.selectMany(ids), { slice: 'orders' });
  const total = useAppSmartSelector(ordersLens.selectTotal, { slice: 'orders' });
  return <div>Showing {pinned.length} of {total}</div>;
}
```

### RTK Query + `react-lens-cache`

Attach `applyRTKLensEnhancer()` alongside RTK Query's `api.reducer` and `api.middleware` so unrelated UI state updates never recompute heavy cached API selectors:

```tsx
import { configureStore } from '@reduxjs/toolkit';
import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react';
import { applyRTKLensEnhancer, createSmartSelector, useSmartSelector } from 'react-lens-cache';

export const catalogApi = createApi({
  reducerPath: 'catalogApi',
  baseQuery: fetchBaseQuery({ baseUrl: '/api' }),
  endpoints: (builder) => ({
    getProducts: builder.query<Product[], void>({ query: () => '/products' })
  })
});

export const store = configureStore({
  reducer: {
    [catalogApi.reducerPath]: catalogApi.reducer,
    filters: filtersReducer
  },
  middleware: (getDefault) => getDefault().concat(catalogApi.middleware),
  enhancers: (getDefault) => getDefault().concat(applyRTKLensEnhancer())
});

const selectVisibleByCategory = createSmartSelector(
  (products: Product[], category: string) => products.filter((p) => p.category === category),
  { cacheSize: 50 }
);

function FilteredCatalog({ category }: { category: string }) {
  const queryState = useSmartSelector(
    (s: ReturnType<typeof store.getState>) => catalogApi.endpoints.getProducts.select()(s),
    { slice: 'catalogApi' }
  );
  const items = selectVisibleByCategory(queryState.data ?? [], category);
  return <span>{items.length} products</span>;
}
```

### Parameterized Memoized Selectors with `createSmartSelector`

`createSmartSelector` uses an identity serializer (objects/functions by `WeakMap` identity, each unique Symbol by identity, `-0` distinct from `0`; safe for circular objects and BigInts) paired with an `LRU` cache:

```ts
import { createSmartSelector } from 'react-lens-cache';

const selectFilteredProducts = createSmartSelector(
  (items: Product[], category: string) => items.filter((p) => p.category === category),
  {
    cacheSize: 100,
    key: (items, category) => `${items.length}:${category}`
  }
);

const electronics = selectFilteredProducts(items, 'electronics');
console.log(selectFilteredProducts.getStats()); // { hits: 0, misses: 1, size: 1 }
selectFilteredProducts.clearCache();
```

### AI Chat / LLM Token Streaming

Streaming a model response usually means one dispatch per token (or chunk). With plain `useSelector`,
every mounted selector re-runs on each token. With `react-lens-cache`:

- components that read other slices (sidebar, settings, user) skip the work entirely because of slice versions;
- components that read the *same* slice but not the streaming field (message list, thread title) can use
  `createProxySelector`, which only re-runs when the nested fields it actually read change.

```tsx
import { createSlice, configureStore, type PayloadAction } from '@reduxjs/toolkit';
import { applyRTKLensEnhancer, createProxySelector, useSmartSelector } from 'react-lens-cache';

interface Message { id: string; role: 'user' | 'assistant'; text: string }
const chat = createSlice({
  name: 'chat',
  initialState: { messages: [] as Message[], streamingBuffer: '', streaming: false },
  reducers: {
    tokenReceived: (s, a: PayloadAction<string>) => { s.streamingBuffer += a.payload; },
    streamFinished: (s, a: PayloadAction<string>) => {
      s.messages.push({ id: a.payload, role: 'assistant', text: s.streamingBuffer });
      s.streamingBuffer = '';
      s.streaming = false;
    }
  }
});

export const store = configureStore({
  reducer: { chat: chat.reducer /* , user, settings, ... */ },
  enhancers: (getDefault) => getDefault().concat(applyRTKLensEnhancer())
});
type RootState = ReturnType<typeof store.getState>;

// Re-runs only when `chat.messages` changes, not on every token in `chat.streamingBuffer`.
const selectMessages = createProxySelector((s: RootState) => s.chat.messages, { memoize: 'weakmap' });

function MessageList() {
  const messages = useSmartSelector(selectMessages, { slice: 'chat' });
  return <ul>{messages.map((m) => <li key={m.id}>{m.text}</li>)}</ul>;
}

function StreamingBubble() {
  // The only component that re-renders per token.
  const text = useSmartSelector((s: RootState) => s.chat.streamingBuffer, { slice: 'chat' });
  return <p aria-live="polite">{text}</p>;
}

// Feeding tokens from any async iterator (fetch + SSE, AI SDK, etc.):
// for await (const token of stream) store.dispatch(chat.actions.tokenReceived(token));
```

Use `getLensMetrics(store)` to check the effect: `sliceDirtyCounts.chat` grows per token, while other slices stay flat.

### Concurrent Transitions (`dispatchTransition`)

Wrap non-urgent state updates in React 18/19 `startTransition`. The second argument can be a
callback (which receives the `dispatch` you passed), a plain action, or an array of actions:

```ts
import { dispatchTransition } from 'react-lens-cache';

dispatchTransition(dispatch, (d) => d(setSearchFilter(nextQuery)));
dispatchTransition(dispatch, setSearchFilter(nextQuery));
dispatchTransition(dispatch, [setSearchFilter(nextQuery), setPage(1)]);
// Thunks: use the callback form — dispatchTransition(dispatch, (d) => d(fetchResults()))
```

---

## Full API Reference

### `useSmartSelector(selector, options?)`

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `slice` | `string \| readonly string[]` | auto-tracked | Top-level slice key(s) to subscribe to (an empty array also means auto-tracking). Typed hooks check the keys against `RootState` |
| `shallow` | `boolean` | `false` | Compare selected object/array with `shallowEqual` |
| `equalityFn` | `(a: T, b: T) => boolean` | `Object.is` | Custom equality function |
| `sliceCheck` | `'once' \| 'always' \| 'never'` | `'once'` | Dev-only (skipped when `NODE_ENV === 'production'`): warns when the selector reads top-level slices that `slice` does not list. Such a component would silently miss updates |
| `context` | `React.Context` | `ReactReduxContext` | Custom context passed to `<Provider context={...}>` |

Note: If `applyLensEnhancer` is not attached to the store, `useSmartSelector` automatically falls back to standard `Object.is` state-reference caching.

Note: the slice-version cache is keyed on the selector's identity. An inline arrow selector is a new
function on every render, so it is re-evaluated on each render of its component (still not on unrelated
dispatches). Hoist selectors, wrap them in `useCallback`, or use the stable factories from
`createEntityLens` when the component re-renders often.

### `useSmartSelector.withTypes<RootState>()` / `createTypedSmartSelectorHook<RootState>()`

Both return a `useSmartSelector` hook bound to `RootState` (`withTypes` matches react-redux's
`useSelector.withTypes`). With a typed hook, `slice` only accepts top-level keys of `RootState`.

```ts
export const useAppSmartSelector = useSmartSelector.withTypes<RootState>();
useAppSmartSelector((s) => s.user.name, { slice: 'user' }); // 'usr' would be a type error
```

### `createSmartSelector(projector, options?)`

| Option / Member | Type | Description |
|-----------------|------|-------------|
| `cacheSize` | `number` | Max LRU entries (default `200`) |
| `key` | `(...args) => K` | Custom cache key generator |
| `ttl` | `number` | Entry time-to-live in ms. Expired entries are pruned lazily on read, `.has()`, cache writes, `.cacheSize` and `.getStats()` (no timers) |
| `onEvict` | `(key, value, reason) => void` | Called whenever an entry leaves the cache; `reason` is `'capacity' \| 'expired' \| 'invalidated' \| 'cleared'` |
| `.getStats()` | `() => { hits, misses, size }` | Live cache telemetry (`size` excludes expired entries) |
| `.cacheSize` | `number` | Current number of live cached entries |
| `.has(...args)` | `(...args) => boolean` | Whether a non-expired entry exists for these arguments |
| `.invalidate(...args)` | `(...args) => boolean` | Removes the entry for these arguments; returns `true` if one was removed |
| `.clearCache()` | `() => void` | Clears cached entries and resets hit/miss counters |

### `createEntityLens<TState, TEntity, K>(sliceKey, options?)`

Creates O(1) WeakMap + bounded LRU-cached selectors for Redux Toolkit `createEntityAdapter` slices (`{ ids, entities }`):

| Member | Signature | Description |
|--------|-----------|-------------|
| `options.maxSize` | `number` | Max entries per cache (default `500`). Caches live per slice **object** (a new one starts when the slice reference changes): `selectById` lookups, `selectMany` arrays, `selectWhere` results; also bounds the cached `selectById(id)` / `selectMany(ids)` selector functions |
| `.selectById(id)` | `(id: EntityId) => (state: TState) => TEntity \| undefined` | O(1) lookup cached per slice object; the returned selector is cached per `id` (stable identity) |
| `.selectIds` | `(state: TState) => Array<EntityId>` | Cached `ids` array for the slice |
| `.selectTotal` | `(state: TState) => number` | Cached entity count for the slice |
| `.selectMany(ids)` | `(ids: ReadonlyArray<EntityId>) => (state: TState) => TEntity[]` | Returns identical cached array reference until the slice object or IDs change; the returned selector is cached per ID list |
| `.selectAll` | `(state: TState) => TEntity[]` | All entities in `ids` order, memoized per slice object |
| `.selectEntities` | `(state: TState) => Record<EntityId, TEntity \| undefined>` | The slice's `entities` dictionary |
| `.selectWhere(predicate, cacheKey?)` | `(predicate, cacheKey?) => (state: TState) => TEntity[]` | Filtered list memoized per slice object, keyed by `cacheKey` (or predicate identity). The returned selector is **not** cached — hoist it or wrap it in `useMemo` |

### `applyLensEnhancer(options?)` / `applyRTKLensEnhancer(options?)`

Redux store enhancer attaching synchronous slice-version metadata (`store.__lens`) on every reduction and `replaceReducer` call. Accepts `{ paths?: string[] }`: whitelisted top-level keys get individual versions, every other key shares the `__other__` catch-all version.

### `LensProvider` / `useLensConfig()`

| Prop | Type | Description |
|------|------|-------------|
| `dev.log` | `boolean` | Logs dirty slices via `logLastDirty` after each state-changing dispatch |
| `dev.label` | `string` | Console label (default `'lens'`) |

### `dispatchTransition(dispatch, work)`

Runs `work` inside `React.startTransition`. `work` is a callback `(dispatch) => void`, an action, or an array of actions.

### `createProxySelector(selector, options?)`

Creates a deep read-only Proxy-tracked selector (`proxy-memoize` parity) that records only the nested properties accessed during execution — ideal for high-frequency AI streaming UIs where unrelated sibling fields mutate inside the same slice.

| Option / Member | Type | Description |
|-----------------|------|-------------|
| `maxSize` | `number` | Max cached snapshots in `'lru'` mode (default `10`) |
| `memoize` | `'lru' \| 'weakmap'` | `'lru'` (default) or GC-friendly `'weakmap'` root cache with single last-access-tree fast path |
| `equalityFn` | `(a: R, b: R) => boolean` | Preserves previous result reference on equal recompute (default `Object.is`) |
| `.getStats()` | `() => { hits, misses, size }` | Cache telemetry (`size` is `0` in `'weakmap'` mode) |
| `.clearCache()` | `() => void` | Clears cached entries and resets hit/miss counters |

State is read-only inside the selector: mutating it (`s.items.sort()`, `delete s.x`) throws a descriptive
`TypeError`, so copy first (`[...s.items].sort()`). Values that leave the selector are unwrapped to the
original objects. Proxies nested inside `Map`/`Set`/class instances you construct are not unwrapped, so
return plain objects and arrays, or IDs.

### `getLensMetrics(store)`

Returns a defensive, JSON-serializable snapshot `{ version, totalDispatches, noopDispatches, sliceDirtyCounts, lastDirty }` (`lastDirty` is `string[]`). Returns a zeroed snapshot gracefully for stores without `applyLensEnhancer`.

### Utilities & Debug

- **`shallowEqual(a, b)`**: Shallow equality helper (handles arrays vs objects, `Date`, `RegExp`, `Map`, `Set`, and plain objects).
- **`diffTopLevel(prev, next, paths?)`**: Returns changed own top-level slice keys between two state objects (returns `['__root__']` for primitives and non-plain built-ins).
- **`LRU<K, V>`**: Standalone bounded LRU cache (`new LRU(limit?, onEvict?)`) with `.get()`, `.peek()`, `.set()`, `.has()`, `.delete()`, `.clear()`, `.keys()`, `.size`.
- **`logLastDirty(store, label?)`**: Logs `store.__lens.lastDirty` slice keys for debugging (safely no-ops when `store` or `__lens` is missing).

---

## Migration from Standard Redux

1. Add `applyRTKLensEnhancer()` (or `applyLensEnhancer()`) to your store enhancers.
2. Replace `useSelector` calls with `useSmartSelector` (optionally passing `{ slice }` or `{ shallow: true }`).
3. Keep all existing reducers, actions, and thunks unchanged.

---

## License

MIT © [Yasar Tahir Kose](https://github.com/ytahirkose)
