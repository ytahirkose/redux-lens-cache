# rtk-app — react-lens-cache example

A minimal Vite + React 19 + Redux Toolkit app that uses [`react-lens-cache`](../../README.md)
from the workspace (`"react-lens-cache": "workspace:^"`).

What it shows (`src/App.tsx`, `src/store.ts`):

- `applyRTKLensEnhancer()` added to `configureStore` enhancers;
- a typed hook from `useSmartSelector.withTypes<RootState>()`, with `slice` hints checked against
  `RootState` keys at compile time;
- `<LensProvider dev={{ log: true }}>`, which logs the dirty top-level slices (`user`, `products`,
  `ui`) after every state-changing dispatch. Open the browser console and type in the name field:
  only `user` is reported, and only the `UserProfile` selectors run.

The root reducer is a single `createSlice` that owns `{ user, products, ui }`. Immer's structural
sharing keeps untouched top-level keys referentially stable, so per-slice versions work the same as
with `combineReducers`.

## Run

From the repository root:

```bash
pnpm install --frozen-lockfile
pnpm build          # builds lib/ (the example imports the built package)
pnpm example        # Vite dev server
pnpm --filter rtk-app build   # production build (also run in CI)
```

## Performance

See [performance-test-results.md](./performance-test-results.md) for reproducible numbers and
[redux-toolkit-performance-analysis.md](./redux-toolkit-performance-analysis.md) for what is (and
is not) saved compared with `useSelector`.
