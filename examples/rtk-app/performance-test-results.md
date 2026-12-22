# Performance results (reproducible)

These numbers are **counts**, not timings, so they are the same on every machine. They come from
[`lib/src/__tests__/benchmark-counts.test.tsx`](../../lib/src/__tests__/benchmark-counts.test.tsx),
which asserts them on every CI run.

Reproduce from the repository root:

```bash
pnpm --filter react-lens-cache exec vitest --run benchmark-counts
```

## Setup

- Redux Toolkit store with the same shape as this example: one `createSlice` owning
  `{ user, products, ui }`, plus `applyRTKLensEnhancer()`.
- `products.items` holds 50 products.
- Component tree: a name field (`s.user.name`), a modal flag (`s.ui.modal.isOpen`) and 50
  `React.memo` product rows (`s.products.items[i].name`) — 52 components, one selector each.
- Scenario: 10 keystrokes in the name field (10 `updateName` dispatches to the `user` slice).
- react-redux dev-mode checks are disabled for `useSelector` so they do not add extra runs.

## Results

| Hook | Selector executions | Component renders |
|------|--------------------:|------------------:|
| `useSelector` | 520 | 10 |
| `useSmartSelector` with `slice` hints | 10 | 10 |
| `useSmartSelector` auto-tracked (no `slice`) | 10 | 10 |

## How to read this

- **Renders are equal.** react-redux `useSelector` already skips a re-render when the selected
  value is `Object.is`-equal to the previous one, so the 50 product rows do not re-render in either
  case.
- **Selector executions differ.** With `useSelector`, all 52 selectors run on every dispatch
  (52 × 10 = 520). With `useSmartSelector`, only the selector that reads the changed `user` slice
  runs (1 × 10 = 10).
- The saving therefore scales with the number of mounted selectors and how expensive each one is
  (filtering, sorting, deriving objects). Cheap property reads like the ones above cost little
  either way; derived selectors are where the difference shows. Selectors that build new
  objects/arrays also cause re-renders with `useSelector` unless they are memoized.

Wall-clock timings depend on hardware, React version and dev/prod mode, so none are quoted here.
The live demo (<https://ytahirkose.github.io/redux-lens-cache/>) shows selector-run and render
counters for a 5,000-row table that you can run in your own browser.
