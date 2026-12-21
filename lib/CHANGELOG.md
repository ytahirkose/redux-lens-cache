# Changelog

## [Unreleased]

## [1.5.0] - 2026-12-21

### Fixes
- **`useSmartSelector({ slice: [] })`** froze the selected value forever (an empty version list always "matched"). An empty array now means automatic slice tracking, like omitting `slice`.
- **`createEntityLens`:** `selectAll`, `selectMany(ids)` and `selectWhere(...)` returned a new `[]` on every call when the entity slice was missing, which triggers react-redux `useSelector` stability-check warnings and needless re-renders. They now return a shared, frozen empty array.
- **`createProxySelector`:** mutating state inside a selector (`s.items.sort()`, `delete s.a`, `Object.defineProperty`) now throws a `TypeError` explaining that state is read-only inside selectors. Previously it was silently ignored in sloppy-mode code and produced an opaque proxy-trap error in strict mode.
- **Dev-mode detection:** `LensProvider`'s missing-Provider warning was gated on `typeof process !== 'undefined'`, so it never fired in Vite and other browser dev builds. Dev checks now read `process.env.NODE_ENV` literally (bundlers can replace it) inside a `try/catch`, and are skipped when neither `process` nor a bundler replacement exists.
- **`useSmartSelector` typing:** `slice` accepts readonly arrays (`as const` tuples).

### Features
- **Dev-only slice-hint check (`sliceCheck: 'once' | 'always' | 'never'`, default `'once'`):** when `slice` is given, `useSmartSelector` verifies on its first computation (non-production builds only) that the selector reads no other top-level slices, and `console.warn`s with the missing keys. A wrong hint previously made components silently miss updates.
- **`useSmartSelector.withTypes<RootState>()`** (react-redux `useSelector.withTypes` parity). Typed hooks from `withTypes` and `createTypedSmartSelectorHook` now type-check `slice` against the top-level keys of `RootState`.
- **`context` option** on `useSmartSelector` for apps using `<Provider context={MyContext}>`.
- New exported types: `UseSmartSelector`, `TypedUseSmartSelector`, `SliceCheckMode`.
- The error thrown outside a `<Provider>` is clearer.

### Tooling, CI & Security
- Cleared all `pnpm audit` advisories in dev dependencies: `vitest` 3 → 4.1.12 (fixes `tinypool` critical and `@vitest/mocker` moderate), and `esbuild` overridden to `>=0.28.1`. The published package still has zero runtime dependencies.
- `pnpm-lock.yaml` is now committed, and CI and the Pages deploy install with `--frozen-lockfile`, so builds are reproducible.
- CI now runs on Node 20, 22 and 24 and:
  - checks the `"use client"` banner in the dist and the tarball contents;
  - builds the example app;
  - has a React 18 + react-redux 8 compatibility job.
- Added an SSR (`renderToString`) regression test.

### Docs & Demo
- The demo has a new **AI chat token-streaming** panel: 200 streamed tokens cause 200 recomputations with a plain selector and 1 with `createProxySelector`.
- README, GUIDE, `llms.txt`, the new `llms-full.txt` (exported as `react-lens-cache/llms-full.txt`), `AGENTS.md` and the agent skill now cover the new options and include a streaming-chat recipe.

## [1.4.0] - 2026-12-20

### Features
- **`createProxySelector(selector, options?)`** (`proxy-memoize` parity): Tracks only accessed nested properties with a read-only `Proxy`, reusing memoized results when unrelated sibling keys or high-frequency AI streaming buffers mutate. Supports `maxSize` (default `10`), `memoize: 'lru' | 'weakmap'`, `equalityFn`, `.clearCache()`, and `.getStats()`. Safely handles frozen/sealed RTK/Immer state via shadow copies, Proxy invariants, cyclic inputs/outputs, `in` / `Object.keys` / spread / `getOwnPropertyDescriptor` / `getPrototypeOf`, non-proxyable built-ins (`Map`, `Set`, `Date`, `RegExp`, `ArrayBuffer`, typed arrays, private-field class instances), and proxy unwrapping with `compareRef` identity invalidation.
- **`memoize?: 'lru' | 'weakmap'` on `createSmartSelector`** (Reselect v5 parity): Adds GC-friendly WeakMap-trie memoization keyed by object/function/unique-symbol references with safe `Map` + `-0` branch fallback for primitives. Keeps `'lru'` as the default (100% backwards-compatible).
- **`getLensMetrics(store)`**: Returns a defensive, JSON-serializable snapshot `{ version, totalDispatches, noopDispatches, sliceDirtyCounts, lastDirty }` backed by a `WeakMap<LensMeta, InternalLensMetrics>`. Returns a zeroed snapshot gracefully for stores without `applyLensEnhancer` (or `null`/`undefined`).
- **AI Discoverability & Trust Files**: Added `llms.txt` (exported at `react-lens-cache/llms.txt`), `AGENTS.md`, `SECURITY.md`, and `skills/react-lens-cache/SKILL.md` at both repo root and inside `lib/` (shipped in the npm tarball).

