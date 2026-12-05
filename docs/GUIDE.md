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

Peer dependencies: `react >= 18`, `react-dom >= 18`, `react-redux >= 8`, `redux >= 4` (and optional `@reduxjs/toolkit >= 1.9`). TypeScript definitions are bundled.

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

### 2. Optional `LensProvider` & Pre-Typed Hook

```tsx
import { Provider } from 'react-redux';
import { LensProvider, createTypedSmartSelectorHook } from 'react-lens-cache';
import type { RootState } from './store';

export const useAppSmartSelector = createTypedSmartSelectorHook<RootState>();

export function App() {
  return (
    <Provider store={store}>
      <LensProvider dev={{ log: true }}>
        <Dashboard />
      </LensProvider>
    </Provider>
  );
}
```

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

// O(1) row lookup — never re-runs when `ui` or other slices dispatch
function OrderRow({ id }: { id: string }) {
  const order = useAppSmartSelector(ordersLens.selectById(id), { slice: 'orders' });
  return order ? <div>{order.customer}: ${order.total}</div> : null;
}

// Stable array reference when `orders` slice version & requested IDs are unchanged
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

`createSmartSelector` uses a `WeakMap`-backed identity serializer (safe for circular objects, functions, Symbols, and BigInts) paired with an `LRU` cache:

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

### Concurrent Transitions (`dispatchTransition`)

Wrap non-urgent state updates in React 18/19 `startTransition`:

```ts
import { dispatchTransition } from 'react-lens-cache';

dispatchTransition(store.dispatch, () => {
  store.dispatch(setSearchFilter(nextQuery));
});
```

---

## Full API Reference

### `useSmartSelector(selector, options?)`

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `slice` | `string \| string[]` | auto-tracked | Top-level slice key(s) to subscribe to |
| `shallow` | `boolean` | `false` | Compare selected object/array with `shallowEqual` |
| `equalityFn` | `(a: T, b: T) => boolean` | `Object.is` | Custom equality function |

Note: If `applyLensEnhancer` is not attached to the store, `useSmartSelector` automatically falls back to standard `Object.is` state-reference caching.

### `createTypedSmartSelectorHook<RootState>()`

Returns a typed `useSmartSelector` hook bound to `RootState`.

### `createSmartSelector(projector, options?)`

| Option / Member | Type | Description |
|-----------------|------|-------------|
| `cacheSize` | `number` | Max LRU entries (default `200`) |
| `key` | `(...args) => K` | Custom cache key generator |
| `.getStats()` | `() => { hits, misses, size }` | Live cache telemetry |
| `.cacheSize` | `number` | Current number of cached entries |
| `.clearCache()` | `() => void` | Clears cached entries and resets hit/miss counters |

### `createEntityLens<TState, TEntity, K>(sliceKey, options?)`

Creates O(1) WeakMap + bounded LRU-cached selectors for Redux Toolkit `createEntityAdapter` slices (`{ ids, entities }`):

| Member | Signature | Description |
|--------|-----------|-------------|
| `options.maxSize` | `number` | Max cached entries per slice version for `selectById` and `selectMany` (default `500`) |
| `.selectById(id)` | `(id: EntityId) => (state: TState) => TEntity \| undefined` | O(1) lookup cached per slice reference |
| `.selectIds` | `(state: TState) => Array<EntityId>` | Cached `ids` array for the slice |
| `.selectTotal` | `(state: TState) => number` | Cached entity count for the slice |
| `.selectMany(ids)` | `(ids: ReadonlyArray<EntityId>) => (state: TState) => TEntity[]` | Returns identical cached array reference until slice or IDs change |

### `applyLensEnhancer(options?)` / `applyRTKLensEnhancer(options?)`

Redux store enhancer attaching synchronous slice-version metadata (`store.__lens`) on every reduction and `replaceReducer` call. Accepts `{ paths?: string[] }`.

### Utilities & Debug

- **`shallowEqual(a, b)`**: Shallow object equality helper.
- **`diffTopLevel(prev, next, paths?)`**: Returns changed top-level slice keys between two state objects.
- **`LRU<K, V>`**: Standalone bounded LRU cache with `.get()`, `.set()`, `.has()`, `.delete()`, `.clear()`, `.size`.
- **`logLastDirty(store, label?)`**: Logs `store.__lens.lastDirty` slice keys for debugging.

---

## Migration from Standard Redux

1. Add `applyRTKLensEnhancer()` (or `applyLensEnhancer()`) to your store enhancers.
2. Replace `useSelector` calls with `useSmartSelector` (optionally passing `{ slice }` or `{ shallow: true }`).
3. Keep all existing reducers, actions, and thunks unchanged.

---

## License

MIT © [Yasar Tahir Kose](https://github.com/ytahirkose)
