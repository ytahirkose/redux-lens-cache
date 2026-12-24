# react-lens-cache

[![npm version](https://img.shields.io/npm/v/react-lens-cache.svg)](https://www.npmjs.com/package/react-lens-cache)
[![Live Demo](https://img.shields.io/badge/Live%20Demo-GitHub%20Pages-0ea5e9)](https://ytahirkose.github.io/redux-lens-cache/)
[![bundle size](https://img.shields.io/bundlephobia/minzip/react-lens-cache)](https://bundlephobia.com/result?p=react-lens-cache)
[![TypeScript](https://img.shields.io/badge/TypeScript-Ready-blue)](https://www.typescriptlang.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-green)](https://github.com/ytahirkose/redux-lens-cache/blob/main/LICENSE)

Fine-grained, slice-aware Redux & Redux Toolkit selector with `createProxySelector`, WeakMap/LRU `createSmartSelector`, `createEntityLens`, `getLensMetrics`, and React 18/19 `useSyncExternalStore` support (SSR + `serverState`). Zero runtime dependencies. npm package `react-lens-cache`; repository `redux-lens-cache`.

**[Live Demo →](https://ytahirkose.github.io/redux-lens-cache/)** · **[Full Guide →](https://github.com/ytahirkose/redux-lens-cache/blob/main/docs/GUIDE.md)** · **[llms.txt →](https://github.com/ytahirkose/redux-lens-cache/blob/main/llms.txt)** · **[Changelog →](https://github.com/ytahirkose/redux-lens-cache/blob/main/CHANGELOG.md)**

## Why?

Standard `useSelector` re-runs **every** mounted selector on **every** dispatch, even for unrelated slices (it then skips the re-render if the result is unchanged). `react-lens-cache` tracks per-slice versions synchronously during reduction, so selectors for unrelated slices do not run at all — and `createProxySelector` goes a step further by tracking accessed **nested** properties, useful for high-frequency AI streaming UIs. In the [deterministic benchmark](https://github.com/ytahirkose/redux-lens-cache/blob/main/docs/GUIDE.md#benchmark-what-is-actually-saved) (52 components, 10 keystrokes), selector executions drop from 520 to 10; renders are 10 in both cases.

## Comparison

| Feature | react-redux `useSelector` | `reselect` v5 | `proxy-memoize` | `react-tracked` | `react-lens-cache` |
| --- | :---: | :---: | :---: | :---: | :---: |
| Skips selectors of unrelated slices | — (all run per dispatch) | — | — | — | Yes (`applyLensEnhancer` + `useSmartSelector`) |
| Deep Proxy property tracking | — | — | Yes | Yes (render-time) | Yes (`createProxySelector`) |
| Frozen/Immer state without copying | N/A | N/A | Copies frozen objects (`proxy-compare`) | Copies frozen objects (`proxy-compare`) | Yes (lazy shadow targets) |
| WeakMap GC-friendly memoization | — | Yes (`weakMapMemoize`) | WeakMap | — | Yes (`memoize: 'weakmap'`) |
| Bounded LRU + TTL + `onEvict` reasons | — | LRU size only | `size` | — | Yes (`createSmartSelector`) |
| Normalized entity selectors | RTK `getSelectors` | — | — | — | Yes (`createEntityLens`, stable across non-entity fields) |
| Dispatch / dirty-slice telemetry | — | — | — | — | Yes (`getLensMetrics`, `resetLensMetrics`) |
| Dev-mode misuse warnings | `stabilityCheck`, `identityFunctionCheck` | `inputStabilityCheck`, `identityFunctionCheck` | — | — | `sliceCheck`, opt-in `stabilityCheck`, read-only state errors |
| SSR `<Provider serverState>` | Yes | N/A | N/A | — | Yes |
| `"use client";` RSC bundle directive | `react-server` export instead | N/A | — | — | Yes (byte 0, ESM & CJS) |
| Runtime dependencies | 0 | 0 | 1 (`proxy-compare`) | 2 (`proxy-compare`, `use-context-selector`) | **0** |

_Sources: package sources and npm registry metadata (react-redux 9.3, reselect 5.4, proxy-memoize 3.0, react-tracked 2.0), December 2026._

When **not** to use it: small apps where `useSelector` cost is negligible; state that does not live in
Redux (e.g. an AI SDK `useChat` hook's local state); apps that mutate Redux state in place.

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
// Dev-only, opt-in: warn when a selector returns a new object on every call
// useAppSmartSelector(selectX, { stabilityCheck: 'once' })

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

// Entity selectors for RTK createEntityAdapter slices (entity type inferred from RootState).
// Results stay referentially stable when other slices or non-entity fields (`status`) change.
const ordersLens = createEntityLens.withTypes<RootState>()('orders');
const pinned = ordersLens.selectMany(['ord-1', 'ord-2'])(store.getState());

// Defensive dispatch telemetry snapshot (resetLensMetrics(store) starts a new measurement)
const metrics = getLensMetrics(store);
// { version, totalDispatches, noopDispatches, sliceDirtyCounts, lastDirty }
```

## API Summary

| Export | Purpose |
|--------|---------|
| `applyLensEnhancer(opts?)` / `applyRTKLensEnhancer` | Store enhancer tracking synchronous per-slice version diffs (`paths` whitelist; other keys share `__other__`) |
| `getLensMetrics(store)` / `resetLensMetrics(store)` | Defensive snapshot `{ version, totalDispatches, noopDispatches, sliceDirtyCounts, lastDirty }` (safe on stores without enhancer) / zero the counters |
| `createProxySelector(selector, opts?)` | Read-only Proxy selector tracking nested accessed properties; frozen state is wrapped lazily (`maxSize`, `memoize: 'lru' \| 'weakmap'`, `equalityFn`, `.clearCache()`, `.getStats()`) |
| `createEntityLens(sliceKey, opts?)` / `createEntityLens.withTypes<RootState>()(sliceKey, opts?)` | Normalized entity adapter selectors memoized on `ids`/`entities` (`selectById`, `selectIds`, `selectTotal`, `selectMany`, `selectAll`, `selectEntities`, `selectWhere`) |
| `useSmartSelector(selector, opts?)` | Slice-versioned React hook (`slice`, `shallow`, `equalityFn`, `context`, `sliceCheck`, opt-in `stabilityCheck`) with dynamic conditional slice tracking; honours `<Provider serverState>` for SSR/hydration |
| `useSmartSelector.withTypes<RootState>()` / `createTypedSmartSelectorHook<RootState>()` | Pre-typed hook; `slice` is type-checked against `RootState` keys |
| `createSmartSelector(projector, opts?)` | Memoized selector (`memoize: 'lru' \| 'weakmap'`, `cacheSize`, `ttl`, `onEvict(key, value, reason)`) with `.has()`, `.invalidate()`, `.getStats()`, `.cacheSize`, `.clearCache()` |
| `LensProvider` / `useLensConfig` | Optional provider; `dev={{ log: true }}` logs dirty slices (`logLastDirty`) after every state-changing dispatch |
| `dispatchTransition(dispatch, work)` | Runs `work` (callback receiving `dispatch`, an action, or an action array) inside React `startTransition`. Store-driven renders stay blocking ([why](https://github.com/ytahirkose/redux-lens-cache/blob/main/docs/GUIDE.md#concurrent-transitions-dispatchtransition)) |
| `shallowEqual` / `diffTopLevel` / `LRU` / `logLastDirty` | Core equality, diffing, LRU, and debug utilities |

## AI Agent & Trust Files

- **[`llms.txt`](https://github.com/ytahirkose/redux-lens-cache/blob/main/llms.txt)** — exported at `react-lens-cache/llms.txt`; **[`llms-full.txt`](https://github.com/ytahirkose/redux-lens-cache/blob/main/llms-full.txt)** (llms.txt + full guide) at `react-lens-cache/llms-full.txt`
- **[`AGENTS.md`](https://github.com/ytahirkose/redux-lens-cache/blob/main/AGENTS.md)** — repository conventions, commands, and invariants
- **[`SECURITY.md`](https://github.com/ytahirkose/redux-lens-cache/blob/main/SECURITY.md)** — supported versions, vulnerability reporting, and security model
- **[`skills/react-lens-cache/SKILL.md`](https://github.com/ytahirkose/redux-lens-cache/blob/main/skills/react-lens-cache/SKILL.md)** — agent skill guide & recipes

## Documentation & Links

- **[Full Guide, RTK Entity & RTK Query Recipes →](https://github.com/ytahirkose/redux-lens-cache/blob/main/docs/GUIDE.md)**
- **[Interactive Live Demo & 5,000-Row Benchmark →](https://ytahirkose.github.io/redux-lens-cache/)**
- **[Troubleshooting (dev warnings explained) →](https://github.com/ytahirkose/redux-lens-cache/blob/main/docs/GUIDE.md#troubleshooting)**
- **[Report Issues →](https://github.com/ytahirkose/redux-lens-cache/issues)**

## License

MIT © [Yasar Tahir Kose](https://github.com/ytahirkose)
