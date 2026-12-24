# react-lens-cache

Zero-dependency slice-aware selectors and caching for Redux and Redux Toolkit (React 18/19, `useSyncExternalStore`, SSR-safe). npm package: `react-lens-cache`; repository: `redux-lens-cache`.

[![npm](https://img.shields.io/npm/v/react-lens-cache.svg)](https://www.npmjs.com/package/react-lens-cache)
[![CI](https://github.com/ytahirkose/redux-lens-cache/actions/workflows/ci.yml/badge.svg)](https://github.com/ytahirkose/redux-lens-cache/actions/workflows/ci.yml)
[![Demo](https://img.shields.io/badge/demo-live-0ea5e9)](https://ytahirkose.github.io/redux-lens-cache/)
[![License](https://img.shields.io/badge/license-MIT-yellow.svg)](https://github.com/ytahirkose/redux-lens-cache/blob/main/LICENSE)

[Demo](https://ytahirkose.github.io/redux-lens-cache/) · [Guide](https://github.com/ytahirkose/redux-lens-cache/blob/main/docs/GUIDE.md) · [Changelog](https://github.com/ytahirkose/redux-lens-cache/blob/main/CHANGELOG.md) · [llms.txt](https://github.com/ytahirkose/redux-lens-cache/blob/main/llms.txt)

## Why

`useSelector` runs every mounted selector on every dispatch. `react-lens-cache` tracks per-slice versions synchronously during reduction so selectors for unrelated slices are skipped entirely, and `createProxySelector` tracks nested accessed properties for high-frequency updates like streaming chat buffers. In the [benchmark](https://github.com/ytahirkose/redux-lens-cache/blob/main/docs/GUIDE.md#benchmark-what-is-actually-saved) (52 components, 10 keystrokes), selector calls drop from 520 to 10.

## Install

```bash
npm install react-lens-cache
```

## Quick Start

```tsx
import { configureStore } from '@reduxjs/toolkit';
import {
  applyRTKLensEnhancer,
  createEntityLens,
  createProxySelector,
  createTypedSmartSelectorHook,
  getLensMetrics,
} from 'react-lens-cache';

export const store = configureStore({
  reducer: { user: userReducer, chat: chatReducer, orders: ordersReducer },
  enhancers: (getDefault) => getDefault().concat(applyRTKLensEnhancer()),
});

export type RootState = ReturnType<typeof store.getState>;
export const useAppSmartSelector = createTypedSmartSelectorHook<RootState>();

// Skipped whenever unrelated slices change
const userName = useAppSmartSelector((s) => s.user.name, { slice: 'user' });

// Ignores frequent chat.streamingBuffer changes
const selectMessageCount = createProxySelector((s: RootState) => s.chat.messages.length, {
  memoize: 'weakmap',
});

// Normalized RTK entity selectors stable across non-entity fields
const ordersLens = createEntityLens.withTypes<RootState>()('orders');
const metrics = getLensMetrics(store);
```

## Core API

| Export | Purpose |
| --- | --- |
| `applyLensEnhancer` / `applyRTKLensEnhancer` | Store enhancer tracking per-slice version diffs |
| `useSmartSelector` / `createTypedSmartSelectorHook` | Slice-versioned React hook (`slice`, `shallow`, `equalityFn`, `stabilityCheck`) |
| `createProxySelector` | Read-only Proxy selector for nested tracking without copying frozen state |
| `createSmartSelector` | Memoized selector with `weakmap` or bounded `lru` + `ttl` + `onEvict` |
| `createEntityLens` | Normalized `createEntityAdapter` selectors (`selectById`, `selectMany`, `selectWhere`) |
| `getLensMetrics` / `resetLensMetrics` | Dispatch and dirty-slice telemetry snapshot |

## When to use

Skip this for small apps where `useSelector` cost is negligible, state outside Redux (such as local `useChat` hooks), or stores that mutate state in place. Use `reselect` v5 if you only need memoized selector composition, or `proxy-memoize` for standalone proxy tracking. Pick `react-lens-cache` when you want zero-dependency slice skipping, lazy frozen-state proxies, entity lenses, and telemetry in Redux/RTK.

## Docs

- [Full Guide](https://github.com/ytahirkose/redux-lens-cache/blob/main/docs/GUIDE.md) · [Changelog](https://github.com/ytahirkose/redux-lens-cache/blob/main/CHANGELOG.md) · [SECURITY.md](https://github.com/ytahirkose/redux-lens-cache/blob/main/SECURITY.md)
- [AGENTS.md](https://github.com/ytahirkose/redux-lens-cache/blob/main/AGENTS.md) · [llms.txt](https://github.com/ytahirkose/redux-lens-cache/blob/main/llms.txt) · [llms-full.txt](https://github.com/ytahirkose/redux-lens-cache/blob/main/llms-full.txt)

MIT © [Yasar Tahir Kose](https://github.com/ytahirkose)
