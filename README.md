# react-lens-cache

[![npm version](https://img.shields.io/npm/v/react-lens-cache.svg)](https://www.npmjs.com/package/react-lens-cache)
[![Live Demo](https://img.shields.io/badge/Live%20Demo-GitHub%20Pages-0ea5e9)](https://ytahirkose.github.io/redux-lens-cache/)
[![bundle size](https://img.shields.io/bundlephobia/minzip/react-lens-cache)](https://bundlephobia.com/result?p=react-lens-cache)
[![TypeScript](https://img.shields.io/badge/TypeScript-Ready-blue)](https://www.typescriptlang.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-green)](https://github.com/ytahirkose/redux-lens-cache/blob/main/LICENSE)

Fine-grained, slice-aware Redux & Redux Toolkit selector with `createProxySelector`, WeakMap/LRU `createSmartSelector`, `createEntityLens`, `getLensMetrics`, and React 18/19 `useSyncExternalStore` support. Zero runtime dependencies.

**[Live Demo →](https://ytahirkose.github.io/redux-lens-cache/)** · **[Full Guide →](https://github.com/ytahirkose/redux-lens-cache/blob/main/docs/GUIDE.md)** · **[llms.txt →](https://github.com/ytahirkose/redux-lens-cache/blob/main/llms.txt)** · **[Changelog →](https://github.com/ytahirkose/redux-lens-cache/blob/main/CHANGELOG.md)**

## Why?

Standard `useSelector` re-runs selectors on **every** dispatch, even for unrelated slices. `react-lens-cache` tracks per-slice versions synchronously during reduction so unrelated selectors skip recomputation and re-renders completely — and `createProxySelector` goes a step further by tracking accessed **nested** properties, perfect for high-frequency AI streaming UIs.

## Comparison vs `reselect` v5 & `proxy-memoize`

| Feature | `reselect` v5 | `proxy-memoize` | `react-lens-cache` |
| --- | :---: | :---: | :---: |
| Redux slice-version enhancer & hook | — | — | Yes (`applyLensEnhancer` + `useSmartSelector`) |
| Deep Proxy property tracking | — | Yes | Yes (`createProxySelector`) |
| Frozen/Immer state safe Proxy tracking | N/A | Yes | Yes (shadow-copy + Proxy invariants) |
| WeakMap GC-friendly memoization | Yes (`weakMapMemoize`) | WeakMap | Yes (`memoize: 'weakmap'` on both) |
| Bounded LRU + TTL + `onEvict` reasons | LRU size only | `size` | Yes (`createSmartSelector`) |
| Normalized RTK entity lens (`WeakMap` + LRU) | — | — | Yes (`createEntityLens`) |
| Dispatch / dirty-slice telemetry | — | — | Yes (`getLensMetrics`) |
| Dev-mode misuse warnings | `inputStabilityCheck`, `identityFunctionCheck` | — | `sliceCheck` (wrong `slice` hints), read-only state errors |
| `"use client";` RSC bundle directive | N/A | — | Yes (byte 0, ESM & CJS) |
| Runtime dependencies | 0 | 1 (`proxy-compare`) | **0** |

## AI Chat Streaming in One Paragraph

When an LLM response streams into Redux one token at a time, every `useSelector` in the app re-runs per token. With `applyRTKLensEnhancer()` + `useSmartSelector`, components reading other slices do no work, and `createProxySelector((s) => s.chat.messages)` keeps the message list from re-running while only `chat.streamingBuffer` changes. Only the streaming bubble re-renders. See the [streaming recipe](https://github.com/ytahirkose/redux-lens-cache/blob/main/docs/GUIDE.md#ai-chat--llm-token-streaming) and the live demo panel.

## Install

```bash
npm i react-lens-cache
```

## Quick Start

```tsx
import { configureStore } from '@reduxjs/toolkit';
import {
  applyRTKLensEnhancer,
  createEntityLens,
  createProxySelector,
  createSmartSelector,
  createTypedSmartSelectorHook,
  getLensMetrics
} from 'react-lens-cache';

export const store = configureStore({
  reducer: { user: userReducer, chat: chatReducer, orders: ordersReducer },
  enhancers: (getDefault) => getDefault().concat(applyRTKLensEnhancer())
});

export type RootState = ReturnType<typeof store.getState>;
export const useAppSmartSelector = createTypedSmartSelectorHook<RootState>();
// or: useSmartSelector.withTypes<RootState>()

// Only recomputes when `user` slice changes (or omit `slice` for automatic tracking)
function UserBadge() {
  const name = useAppSmartSelector((s) => s.user.name, { slice: 'user' });
  return <span>{name}</span>;
}

// AI streaming recipe: ignores high-frequency `chat.streamingBuffer` updates
const selectMessageCount = createProxySelector((s: RootState) => s.chat.messages.length, {
  memoize: 'weakmap'
});
function MessageCount() {
  const count = useAppSmartSelector(selectMessageCount, { slice: 'chat' });
  return <span>{count}</span>;
}

// GC-friendly Reselect v5-style WeakMap memoization (with safe primitive/-0/Symbol trie fallback)
const selectItem = createSmartSelector(
  (items: Record<string, string>, id: string) => items[id],
  { memoize: 'weakmap' }
);

// O(1) WeakMap+LRU cached selectors for RTK createEntityAdapter slices
const ordersLens = createEntityLens<RootState, Order, 'orders'>('orders');
const pinned = ordersLens.selectMany(['ord-1', 'ord-2'])(store.getState());

// Defensive dispatch telemetry snapshot
const metrics = getLensMetrics(store);
// { version, totalDispatches, noopDispatches, sliceDirtyCounts, lastDirty }
```

## API Summary

| Export | Purpose |
|--------|---------|
| `applyLensEnhancer(opts?)` / `applyRTKLensEnhancer` | Store enhancer tracking synchronous per-slice version diffs (`paths` whitelist; other keys share `__other__`) |
| `getLensMetrics(store)` | Defensive snapshot `{ version, totalDispatches, noopDispatches, sliceDirtyCounts, lastDirty }` (safe on stores without enhancer) |
| `createProxySelector(selector, opts?)` | Read-only Proxy selector tracking nested accessed properties (`maxSize`, `memoize: 'lru' \| 'weakmap'`, `equalityFn`, `.clearCache()`, `.getStats()`) |
| `createEntityLens(sliceKey, opts?)` | Normalized entity adapter selectors (`selectById`, `selectIds`, `selectTotal`, `selectMany`, `selectAll`, `selectEntities`, `selectWhere`) |
| `useSmartSelector(selector, opts?)` | Slice-versioned React hook (`slice`, `shallow`, `equalityFn`, `context`) with dynamic conditional slice tracking and a dev-only `sliceCheck` that warns about wrong `slice` hints |
| `useSmartSelector.withTypes<RootState>()` / `createTypedSmartSelectorHook<RootState>()` | Pre-typed hook; `slice` is type-checked against `RootState` keys |
| `createSmartSelector(projector, opts?)` | Memoized selector (`memoize: 'lru' \| 'weakmap'`, `cacheSize`, `ttl`, `onEvict(key, value, reason)`) with `.has()`, `.invalidate()`, `.getStats()`, `.cacheSize`, `.clearCache()` |
| `LensProvider` / `useLensConfig` | Optional provider; `dev={{ log: true }}` logs dirty slices (`logLastDirty`) after every state-changing dispatch |
| `dispatchTransition(dispatch, work)` | Runs `work` (callback receiving `dispatch`, an action, or an action array) inside React `startTransition` |
| `shallowEqual` / `diffTopLevel` / `LRU` / `logLastDirty` | Core equality, diffing, LRU, and debug utilities |

## AI Agent & Trust Files

- **[`llms.txt`](./llms.txt)** — exported at `react-lens-cache/llms.txt`; **[`llms-full.txt`](./llms-full.txt)** (llms.txt + full guide) at `react-lens-cache/llms-full.txt`
- **[`AGENTS.md`](./AGENTS.md)** — repository conventions, commands, and invariants
- **[`SECURITY.md`](./SECURITY.md)** — supported versions, vulnerability reporting, and security model
- **[`skills/react-lens-cache/SKILL.md`](./skills/react-lens-cache/SKILL.md)** — agent skill guide & recipes

## Documentation & Links

- **[Full Guide, RTK Entity & RTK Query Recipes →](https://github.com/ytahirkose/redux-lens-cache/blob/main/docs/GUIDE.md)**
- **[Interactive Live Demo & 5,000-Row Benchmark →](https://ytahirkose.github.io/redux-lens-cache/)**
- **[Report Issues →](https://github.com/ytahirkose/redux-lens-cache/issues)**

## License

MIT © [Yasar Tahir Kose](https://github.com/ytahirkose)
