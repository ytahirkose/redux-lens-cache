# Redux Toolkit + react-lens-cache: what is saved

This note explains where `react-lens-cache` saves work in a Redux Toolkit app, and where it does
not. Measured numbers are in [performance-test-results.md](./performance-test-results.md).

## How `useSelector` behaves

On every `dispatch`, react-redux notifies every subscribed component. Each `useSelector` runs its
selector against the new state and compares the result with the previous one (`Object.is` by
default). If the result is equal, the component does **not** re-render.

So with plain `useSelector`:

- every selector runs on every dispatch, including selectors for unrelated slices;
- a component re-renders only when its selected value changes — unless the selector builds a new
  object or array on every call (`state.items.filter(...)`, `({ a, b })`), in which case it
  re-renders on every dispatch.

## What `react-lens-cache` changes

`applyRTKLensEnhancer()` records which top-level slices changed during each reduction.
`useSmartSelector` compares those slice versions before running a selector:

| Situation | `useSelector` | `useSmartSelector` |
|-----------|---------------|--------------------|
| Dispatch to an unrelated slice, cheap selector | selector runs, no re-render | selector skipped, no re-render |
| Dispatch to an unrelated slice, selector returns a new array/object | selector runs, **re-render** | selector skipped, no re-render |
| Dispatch to the selector's own slice | selector runs | selector runs |
| Selector returns a new array/object and its slice changed | re-render | re-render (use `shallow`, `createProxySelector` or `createSmartSelector` to keep the reference) |

Within one slice, `createProxySelector` goes one level further: it tracks the nested properties a
selector reads, so a selector over `chat.messages` is not recomputed when only
`chat.streamingBuffer` changes.

For entity slices (`createEntityAdapter`), `createEntityLens` returns stable arrays when other
slices or non-entity fields of the slice (`status`, `error`) change.

## When it does not help

- Small apps with few selectors: the saved work is negligible.
- Selectors that read the slice that changed: they run either way.
- State mutated in place (outside Immer): slice versions cannot see the change.
- Redux-driven renders inside `startTransition` stay blocking with both hooks, because React renders
  `useSyncExternalStore` updates synchronously.
