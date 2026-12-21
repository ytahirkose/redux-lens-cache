---
name: react-lens-cache
description: Use react-lens-cache to eliminate wasted Redux/RTK selector recomputations and React re-renders with slice-version tracking, deep proxy memoization for AI streaming state, WeakMap/LRU caching, normalized entity lenses, and dispatch telemetry.
---

# react-lens-cache Skill

Use this skill when integrating, optimizing, debugging, or migrating Redux / Redux Toolkit + React 18/19 applications with `react-lens-cache`.

## When to Use Which API

| Scenario | Recommended API |
| --- | --- |
| Skip component re-renders on unrelated top-level slices | `applyRTKLensEnhancer()` + `useSmartSelector(sel, { slice })` (or omit `slice` for auto-tracking) |
| High-frequency AI streaming / sibling mutations inside the same slice | `createProxySelector(sel, { memoize: 'weakmap' \| 'lru' })` (optionally composed with `useSmartSelector`) |
| Parameterized derived selectors with object args (Reselect v5 style) | `createSmartSelector(fn, { memoize: 'weakmap' })` |
| Parameterized selectors with bounded memory, TTL, or eviction hooks | `createSmartSelector(fn, { cacheSize, ttl, onEvict })` |
| RTK `createEntityAdapter` normalized `{ ids, entities }` slices | `createEntityLens<RootState, Entity, 'slice'>('slice', { maxSize })` |
| Debugging wasted dispatches or slice dirty counts | `getLensMetrics(store)` or `<LensProvider dev={{ log: true }}>` |
| Non-urgent UI updates | `dispatchTransition(dispatch, work)` |
| Typed app hook | `useSmartSelector.withTypes<RootState>()` (slice keys type-checked) |
| App uses `<Provider context={Ctx}>` | `useSmartSelector(sel, { context: Ctx })` |

## Quick Recipes

### 1. Store setup (RTK)

```ts
import { configureStore } from '@reduxjs/toolkit';
import { applyRTKLensEnhancer, createTypedSmartSelectorHook } from 'react-lens-cache';

export const store = configureStore({
  reducer: { user: userReducer, chat: chatReducer, orders: ordersReducer },
  enhancers: (getDefault) => getDefault().concat(applyRTKLensEnhancer())
});

export type RootState = ReturnType<typeof store.getState>;
export const useAppSmartSelector = createTypedSmartSelectorHook<RootState>();
```

### 2. AI streaming state with `createProxySelector`

```ts
import { createProxySelector } from 'react-lens-cache';

// Reuses cached result even while `s.chat.streamingBuffer` updates every token
const selectThreadTitle = createProxySelector(
  (s: RootState) => ({ title: s.chat.activeThread.title, count: s.chat.messages.length }),
  { memoize: 'weakmap' }
);
```

### 3. GC-friendly WeakMap selector with `createSmartSelector`

```ts
import { createSmartSelector } from 'react-lens-cache';

const selectFiltered = createSmartSelector(
  (items: Item[], query: string) => items.filter((i) => i.name.includes(query)),
  { memoize: 'weakmap' }
);
```

### 4. Metrics snapshot

```ts
import { getLensMetrics } from 'react-lens-cache';

const metrics = getLensMetrics(store);
// { version, totalDispatches, noopDispatches, sliceDirtyCounts, lastDirty }
```

## Pitfalls to Avoid

- When passing `slice`, list **every** top-level slice the selector reads, or the component misses updates. In development a `[react-lens-cache] useSmartSelector: the selector read ...` warning points this out (`sliceCheck`). If unsure, omit `slice`.
- Never mutate state inside `createProxySelector` (`s.items.sort()` throws); copy first.

- Do not call `entityLens.selectWhere(...)` inline during render without hoisting or `useMemo` (unlike `selectById(id)` and `selectMany(ids)`, `selectWhere` does not cache the selector function itself).
- Do not rely on `cacheSize` / `getStats().size` in `'weakmap'` mode — WeakMap entries are non-enumerable, so `size` reports `0`.
- Do not expect `onEvict` `'cleared'` callbacks in `'weakmap'` mode.
- Always treat Redux state as immutable; `react-lens-cache` checks references (`Object.is`) and slice versions.
- For selectors using `s.items.includes(rawExternalRef)` inside `createProxySelector`, compare by primitive ID instead because tracked items are wrapped in read-only Proxies during evaluation.
