/**
 * Deterministic work counts used by docs/GUIDE.md ("Benchmark: what is actually saved") and
 * examples/rtk-app/performance-test-results.md. Counts (not timings), so they are reproducible
 * on any machine: `pnpm --filter react-lens-cache exec vitest --run benchmark-counts`.
 */
import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, act } from '@testing-library/react';
import { configureStore, createSlice, type PayloadAction } from '@reduxjs/toolkit';
import { Provider, useSelector } from 'react-redux';
import { applyRTKLensEnhancer, useSmartSelector } from '../index';

const ROWS = 50;
const KEYSTROKES = 10;

function makeStore() {
  const app = createSlice({
    name: 'app',
    initialState: {
      user: { name: '', email: 'a@b.c' },
      products: { items: Array.from({ length: ROWS }, (_, i) => ({ id: i, name: `P${i}` })) },
      ui: { modal: { isOpen: false } }
    },
    reducers: {
      updateName: (s, a: PayloadAction<string>) => {
        s.user.name = a.payload;
      }
    }
  });
  const store = configureStore({
    reducer: app.reducer,
    enhancers: (g) => g().concat(applyRTKLensEnhancer())
  });
  return { store, updateName: app.actions.updateName };
}
type Root = ReturnType<ReturnType<typeof makeStore>['store']['getState']>;

type Mode = 'useSelector' | 'useSmartSelector (slice hint)' | 'useSmartSelector (auto-tracked)';

function measure(mode: Mode) {
  const { store, updateName } = makeStore();
  let selectorRuns = 0;
  let renders = 0;
  const useSel = <T,>(sel: (s: Root) => T, slice: keyof Root): T => {
    const counted = React.useCallback(
      (s: Root) => {
        selectorRuns++;
        return sel(s);
      },
      []
    );
    if (mode === 'useSelector') {
      return useSelector(counted, { devModeChecks: { stabilityCheck: 'never', identityFunctionCheck: 'never' } });
    }
    return useSmartSelector(counted, mode === 'useSmartSelector (slice hint)' ? { slice } : {});
  };
  const Row = React.memo(function Row({ i }: { i: number }) {
    renders++;
    return <li>{useSel((s) => s.products.items[i].name, 'products')}</li>;
  });
  function Name() {
    renders++;
    return <b>{useSel((s) => s.user.name, 'user')}</b>;
  }
  function Modal() {
    renders++;
    return <i>{String(useSel((s) => s.ui.modal.isOpen, 'ui'))}</i>;
  }
  render(
    <Provider store={store}>
      <Name />
      <Modal />
      <ul>
        {Array.from({ length: ROWS }, (_, i) => (
          <Row key={i} i={i} />
        ))}
      </ul>
    </Provider>
  );
  selectorRuns = 0;
  renders = 0;
  for (let k = 1; k <= KEYSTROKES; k++) {
    act(() => {
      store.dispatch(updateName('x'.repeat(k)));
    });
  }
  return { selectorRuns, renders };
}

describe(`work for ${KEYSTROKES} keystrokes in a ${ROWS + 2}-component tree`, () => {
  it('useSelector re-runs every selector; useSmartSelector only the user selector', () => {
    const results = {
      useSelector: measure('useSelector'),
      sliceHint: measure('useSmartSelector (slice hint)'),
      auto: measure('useSmartSelector (auto-tracked)')
    };
    // Renders are the same: react-redux also skips re-rendering when the result is unchanged.
    expect(results.useSelector.renders).toBe(KEYSTROKES);
    expect(results.sliceHint.renders).toBe(KEYSTROKES);
    expect(results.auto.renders).toBe(KEYSTROKES);
    // What changes is how many selectors execute per dispatch.
    // useSelector: every mounted selector runs on every dispatch (52 selectors x 10 dispatches = 520).
    expect(results.useSelector.selectorRuns).toBe(KEYSTROKES * (ROWS + 2));
    // useSmartSelector: only the selector reading the changed `user` slice runs, once per dispatch.
    expect(results.sliceHint.selectorRuns).toBe(KEYSTROKES);
    expect(results.auto.selectorRuns).toBe(KEYSTROKES);
  });
});