### Fixes & Security Hardening
- **RSC / Next.js App Router directive:** Added `"use client";` banner at byte 0 of both `dist/index.js` and `dist/index.cjs`.
- **`createEntityLens` prototype safety:** Guarded slice lookup (`state[sliceKey]`) and entity lookup (`slice.entities[id]`) with `Object.prototype.hasOwnProperty.call` so `'toString'`, `'constructor'`, and `'__proto__'` no longer return prototype properties. Froze shared empty singletons (`EMPTY_IDS`, `EMPTY_ENTITIES_MAP`).
- **`applyLensEnhancer` & `diffTopLevel`:** Replaced `for..in` in `otherKeysChanged` with `Object.keys` + `hasOwnProperty` (ignoring inherited properties and detecting non-whitelisted keys added with `undefined`). Used `hasOwnProperty` in `diffTopLevel` and handled non-plain built-ins (`Date`, `RegExp`, `Map`, `Set`, `ArrayBuffer`, typed arrays). Fixed `@@INIT` guard (`ready = true` after `createStore`) so `totalDispatches` starts at `0` even with `preloadedState`. Made `replaceReducer` atomic when `nextReducer` throws and avoided double-bumping `meta.version`. Populated `metrics.sliceDirtyCounts` via `Object.defineProperty` to stay immune to `'__proto__'` keys.
- **`shallowEqual`:** Now distinguishes arrays vs plain objects and compares `Date`, `RegExp`, `Map`, and `Set` contents instead of treating distinct instances with zero own keys as equal.
- **`useSmartSelector`:** Checked `committed.store === store` so switching `<Provider store={...}>` never returns a stale cached value from a previous store with matching slice versions. Reset `tracking = false` in `finally` on throwing selectors, skipped Proxy wrapping for non-plain root state (e.g. `Map`), treated symbol property accesses on root state as `ROOT_KEY`, copied `opts.slice` arrays defensively, and length-prefixed `explicitSliceKey` to prevent `\0` collisions.
- **`createSmartSelector`:** Eliminated unbounded module-level `symbolIds` retention by feature-detecting ES2023 WeakMap symbol keys and falling back to per-selector Maps cleared by `clearCache()` on legacy ES2020 engines. Fixed `ttl <= 0` / `Infinity` / `NaN` handling so expired/zero TTL entries never evict live entries, and fixed `.invalidate()` on already-expired entries to return `false` and report `'expired'`.
- **`logLastDirty`:** Guarded against `undefined`/`null` store inputs.

## [1.3.0] - 2026-12-13

### Fixes
- **`applyLensEnhancer({ paths })`:** top-level keys outside the whitelist previously never received a version, so selectors reading them stayed at version `0` and served stale values forever. Non-whitelisted changes now bump a shared `__other__` catch-all version that those selectors depend on (`LensMeta.paths` exposes the whitelist).
- **`useSmartSelector`:** `getSnapshot` is now a pure, closure-memoized function of (state, slice versions, selector, slice hint); refs are only written in an effect after commit, so discarded concurrent renders no longer corrupt the cache. A stable selector no longer recomputes when only an inline `equalityFn` changes.
- **`useSmartSelector` auto-tracking:** `'key' in state` is now tracked, enumerating the state (`Object.keys`, spread) depends on the whole state, and a selector returning the state itself (`s => s`) gets the real state instead of the internal tracking Proxy.
- **`createSmartSelector` keys:** distinct Symbols with the same description (`Symbol('a')`) no longer collide, and `-0` / `0` are now distinct keys (`Object.is` semantics).
- **`createSmartSelector` TTL:** expired entries are pruned on cache writes, `.cacheSize` and `.getStats()` (so they no longer count toward capacity or push live entries out).
- **`lastDirty`:** a dispatch that does not change state now clears `store.__lens.lastDirty` instead of keeping the previous dispatch's slices.
- **Package `exports`:** CommonJS consumers now resolve `./dist/index.d.cts` types (`require` condition) instead of the ESM `.d.ts`; `./package.json` is exported.
- **Peer dependencies:** removed `react-dom` (never imported by the library).
- **Package contents:** `lib/LICENSE` added so the published tarball actually ships the license listed in `files`.
- **Example app (`examples/rtk-app`):** removed stale `tsc`-emitted `src/App.js`, `src/main.js`, `src/store.js` and `vite.config.js` (Vite resolved `./App`/`./store` to these `.js` files ahead of the `.tsx`/`.ts` sources); `tsconfig.json` now uses project references so `tsc -b` no longer emits next to sources; fixed `store.ts` (the same slice reducer was mounted under three keys) and the TS errors this exposed; ignored the generated files.

### Features
- **`LensProvider dev={{ log: true, label? }}`** is now wired: it logs the dirty slices (`logLastDirty`) after every state-changing dispatch. `useLensConfig()` returns the normalized config.
- **`dispatchTransition(dispatch, work)`:** `work` may be a callback that now receives `dispatch`, a single action, or an array of actions. Existing zero-argument callbacks keep working.
- **`createEntityLens`:** `selectById(id)` and `selectMany(ids)` return cached, referentially stable selectors per argument (bounded by `maxSize`), so inline use in render no longer creates a new selector each time.
- **`LRU.keys()`** iterator; new exported types `SmartSelectorEvictReason`, `TransitionWork`, `LensConfig`, `LensProviderProps`.

### Behaviour changes
- `createSmartSelector` `onEvict` now fires for every removal with a third `reason` argument: `'capacity' | 'expired' | 'invalidated' | 'cleared'` (previously capacity evictions only).
- `dispatchTransition` callbacks receive `dispatch` as their first argument; non-function values are dispatched.
- With `paths`, selectors reading non-whitelisted keys now update (and recompute when any non-whitelisted key changes).

### Docs
- GUIDE API tables now cover `selectAll`, `selectEntities`, `selectWhere`, `ttl`, `onEvict`, `has`, `invalidate`, `LensProvider` and `dispatchTransition`; entity caches are documented as per slice *object* (not per version); dev logging is documented as actually wired.
- Root `CHANGELOG.md` and `lib/CHANGELOG.md` are reconciled (identical).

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
