# react-lens-cache

[![npm version](https://img.shields.io/npm/v/react-lens-cache.svg)](https://www.npmjs.com/package/react-lens-cache)
[![Live Demo](https://img.shields.io/badge/Live%20Demo-GitHub%20Pages-0ea5e9)](https://ytahirkose.github.io/redux-lens-cache/)
[![bundle size](https://img.shields.io/bundlephobia/minzip/react-lens-cache)](https://bundlephobia.com/result?p=react-lens-cache)
[![TypeScript](https://img.shields.io/badge/TypeScript-Ready-blue)](https://www.typescriptlang.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-green)](https://github.com/ytahirkose/redux-lens-cache/blob/main/LICENSE)

Fine-grained, slice-aware Redux & Redux Toolkit selector with `createEntityLens`, bounded LRU caching, and React 18/19 `useSyncExternalStore` support.

**[Live Demo →](https://ytahirkose.github.io/redux-lens-cache/)** · **[Full Guide →](https://github.com/ytahirkose/redux-lens-cache/blob/main/docs/GUIDE.md)** · **[Changelog →](https://github.com/ytahirkose/redux-lens-cache/blob/main/CHANGELOG.md)**

## Why?

Standard `useSelector` re-runs selectors on **every** dispatch, even for unrelated slices. `react-lens-cache` tracks per-slice versions synchronously during reduction so unrelated selectors skip recomputation and re-renders completely.

## Install

```bash
npm i react-lens-cache
```

## Quick Start

```tsx
import { configureStore, createEntityAdapter } from '@reduxjs/toolkit';
import {
  applyRTKLensEnhancer,
  createEntityLens,
  createTypedSmartSelectorHook,
  createSmartSelector
} from 'react-lens-cache';

export const store = configureStore({
  reducer: { user: userReducer, cart: cartReducer, orders: ordersReducer },
  enhancers: (getDefault) => getDefault().concat(applyRTKLensEnhancer())
});

export type RootState = ReturnType<typeof store.getState>;
export const useAppSmartSelector = createTypedSmartSelectorHook<RootState>();

// Only recomputes when `user` slice changes (or omit `slice` for automatic tracking)
function UserBadge() {
  const name = useAppSmartSelector((s) => s.user.name, { slice: 'user' });
  return <span>{name}</span>;
}

// O(1) WeakMap+LRU cached selectors for RTK createEntityAdapter slices
const ordersLens = createEntityLens<RootState, Order, 'orders'>('orders');
const pinned = ordersLens.selectMany(['ord-1', 'ord-2'])(store.getState());

// Memoized parameterized selector with bounded LRU cache
const selectItem = createSmartSelector((items: Record<string, string>, id: string) => items[id], {
  cacheSize: 200
});
```

## API Summary

| Export | Purpose |
|--------|---------|
| `applyLensEnhancer(opts?)` / `applyRTKLensEnhancer` | Store enhancer tracking synchronous per-slice version diffs (`paths` whitelist; other keys share an `__other__` version) |
| `createEntityLens(sliceKey, opts?)` | Normalized entity adapter selectors (`selectById`, `selectIds`, `selectTotal`, `selectMany`, `selectAll`, `selectEntities`, `selectWhere`) |
| `useSmartSelector(selector, opts?)` | Slice-versioned React hook (`slice`, `shallow`, `equalityFn`) with dynamic conditional slice tracking |
| `createTypedSmartSelectorHook<RootState>()` | Factory for pre-typed `useSmartSelector` hook |
| `createSmartSelector(projector, opts?)` | LRU-cached selector (`cacheSize`, `ttl`, `onEvict(key, value, reason)`) with `.has()`, `.invalidate()`, `.getStats()`, `.cacheSize`, `.clearCache()` |
| `LensProvider` / `useLensConfig` | Optional provider; `dev={{ log: true }}` logs dirty slices (`logLastDirty`) after every state-changing dispatch |
| `dispatchTransition(dispatch, work)` | Runs `work` (callback receiving `dispatch`, an action, or an action array) inside React `startTransition` |
| `shallowEqual` / `diffTopLevel` / `LRU` / `logLastDirty` | Core equality, diffing, LRU, and debug utilities |

## Documentation & Links

- **[Full Guide, RTK Entity & RTK Query Recipes →](https://github.com/ytahirkose/redux-lens-cache/blob/main/docs/GUIDE.md)**
- **[Interactive Live Demo & 5,000-Row Benchmark →](https://ytahirkose.github.io/redux-lens-cache/)**
- **[Report Issues →](https://github.com/ytahirkose/redux-lens-cache/issues)**

## License

MIT © [Yasar Tahir Kose](https://github.com/ytahirkose)
