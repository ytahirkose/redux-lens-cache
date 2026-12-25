# react-lens-cache Full Guide

> All options, recipes and limits of `react-lens-cache`. The npm package is `react-lens-cache`; the repository is `redux-lens-cache`.

- **[Live Interactive Demo →](https://ytahirkose.github.io/redux-lens-cache/)**
- **[Package README →](https://github.com/ytahirkose/redux-lens-cache/blob/main/lib/README.md)**

---

## Why `react-lens-cache`?

In a React Redux app every `store.dispatch()` notifies every mounted `useSelector`, so every selector runs, including those for unrelated slices. react-redux then skips the re-render when the selected value is unchanged (`Object.is`). What remains is the cost of running the selectors, plus re-renders for selectors that build new objects or arrays.

`applyLensEnhancer()` (also exported as `applyRTKLensEnhancer()`) wraps your reducer and keeps a version number for each top-level slice. `useSmartSelector()` compares the versions of the slices your selector reads and runs the selector only if one of them moved. You can name those slices with `slice`, or let the hook find them with a Proxy.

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

### Benchmark: what is actually saved

Measured by `lib/src/__tests__/benchmark-counts.test.tsx` (deterministic counts, not timings; run
`pnpm --filter react-lens-cache exec vitest --run benchmark-counts`): an RTK store with `user`, `products` (50 rows) and `ui`, a tree of
52 components (name field, modal, 50 memoized product rows), and 10 keystrokes in the name field
(10 dispatches to `user`).

| Hook | Selector executions | Component renders |
|------|--------------------:|------------------:|
| `useSelector` | 520 (52 selectors × 10 dispatches) | 10 |
| `useSmartSelector` with `slice` hints | 10 | 10 |
| `useSmartSelector` auto-tracked (no `slice`) | 10 | 10 |

Renders are identical because react-redux also bails out when a selector returns the same value.
The saving is the work done by selectors on unrelated slices: it grows with the number of mounted
selectors and with how expensive they are (filtering, sorting, deriving objects). Selectors that
derive new objects/arrays also re-render on every dispatch with `useSelector` unless memoized;
`useSmartSelector` does not even run them when their slices did not change.

Fewer selector runs do not always mean less time, because comparing versions is not free. One
measurement (React 19.3.1 production build, Node 24, Apple silicon; your numbers will differ), per
dispatch to an unrelated slice:

| Mounted selectors | `useSelector` | `useSmartSelector` |
|-------------------|--------------:|-------------------:|
| 1,000 that read one property | about 35 µs | about 50 µs |
| 100 that each filter 1,000 items | about 95 µs | about 5 µs |

The enhancer itself adds about 0.5 µs per state change with 5 slices and about 4 µs with 50.
When the selector's own slice changes, `useSmartSelector` does a little more work than `useSelector`;
pass `slice` to avoid the tracking Proxy there.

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

With Redux Toolkit 1.9, `enhancers` receives an array instead: `enhancers: (defaults) => [...defaults, applyRTKLensEnhancer()]`.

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

Opt-in: `stabilityCheck: 'once'` (dev only) calls the selector twice on its first computation and warns
when the two results are not equal (by `equalityFn` / `shallow`), i.e. the selector builds a new
object or array on every call.

### 4. Server rendering and hydration (`serverState`)

`useSmartSelector` passes a server snapshot to `useSyncExternalStore`, like `useSelector`. When the
react-redux `<Provider serverState={...}>` prop is set, that state is used for server rendering and
for hydration, so the first client render matches the HTML even if the client store has already
changed. Without `serverState`, the store's current state is used.

```tsx
// Next.js pages / custom SSR: hydrate with the state the HTML was rendered from
<Provider store={clientStore} serverState={window.__PRELOADED_STATE__}>
  <App />
</Provider>
```

**React Server Components (Next.js App Router):** the package starts with `"use client"`, so every
export is a client reference. Create the store (`applyLensEnhancer`), entity lenses and selectors in
modules that are imported from client components (e.g. the `StoreProvider` pattern), not in Server
Components, route handlers or server actions: calling them there fails with "Attempted to call ... from
the server".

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

`createEntityLens` builds selectors for normalized `{ ids, entities }` slices. Results are memoized on
the slice's `ids` and `entities` references (in a `WeakMap`), so changes to other slices **and to
non-entity fields of the same slice** (`status`, `error`) return the same entity objects and the same
arrays. `selectById` is O(1); list selectors are O(n) when the entities or ids change, and
`selectMany` / `selectWhere` keep their previous array when the entities they return are unchanged:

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

// Create one entity lens per normalized slice (the entity type is inferred from RootState)
export const ordersLens = createEntityLens.withTypes<RootState>()('orders', { maxSize: 500 });
// Equivalent explicit form: createEntityLens<RootState, Order, 'orders'>('orders', { maxSize: 500 })

// O(1) row lookup — never re-runs when `ui` or other slices dispatch.
// `selectById(id)` / `selectMany(ids)` return cached, referentially stable selectors per
// argument, so calling them inline in render does not create a new selector each time.
function OrderRow({ id }: { id: string }) {
  const order = useAppSmartSelector(ordersLens.selectById(id), { slice: 'orders' });
  return order ? <div>{order.customer}: ${order.total}</div> : null;
}

// Stable array reference while the requested orders are unchanged (other orders, `status`
// fields and other slices can change freely)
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

// Hoist the endpoint selector: creating it inline would give `useSmartSelector` a new selector
// on every render.
const selectProductsQuery = catalogApi.endpoints.getProducts.select();

function FilteredCatalog({ category }: { category: string }) {
  const queryState = useSmartSelector(
    (s: ReturnType<typeof store.getState>) => selectProductsQuery(s),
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
  { cacheSize: 100 }
);

const electronics = selectFilteredProducts(items, 'electronics');
console.log(selectFilteredProducts.getStats()); // { hits: 0, misses: 1, size: 1 }
selectFilteredProducts.clearCache();
```

A custom `key` must capture **every** input that affects the result. For example
`key: (items, category) => category` would return stale results after `items` changes; keep the
default key (argument identity) unless you know the inputs are equivalent.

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

Models can emit hundreds of tokens per second, more than the screen can show. Coalescing tokens to one
dispatch per animation frame cuts the dispatch count (and every subscriber notification) without
changing what the user sees:

```ts
// One dispatch per frame instead of one per token.
async function pipeStream(stream: AsyncIterable<string>, dispatch: AppDispatch) {
  let pending = '';
  let scheduled = false;
  const flush = () => {
    scheduled = false;
    if (pending) dispatch(chat.actions.tokenReceived(pending));
    pending = '';
  };
  for await (const token of stream) {
    pending += token;
    if (!scheduled) {
      scheduled = true;
      requestAnimationFrame(flush);
    }
  }
  flush();
}
```

Use `getLensMetrics(store)` to check the effect: `sliceDirtyCounts.chat` grows per dispatch, while other
slices stay flat. Call `resetLensMetrics(store)` before a measurement to start from zero.

### Concurrent Transitions (`dispatchTransition`)

`dispatchTransition` runs dispatches inside React 18/19 `startTransition`. The second argument can be a
callback (which receives the `dispatch` you passed), a plain action, or an array of actions.

What it does **not** do: make Redux-driven re-renders interruptible. React renders updates of external
stores read through `useSyncExternalStore` (react-redux `useSelector` and `useSmartSelector`) as
blocking updates, even inside a transition ([React docs](https://react.dev/reference/react/useSyncExternalStore#caveats),
[react-redux#2086](https://github.com/reduxjs/react-redux/issues/2086)). React state updates
(`useState`, `useReducer`) made in the same callback are treated as non-urgent transition updates.
For large Redux-driven lists, reduce the work instead (slice hints, `createProxySelector`, entity
lenses), or keep the urgent input in local state and debounce the dispatch.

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
| `shallow` | `boolean` | `false` | Compare selected object/array with `shallowEqual`. Objects without own keys that are not plain (`URL`, `Blob`, `Error`, `#private` classes) compare by reference, so a selector that creates one on every call (`s => new URL(s.a.url)`) returns a new value after each change of its slice; with an effect that depends on it and sets state, that can loop. Select the primitive and build the instance with `useMemo`, or memoize the selector |
| `equalityFn` | `(a: T, b: T) => boolean` | `Object.is` | Custom equality function |
| `sliceCheck` | `'once' \| 'always' \| 'never'` | `'once'` | Dev-only (skipped when `NODE_ENV === 'production'`): warns when the selector reads top-level slices that `slice` does not list. Such a component would silently miss updates |
| `stabilityCheck` | `'once' \| 'always' \| 'never'` | `'never'` | Opt-in, dev-only: calls the selector a second time with the same state and warns if the results are not equal (by `equalityFn`/`shallow`) |
| `context` | `React.Context` | `ReactReduxContext` | Custom context passed to `<Provider context={...}>` |

Note: If `applyLensEnhancer` is not attached to the store, `useSmartSelector` automatically falls back to standard `Object.is` state-reference caching.

Note: for server rendering and hydration the hook uses react-redux `<Provider serverState>` when it is set (like `useSelector`), otherwise the store state.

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
| `memoize` | `'lru' \| 'weakmap'` | `'lru'` (default): bounded LRU. `'weakmap'`: WeakMap trie keyed by object/function/unique-symbol arguments (GC-friendly, Reselect v5 style). In `'weakmap'` mode `size`/`.cacheSize` report `0`, `clearCache()` fires no `'cleared'` evictions, and branches for primitive-only arguments live in a `Map` that is **not** size-bounded |
| `cacheSize` | `number` | Max LRU entries (default `200`; non-finite values fall back to `200`) |
| `key` | `(...args) => K` | Custom cache key generator. Must capture every input that affects the result |
| `ttl` | `number` | Entry time-to-live in ms. Expired entries are pruned lazily on read, `.has()`, cache writes, `.cacheSize` and `.getStats()` (no timers) |
| `onEvict` | `(key, value, reason) => void` | Called whenever an entry leaves the cache; `reason` is `'capacity' \| 'expired' \| 'invalidated' \| 'cleared'` |
| `.getStats()` | `() => { hits, misses, size }` | Live cache telemetry (`size` excludes expired entries) |
| `.cacheSize` | `number` | Current number of live cached entries |
| `.has(...args)` | `(...args) => boolean` | Whether a non-expired entry exists for these arguments |
| `.invalidate(...args)` | `(...args) => boolean` | Removes the entry for these arguments; returns `true` if one was removed |
| `.clearCache()` | `() => void` | Clears cached entries and resets hit/miss counters |

### `createEntityLens<TState, TEntity, K>(sliceKey, options?)`

Creates memoized selectors for Redux Toolkit `createEntityAdapter` slices (`{ ids, entities }`). Results are memoized on the slice's `ids` / `entities` references (a `WeakMap` keyed by `entities`), so non-entity slice fields and other slices never create new results. `createEntityLens.withTypes<RootState>()(sliceKey, options?)` infers the entity type from `RootState[sliceKey]`.

| Member | Signature | Description |
|--------|-----------|-------------|
| `options.maxSize` | `number` | Max entries per bounded cache (default `500`): the cached `selectById(id)` / `selectMany(ids)` selector functions, and the `selectMany` / `selectWhere` result caches kept per `entities` object |
| `.selectById(id)` | `(id: EntityId) => (state: TState) => TEntity \| undefined` | O(1) lookup, memoized on `entities`; the returned selector is cached per `id` (stable identity) |
| `.selectIds` | `(state: TState) => Array<EntityId>` | The slice's `ids` array |
| `.selectTotal` | `(state: TState) => number` | Number of IDs |
| `.selectMany(ids)` | `(ids: ReadonlyArray<EntityId>) => (state: TState) => TEntity[]` | Entities for `ids` (missing IDs skipped). Keeps the same array while those entities are unchanged; the returned selector is cached per ID list |
| `.selectAll` | `(state: TState) => TEntity[]` | All entities in `ids` order, memoized on `ids` + `entities` |
| `.selectEntities` | `(state: TState) => Record<EntityId, TEntity \| undefined>` | The slice's `entities` dictionary |
| `.selectWhere(predicate, cacheKey?)` | `(predicate, cacheKey?) => (state: TState) => TEntity[]` | Matching entities in `ids` order, cached per `entities` object under `cacheKey` (or predicate identity); keeps the same array while the matches are unchanged. Use a distinct `cacheKey` per distinct predicate. The returned selector is **not** cached — hoist it or wrap it in `useMemo` |

### `applyLensEnhancer(options?)` / `applyRTKLensEnhancer(options?)`

Redux store enhancer attaching synchronous slice-version metadata (`store.__lens`) on every reduction and `replaceReducer` call. Accepts `{ paths?: string[] }`: whitelisted top-level keys get individual versions, every other key shares the `__other__` catch-all version.

### `LensProvider` / `useLensConfig()`

| Prop | Type | Description |
|------|------|-------------|
| `dev.log` | `boolean` | Logs dirty slices via `logLastDirty` after each state-changing dispatch |
| `dev.label` | `string` | Console label (default `'lens'`) |

### `dispatchTransition(dispatch, work)`

Runs `work` inside `React.startTransition`. `work` is a callback `(dispatch) => void`, an action, or an array of actions. Store-driven renders (`useSelector`/`useSmartSelector`) stay blocking; see [Concurrent Transitions](#concurrent-transitions-dispatchtransition).

### `createProxySelector(selector, options?)`

Creates a memoized selector that records the nested properties it reads, in the style of `proxy-memoize`. The result is reused until one of those properties changes. Use it when a frequently changing field sits in the same slice as the data you need, for example a streaming buffer next to a message list.

| Option / Member | Type | Description |
|-----------------|------|-------------|
| `maxSize` | `number` | Max cached snapshots in `'lru'` mode (default `10`; non-finite values fall back to `10`) |
| `memoize` | `'lru' \| 'weakmap'` | `'lru'` (default) or GC-friendly `'weakmap'` root cache with single last-access-tree fast path |
| `equalityFn` | `(a: R, b: R) => boolean` | Preserves previous result reference on equal recompute (default `Object.is`) |
| `.getStats()` | `() => { hits, misses, size }` | Cache telemetry (`size` is `0` in `'weakmap'` mode) |
| `.clearCache()` | `() => void` | Clears cached entries and resets hit/miss counters |

State is read-only inside the selector: mutating it (`s.items.sort()`, `delete s.x`) throws a descriptive
`TypeError`, so copy first (`[...s.items].sort()`). State objects in the result are the original
objects, also inside plain objects, arrays, `Map`s and `Set`s that the selector builds.

Avoid returning functions or class instances that keep state objects. They hold a read-only view instead
of the original. The cache notices such a view when you read it, but not before, so a result nobody has
read yet can be reused for a newer state. This matters most on a server, where a selector at module level
is shared by all requests.

Inside the selector, tracked objects are proxies: comparisons with references from *outside* the
selector do not match (`s.items.indexOf(rawItem)` is `-1`, `s.items.find(...) === rawItem` is `false`,
`s.items.includes(rawItem)` is `false`). Compare IDs instead. Comparing two values that both come from
the state (`s.selected === s.items[0]`) works.

Tracking has a price: the first run wraps every object it reads. Reading one field from each of 5,000
items took about 3 to 4 ms in our measurement, against 0.05 ms for the plain selector. When the result
depends on a whole list that changes often, use `createSmartSelector` or Reselect on that list.

Frozen or sealed state (Immer/RTK) is wrapped lazily: reading one entry of a large frozen dictionary
does not copy the dictionary.

### `getLensMetrics(store)` / `resetLensMetrics(store)`

`getLensMetrics` returns a defensive, JSON-serializable snapshot `{ version, totalDispatches, noopDispatches, sliceDirtyCounts, lastDirty }` (`lastDirty` is `string[]`). Returns a zeroed snapshot gracefully for stores without `applyLensEnhancer`.

`resetLensMetrics` zeroes `totalDispatches`, `noopDispatches` and `sliceDirtyCounts` (e.g. between benchmark runs). It does not touch slice versions, `version` or `lastDirty`, so selector caches stay valid.

### Utilities & Debug

- **`shallowEqual(a, b)`**: Shallow equality helper (handles arrays vs objects, `Date`, `RegExp`, `Map`, `Set`, typed arrays (same constructor, length and items) and plain objects; `ArrayBuffer`, `DataView`, `WeakMap`, `WeakSet` and other objects without own keys that are not plain objects compare by reference).
- **`diffTopLevel(prev, next, paths?)`**: Returns changed own top-level slice keys between two state objects (returns `['__root__']` for primitives and non-plain built-ins).
- **`LRU<K, V>`**: Standalone bounded LRU cache (`new LRU(limit?, onEvict?)`, `limit` default `200`; non-finite values fall back to `200`) with `.get()`, `.peek()`, `.set()`, `.has()`, `.delete()`, `.clear()`, `.keys()`, `.size`.
- **`logLastDirty(store, label?)`**: Logs `store.__lens.lastDirty` slice keys for debugging (safely no-ops when `store` or `__lens` is missing).

---

## Troubleshooting

Dev warnings and errors from `react-lens-cache` link here.

- **`useSmartSelector (...): the selector read "x" but \`slice\` only lists [...]`** (`sliceCheck`):
  the component would miss updates to `x`. Add every top-level slice the selector reads to `slice`,
  or omit `slice` to track slices automatically. Silence with `sliceCheck: 'never'` only if the extra
  read never changes the result.
- **`useSmartSelector (...): the selector returned a different result when called twice`**
  (`stabilityCheck`, opt-in): the selector builds a new object/array on every call, so its component
  re-renders whenever its slices change. Memoize it (`createProxySelector`, `createSmartSelector`) or
  pass `shallow: true` / `equalityFn`.
- **`useSmartSelector must be used under a react-redux <Provider store={store}>`**: render the component
  inside `<Provider>`; with a custom context, pass the same `context` to `useSmartSelector`.
- **`createProxySelector: cannot set/delete/define property ...`**: state is read-only inside selectors.
  Copy before sorting or mutating (`[...s.items].sort()`, `{ ...s.user }`).
- **`ReactReduxContext not found`** / **`dev.log is enabled but the store has no applyLensEnhancer()`**
  (`LensProvider`): render `LensProvider` inside `<Provider>` and add the enhancer to the store.
- **A component never updates**: check the `slice` hint (above), and make sure reducers return new
  objects instead of mutating state (the library compares references).
- **Hydration mismatch**: pass the state the HTML was rendered from as `<Provider serverState>`.

### Known limitations

- `useSmartSelector` subscribes to the store directly (not through react-redux's nested
  `Subscription`). With hooks this makes no difference; legacy `connect()` parents are not notified
  before hook children.
- Selector results can only be as fresh as the slice versions: state mutated in place is not detected.
- `createEntityLens` results are keyed on the `ids` / `entities` references. A reducer that mutates
  `entities` or `ids` in place and returns a new slice object (an anti-pattern that Immer/RTK reducers
  never produce) is not picked up. `sliceCheck` and `stabilityCheck` cannot detect this either.
- Auto-tracking (`useSmartSelector` without `slice`) passes a tracking proxy as the state. It is replaced
  with the real state when the selector returns it, or holds it directly in an extensible plain
  array/object with at most 64 items/keys; the value then updates on every state change. When it is
  nested deeper (`{ deep: { root: s } }`), in a frozen or larger container, in a `Map`/`Set`/class
  instance or in a function, the proxy stays in the result, and the value starts to depend on the whole
  state once something is read through it. Return the slices you need instead of the root.
- An enhancer composed around `applyLensEnhancer` that maps `getState()` to another object makes the
  slice versions unusable. `useSmartSelector` then falls back to running on every state change. Put
  `applyLensEnhancer` outermost (first in `compose`) to keep the benefit.
- `applyLensEnhancer` keeps a version (and a `getLensMetrics` dirty count) for every top-level key it has
  ever seen, including keys that were removed, so that removals always reach selectors. With
  `combineReducers` / `configureStore` / `combineSlices` the key set is small and fixed. A root reducer
  whose top-level keys are dynamic (session or entity IDs) grows with every new key, by about 100 bytes
  per key ever seen (measured: 1,000,000 distinct keys ≈ 87 MB of heap). Nest them under one slice
  (`state.sessions[id]`) instead, or pass `applyLensEnhancer({ paths: [...] })` with your fixed keys:
  every other top-level key then shares one `__other__` version, so the maps stay bounded.
- `shallowEqual` (and `shallow: true`) compares objects by their own enumerable keys, like react-redux's
  `shallowEqual`. Instances without own keys (`Blob`, `URL`, `Error`, classes with only `#private`
  fields) compare by reference, but a class instance that has some own keys and keeps other data in
  private fields or behind prototype getters is compared by its own keys only. Select plain data, or keep
  the default `Object.is` equality for such values.
- `createProxySelector` tracks property reads, `in`, key enumeration and descriptor *shapes*, but not a
  value read through `Object.getOwnPropertyDescriptor(s, k).value` (tracking it would make every
  `Object.keys()` call depend on all values). Read `s[k]` instead.
- Inside `createProxySelector`, `s.__proto__` returns the prototype as a read-only tracked proxy, so
  `s.__proto__ === Object.prototype` is `false`. Use `Object.getPrototypeOf(s)`.
- Getters defined on state objects run again when `createProxySelector` checks whether a cached result
  is still valid. Keep Redux state serializable (no getters with side effects).
- A `createProxySelector` called inside another `createProxySelector` receives new tracking proxies on
  each outer evaluation, so the inner cache never hits (results stay correct). Compose by passing the
  raw state from outside, or write one proxy selector.
- Values the library cannot inspect (class instances, `Map`/`Set`, revoked proxies) are treated as
  opaque: they are compared by reference.

---

## Migration from Standard Redux

1. Add `applyRTKLensEnhancer()` (or `applyLensEnhancer()`) to your store enhancers.
2. Replace `useSelector` calls with `useSmartSelector` (optionally passing `{ slice }` or `{ shallow: true }`). Keep `<Provider serverState>` if you use it; it is honoured.
3. Keep all existing reducers, actions, and thunks unchanged.

---

## License

MIT © [Yaşar Tahir Köse](https://github.com/ytahirkose)
