# Changelog

## 1.2.0 - 2026-12-07

### Fixes
- **Dynamic Conditional Slice Tracking (`useSmartSelector`):** Replaced render-time `trackAccessedSlices` + raw `selector` evaluation with a single-pass `evaluateAndTrackSlices` on initial snapshot or cache miss (slice version change, selector identity change, or explicit slice change). Newly discovered conditional slices are now tracked immediately without stale cache hits, while cache hits remain O(1) with zero Proxy allocations.

### Features
- **`LRU` Eviction Callback:** Added optional `onEvict?: (key: K, value: V) => void` parameter to `LRU` constructor (and `peek(k)` helper).
- **`createSmartSelector` TTL, Eviction & Cache Controls:** Extended `SmartSelectorOptions` with optional `ttl?: number` (ms) and `onEvict?: (key: K, value: R) => void`, and added `.has(...args): boolean` and `.invalidate(...args): boolean` methods.
- **`createEntityLens` Selectors:** Added `selectAll`, `selectEntities`, and `selectWhere(predicate, cacheKey?)` (memoized per slice object via `WeakMap` + `LRU`).

## 1.1.0 - 2026-12-05

### Features
- **Normalized Entity Selectors (`createEntityLens`):** Added `createEntityLens<TState, TEntity, K>(sliceKey, options?)` for Redux Toolkit `createEntityAdapter` slices (`{ ids, entities }`), exposing `selectById`, `selectIds`, `selectTotal`, and `selectMany` backed by per-slice `WeakMap` + bounded `LRU` caching (`maxSize`, default `500`). Unrelated slice dispatches never recompute lookups and `selectMany()` preserves stable array references until the entity slice or requested IDs change.
- **Interactive 5,000-Row Stress Benchmark (`demo/index.html`):** Added a real browser JS benchmark comparing Naive `useSelector` array/filter computation (250,000 wasted recomputations over 50 unrelated dispatches) against `react-lens-cache` (`0` wasted recomputations) with live elapsed time and speedup metrics.
- **Documentation:** Added Redux Toolkit `createEntityAdapter` and RTK Query recipes in `docs/GUIDE.md`.

## 1.0.0 - 2026-12-05

### Release Highlights
- **1.0.0 Production Release:** Graduated `react-lens-cache` out of `0.x` with full React 18/19 and Redux Toolkit 2 support.
- **Collision-Free Selector Cache Keys:** Updated `createSmartSelector` argument serialization to use length-prefixed string tokens (`s<len>:`) and a distinct `bi:` BigInt prefix so pipe-delimited string combinations can never collide.
- **Browser-Safe `LensProvider`:** Guarded `process.env.NODE_ENV` check with `typeof process !== 'undefined'` for native browser ESM environments without bundler polyfills.
- **Dynamic Slice Tracking Polish:** `useSmartSelector` now re-tracks accessed slices automatically if `opts.slice` transitions from an explicit slice hint back to `undefined`.
- **Safe `LRU` Capacity:** Clamped non-finite `LRU` limits safely to default `200` (min `1`).
- **Interactive Demo & Docs:** Added interactive side-by-side Redux comparison + LRU inspector (`demo/index.html`) deployed to GitHub Pages, slimmed package `README.md`, and published full `docs/GUIDE.md`.

## 0.2.0 - 2026-12-05

### Fixes
- **Critical Synchronous Dispatch Fix:** `applyLensEnhancer` now tracks slice versions inside a wrapped reducer (and `replaceReducer`) before Redux notifies `store.subscribe()` listeners, eliminating missed updates on first dispatch.
- **Production & Multi-Slice Auto-Tracking:** Replaced dev-only single-key inference with production-safe multi-slice Proxy access tracking in `useSmartSelector`.
- **Plain Redux Fallback:** `useSmartSelector` now works seamlessly even when `applyLensEnhancer` is not attached to the store.
- **Prop-Dependent Selectors & `undefined` Values:** Inline selectors closing over changing props always recompute when the selector changes, and `undefined` selected values no longer bypass equality checks.
- **Safe Cache Keys in `createSmartSelector`:** Replaced `JSON.stringify(args)` with a `WeakMap`-backed identity serializer so circular objects, functions, and BigInts never throw.

### Features
- Added `createTypedSmartSelectorHook<RootState>()` for ergonomic TypeScript usage.
- Added `slice?: string | string[]` multi-slice hint support in `useSmartSelector`.
- Added `.clearCache()`, `.cacheSize`, `.getStats()` on `createSmartSelector` and `.has()`, `.delete()`, `.clear()`, `.size` on `LRU`.
- Removed duplicate root source files, standardized package `exports` map, and added a full Vitest + React Testing Library test suite.
