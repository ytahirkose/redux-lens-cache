import React, { useState } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import {
  configureStore,
  createEntityAdapter,
  createSlice,
  type PayloadAction
} from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import {
  applyLensEnhancer,
  applyRTKLensEnhancer,
  createEntityLens,
  createSmartSelector,
  dispatchTransition,
  LensProvider,
  useSmartSelector,
  type StoreWithLens
} from '../index';

const counter = (name: string) =>
  createSlice({
    name,
    initialState: { value: 0 },
    reducers: {
      inc(state) {
        state.value += 1;
      },
      set(state, action: PayloadAction<number>) {
        state.value = action.payload;
      }
    }
  });

const a = counter('a');
const b = counter('b');
const c = counter('c');

function makeStore(paths?: string[]) {
  return configureStore({
    reducer: { a: a.reducer, b: b.reducer, c: c.reducer },
    enhancers: (getDefault) => getDefault().concat(applyLensEnhancer(paths ? { paths } : {}))
  });
}
type State = ReturnType<ReturnType<typeof makeStore>['getState']>;

describe('audit fixes', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('applyLensEnhancer({ paths }) whitelist', () => {
    it('updates selectors that read non-whitelisted slices (auto-tracked and explicit)', () => {
      const store = makeStore(['a']);
      let aCalls = 0;
      const selectA = (s: State) => {
        aCalls++;
        return s.a.value;
      };
      function View() {
        const av = useSmartSelector(selectA);
        const bv = useSmartSelector((s: State) => s.b.value);
        const cv = useSmartSelector((s: State) => s.c.value, { slice: 'c' });
        return <span data-testid="v">{`${av}-${bv}-${cv}`}</span>;
      }
      const Memo = React.memo(View);
      render(
        <Provider store={store}>
          <Memo />
        </Provider>
      );
      expect(screen.getByTestId('v')).toHaveTextContent('0-0-0');
      const before = aCalls;

      act(() => {
        store.dispatch(b.actions.inc());
      });
      expect(screen.getByTestId('v')).toHaveTextContent('0-1-0');
      // whitelisted slice `a` was untouched => its selector was not recomputed
      expect(aCalls).toBe(before);

      act(() => {
        store.dispatch(c.actions.set(5));
      });
      expect(screen.getByTestId('v')).toHaveTextContent('0-1-5');

      act(() => {
        store.dispatch(a.actions.inc());
      });
      expect(screen.getByTestId('v')).toHaveTextContent('1-1-5');

      const lens = (store as unknown as StoreWithLens).__lens!;
      expect(lens.sliceVersions.get('__other__')).toBe(2);
      expect(lens.sliceVersions.get('a')).toBe(1);
    });
  });

  describe('useSmartSelector tracking edge cases', () => {
    it('never returns the tracking proxy and tracks `in` / key enumeration', () => {
      const store = makeStore();
      let identity: unknown;
      let keysCalls = 0;
      function View() {
        identity = useSmartSelector((s: State) => s);
        const hasB = useSmartSelector((s: State) => ('b' in s ? s.c.value : -1));
        const keys = useSmartSelector((s: State) => {
          keysCalls++;
          return Object.keys(s).length;
        });
        return <span data-testid="v">{`${hasB}-${keys}`}</span>;
      }
      render(
        <Provider store={store}>
          <View />
        </Provider>
      );
      expect(identity).toBe(store.getState());
      act(() => {
        store.dispatch(c.actions.set(3));
      });
      expect(screen.getByTestId('v')).toHaveTextContent('3-3');
      expect(identity).toBe(store.getState());
      expect(keysCalls).toBeGreaterThan(1);
    });

    it('does not recompute a stable selector when only an inline equalityFn changes', () => {
      const store = makeStore();
      let calls = 0;
      const selectA = (s: State) => {
        calls++;
        return s.a.value;
      };
      function View() {
        const [n, setN] = useState(0);
        const v = useSmartSelector(selectA, { equalityFn: (x, y) => x === y });
        return (
          <button data-testid="btn" onClick={() => setN(n + 1)}>
            {`${v}:${n}`}
          </button>
        );
      }
      render(
        <Provider store={store}>
          <View />
        </Provider>
      );
      const initial = calls;
      fireEvent.click(screen.getByTestId('btn'));
      fireEvent.click(screen.getByTestId('btn'));
      expect(screen.getByTestId('btn')).toHaveTextContent('0:2');
      expect(calls).toBe(initial);
      act(() => {
        store.dispatch(a.actions.inc());
      });
      expect(screen.getByTestId('btn')).toHaveTextContent('1:2');
    });

    it('clears lastDirty after a no-op dispatch', () => {
      const store = makeStore();
      store.dispatch(a.actions.inc());
      const lens = (store as unknown as StoreWithLens).__lens!;
      expect(Array.from(lens.lastDirty)).toEqual(['a']);
      store.dispatch({ type: 'unknown/noop' });
      expect(lens.lastDirty.size).toBe(0);
    });
  });

  describe('createSmartSelector keys', () => {
    it('distinguishes distinct symbols with the same description and -0 vs 0', () => {
      const projector = vi.fn((x: unknown) => ({ x }));
      const sel = createSmartSelector(projector);
      const s1 = Symbol('a');
      const s2 = Symbol('a');
      expect(sel(s1)).not.toBe(sel(s2));
      expect(sel(s1)).toBe(sel(s1));
      expect(sel(Symbol.for('reg'))).toBe(sel(Symbol.for('reg')));
      expect(sel(0)).not.toBe(sel(-0));
      expect(sel(-0).x).toBe(-0);
      expect(sel(NaN)).toBe(sel(NaN));
    });
  });

  describe('createSmartSelector TTL pruning and onEvict reasons', () => {
    it('prunes expired entries from cacheSize/getStats and reports eviction reasons', () => {
      vi.useFakeTimers();
      vi.setSystemTime(1_000);
      const onEvict = vi.fn();
      const sel = createSmartSelector((n: number) => ({ n }), { ttl: 100, cacheSize: 2, onEvict });

      sel(1);
      sel(2);
      expect(sel.cacheSize).toBe(2);

      vi.setSystemTime(1_150);
      expect(sel.cacheSize).toBe(0);
      expect(sel.getStats().size).toBe(0);
      expect(onEvict).toHaveBeenCalledTimes(2);
      expect(onEvict).toHaveBeenNthCalledWith(1, 'n:1', { n: 1 }, 'expired');
      expect(onEvict).toHaveBeenNthCalledWith(2, 'n:2', { n: 2 }, 'expired');

      onEvict.mockClear();
      sel(3);
      sel(4);
      sel(5);
      expect(onEvict).toHaveBeenCalledWith('n:3', { n: 3 }, 'capacity');

      expect(sel.invalidate(4)).toBe(true);
      expect(onEvict).toHaveBeenLastCalledWith('n:4', { n: 4 }, 'invalidated');
      expect(sel.invalidate(4)).toBe(false);

      sel.clearCache();
      expect(onEvict).toHaveBeenLastCalledWith('n:5', { n: 5 }, 'cleared');
      expect(sel.cacheSize).toBe(0);
    });

    it('expired entries do not push live entries out on set', () => {
      vi.useFakeTimers();
      vi.setSystemTime(0);
      const onEvict = vi.fn();
      const sel = createSmartSelector((n: number) => n * 2, { ttl: 50, cacheSize: 2, onEvict });
      sel(1);
      vi.setSystemTime(40);
      sel(2);
      vi.setSystemTime(60); // entry 1 expired, entry 2 alive
      sel(3);
      expect(sel.has(2)).toBe(true);
      expect(onEvict).toHaveBeenCalledWith('n:1', 2, 'expired');
      expect(onEvict).not.toHaveBeenCalledWith(expect.anything(), expect.anything(), 'capacity');
    });
  });

  describe('createEntityLens selector factories', () => {
    it('returns referentially stable selectors per id / id list', () => {
      interface Item {
        id: string;
        label: string;
      }
      const adapter = createEntityAdapter<Item>();
      const items = createSlice({
        name: 'items',
        initialState: adapter.getInitialState(undefined, [{ id: 'x', label: 'X' }]),
        reducers: { upsert: adapter.upsertOne }
      });
      const store = configureStore({
        reducer: { items: items.reducer, a: a.reducer },
        enhancers: (getDefault) => getDefault().concat(applyRTKLensEnhancer())
      });
      type S = ReturnType<typeof store.getState>;
      const lens = createEntityLens<S, Item, 'items'>('items');

      expect(lens.selectById('x')).toBe(lens.selectById('x'));
      expect(lens.selectById(1)).not.toBe(lens.selectById('1'));
      expect(lens.selectMany(['x', 'y'])).toBe(lens.selectMany(['x', 'y']));
      expect(lens.selectMany(['x', 'y'])).not.toBe(lens.selectMany(['y', 'x']));

      let renders = 0;
      function Row({ id }: { id: string }) {
        renders++;
        const item = useSmartSelector(lens.selectById(id));
        return <span data-testid="row">{item?.label}</span>;
      }
      function Parent() {
        const [, setN] = useState(0);
        return (
          <>
            <button data-testid="rerender" onClick={() => setN((n) => n + 1)} />
            <Row id="x" />
          </>
        );
      }
      render(
        <Provider store={store}>
          <Parent />
        </Provider>
      );
      expect(screen.getByTestId('row')).toHaveTextContent('X');
      act(() => {
        store.dispatch(items.actions.upsert({ id: 'x', label: 'X2' }));
      });
      expect(screen.getByTestId('row')).toHaveTextContent('X2');
      const r = renders;
      act(() => {
        store.dispatch(a.actions.inc());
      });
      expect(renders).toBe(r);
    });
  });

  describe('dispatchTransition', () => {
    it('passes dispatch to the callback and accepts actions / action arrays', () => {
      const store = makeStore();
      const received: unknown[] = [];
      dispatchTransition(store.dispatch, (d) => {
        received.push(d);
        d(a.actions.inc());
      });
      expect(received[0]).toBe(store.dispatch);
      dispatchTransition(store.dispatch, b.actions.inc());
      dispatchTransition(store.dispatch, [c.actions.inc(), c.actions.inc()]);
      // legacy zero-arg form still works
      dispatchTransition(store.dispatch, () => {
        store.dispatch(a.actions.inc());
      });
      expect(store.getState()).toEqual({ a: { value: 2 }, b: { value: 1 }, c: { value: 2 } });
    });
  });

  describe('LensProvider dev logging', () => {
    it('logs dirty slices on state-changing dispatches only when dev.log is enabled', () => {
      const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
      const store = makeStore();
      const { rerender } = render(
        <Provider store={store}>
          <LensProvider dev={{ log: true, label: 'app' }}>
            <span />
          </LensProvider>
        </Provider>
      );
      act(() => {
        store.dispatch(b.actions.inc());
      });
      expect(logSpy).toHaveBeenCalledWith('[app] dirty slices:', ['b']);
      logSpy.mockClear();

      act(() => {
        store.dispatch({ type: 'noop' });
      });
      expect(logSpy).not.toHaveBeenCalled();

      rerender(
        <Provider store={store}>
          <LensProvider dev={{ log: false }}>
            <span />
          </LensProvider>
        </Provider>
      );
      act(() => {
        store.dispatch(a.actions.inc());
      });
      expect(logSpy).not.toHaveBeenCalled();
    });
  });
});
