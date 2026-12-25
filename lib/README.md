# react-lens-cache

React Redux runs the selector of every mounted `useSelector` on every dispatch. This package records which top-level slices changed, so a selector only runs when a slice it reads has changed. It works with Redux and Redux Toolkit and adds no runtime dependencies.

[![npm](https://img.shields.io/npm/v/react-lens-cache.svg)](https://www.npmjs.com/package/react-lens-cache)
[![CI](https://github.com/ytahirkose/redux-lens-cache/actions/workflows/ci.yml/badge.svg)](https://github.com/ytahirkose/redux-lens-cache/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-MIT-yellow.svg)](https://github.com/ytahirkose/redux-lens-cache/blob/main/LICENSE)

[Live demo](https://ytahirkose.github.io/redux-lens-cache/) · [Guide](https://github.com/ytahirkose/redux-lens-cache/blob/main/docs/GUIDE.md) · [Changelog](https://github.com/ytahirkose/redux-lens-cache/blob/main/CHANGELOG.md)

## Install

```bash
npm install react-lens-cache
```

You also need `react` 18 or later, `react-redux` 8 or later and `redux` 4 or later. Redux Toolkit (1.9 or later) is optional.

## Usage

Add the enhancer to your store and create a typed hook:

```ts
// store.ts
import { configureStore, createSlice, type PayloadAction } from '@reduxjs/toolkit';
import { applyRTKLensEnhancer, useSmartSelector } from 'react-lens-cache';

const user = createSlice({
  name: 'user',
  initialState: { name: 'Ada' },
  reducers: {
    renamed: (state, action: PayloadAction<string>) => {
      state.name = action.payload;
    },
  },
});

const chat = createSlice({
  name: 'chat',
  initialState: { messages: [] as { id: string; text: string }[], streamingBuffer: '' },
  reducers: {
    tokenReceived: (state, action: PayloadAction<string>) => {
      state.streamingBuffer += action.payload;
    },
  },
});

export const { renamed } = user.actions;
export const { tokenReceived } = chat.actions;

export const store = configureStore({
  reducer: { user: user.reducer, chat: chat.reducer },
  enhancers: (getDefault) => getDefault().concat(applyRTKLensEnhancer()),
});

export type RootState = ReturnType<typeof store.getState>;
export const useAppSelector = useSmartSelector.withTypes<RootState>();
```

With Redux Toolkit 1.9, `enhancers` receives an array instead: `enhancers: (defaults) => [...defaults, applyRTKLensEnhancer()]`.

Then use the hook like `useSelector`:

```tsx
import { useAppSelector } from './store';

export function UserName() {
  // Does not run when only `chat` changes.
  const name = useAppSelector((s) => s.user.name);
  return <b>{name}</b>;
}
```

The hook finds out which slices a selector reads. You can also name them, which skips that tracking step: `useAppSelector((s) => s.user.name, { slice: 'user' })`. If the selector reads a slice you did not list, you get a warning in development.

## Selectors inside one slice

Slice tracking does not help when the busy field and the field you need are in the same slice. `createProxySelector` remembers the exact fields a selector read and reuses the result until one of them changes:

```tsx
import { createProxySelector } from 'react-lens-cache';
import { useAppSelector, type RootState } from './store';

// Not recomputed while tokens are appended to `chat.streamingBuffer`.
const selectSummary = createProxySelector((s: RootState) => ({
  count: s.chat.messages.length,
  last: s.chat.messages.at(-1)?.text,
}));

export function ChatSummary() {
  const { count, last } = useAppSelector(selectSummary);
  return <p>{count} messages. Last: {last}</p>;
}
```

## What else is included

| Export | Use it for |
| --- | --- |
| `createEntityLens` | Selectors for `createEntityAdapter` slices that keep their arrays when only `status` or `error` changes |
| `createSmartSelector` | Selectors with arguments: an LRU cache with optional expiry, or a WeakMap cache |
| `getLensMetrics`, `resetLensMetrics` | Counting dispatches and seeing which slices they changed |
| `LensProvider` | Logging the changed slices to the console |
| `applyLensEnhancer` | The same enhancer, for stores created with plain Redux |

The [guide](https://github.com/ytahirkose/redux-lens-cache/blob/main/docs/GUIDE.md) covers all options, server rendering, RTK Query and troubleshooting.

## When it helps, and when it does not

It helps when many mounted selectors filter, sort or build objects, and most dispatches touch other slices.

- Selectors that only read a property, like `s.user.name`, do not get faster. Checking the slice version costs at least as much as running them.
- Renders do not go down if your selectors already return stable values. React Redux skips those renders too. In our [benchmark](https://github.com/ytahirkose/redux-lens-cache/blob/main/docs/GUIDE.md#benchmark-what-is-actually-saved), selector runs drop from 520 to 10 and renders stay at 10.
- The first run of a proxy selector is much slower than a plain one, because every object it reads is wrapped. For a long list that changes often, use [Reselect](https://github.com/reduxjs/reselect) or `createSmartSelector`.
- State must be updated immutably. Changes made in place are not seen.
- State outside Redux, such as the local state of a chat hook, is not covered.

If you only need memoized selectors, Reselect is enough, and Redux Toolkit already includes it.

## More

[Security policy](https://github.com/ytahirkose/redux-lens-cache/blob/main/SECURITY.md) · [Contributing](https://github.com/ytahirkose/redux-lens-cache/blob/main/CONTRIBUTING.md) · For coding agents: [llms.txt](https://github.com/ytahirkose/redux-lens-cache/blob/main/llms.txt), [llms-full.txt](https://github.com/ytahirkose/redux-lens-cache/blob/main/llms-full.txt)

MIT © [Yaşar Tahir Köse](https://github.com/ytahirkose)
