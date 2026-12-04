# Changelog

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
