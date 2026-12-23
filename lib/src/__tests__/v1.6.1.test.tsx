import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, act, renderHook } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { legacy_createStore as createStore, type Reducer } from 'redux';
import { Provider } from 'react-redux';
import { combineSlices, configureStore, createSlice } from '@reduxjs/toolkit';
import {
  applyLensEnhancer,
  createProxySelector,
  diffTopLevel,
  shallowEqual,
  useSmartSelector,
  type StoreWithLens
} from '../index';

const wrap =
  (store: Parameters<typeof Provider>[0]['store']) =>
  ({ children }: { children: React.ReactNode }) =>
    <Provider store={store}>{children}</Provider>;

type Dyn = Record<string, number>;
type DynAction = { type: 'set'; key: string; value: number } | { type: 'remove'; key: string } | { type: 'noop' };

const dynReducer: Reducer<Dyn, DynAction> = (s = {}, a) => {
  if (a.type === 'set') return { ...s, [a.key]: a.value };
  if (a.type === 'remove') {
    const next = { ...s };
    delete next[a.key];
    return next;
  }
  return s;
};

describe('1.6.1: removing a top-level key always reaches selectors', () => {
  const rmA: Reducer<Dyn, DynAction> = (s = { a: 1, b: 1 }, a) => dynReducer(s, a);

  it('auto-tracking: a key from the initial state is removed', () => {
    const store = createStore(rmA, applyLensEnhancer());
    const { result } = renderHook(() => useSmartSelector((s: Dyn) => s.a), { wrapper: wrap(store) });
    expect(result.current).toBe(1);
    act(() => {
      store.dispatch({ type: 'remove', key: 'a' });
    });
    expect(result.current).toBeUndefined();
  });

  it('explicit slice hint: a preloaded key is removed', () => {
    const store = createStore(dynReducer, { a: 1, b: 1 }, applyLensEnhancer());
    const { result } = renderHook(() => useSmartSelector((s: Dyn) => s.a ?? 'gone', { slice: 'a' }), {
      wrapper: wrap(store)
    });
    expect(result.current).toBe(1);
    act(() => {
      store.dispatch({ type: 'remove', key: 'a' });
    });
    expect(result.current).toBe('gone');
  });

  it('paths whitelist: a whitelisted key is removed', () => {
    const store = createStore(rmA, applyLensEnhancer({ paths: ['a'] }));
    const { result } = renderHook(() => useSmartSelector((s: Dyn) => s.a ?? 'gone'), { wrapper: wrap(store) });
    expect(result.current).toBe(1);
    act(() => {
      store.dispatch({ type: 'remove', key: 'a' });
    });
    expect(result.current).toBe('gone');
  });

  it('RTK combineSlices + replaceReducer drops a slice', () => {
    const a = createSlice({ name: 'a', initialState: 1, reducers: { inc: (s) => s + 1 } });
    const b = createSlice({ name: 'b', initialState: 1, reducers: { inc: (s) => s + 1 } });
    const store = configureStore({
      reducer: combineSlices(a, b),
      enhancers: (g) => g().concat(applyLensEnhancer())
    });
    const { result } = renderHook(() => useSmartSelector((s: { b?: number }) => s.b ?? 'gone'), {
      wrapper: wrap(store)
    });
    expect(result.current).toBe(1);
    act(() => {
      store.replaceReducer(combineSlices(a) as unknown as Parameters<typeof store.replaceReducer>[0]);
      store.dispatch({ type: 'x' });
    });
    expect(store.getState()).toEqual({ a: 1 });
    expect(result.current).toBe('gone');
  });

  it('randomized add/remove/set over preloaded keys never renders stale values', () => {
    let seed = 12345;
    const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    const keys = ['a', 'b', 'c'];
    const store = createStore(dynReducer, { a: 0, b: 0, c: 0 }, applyLensEnhancer());
    const hooks = keys.map((k) =>
      renderHook(() => useSmartSelector((s: Dyn) => (k in s ? s[k] : 'missing')), { wrapper: wrap(store) })
    );
    let stale = 0;
    for (let i = 0; i < 600; i++) {
      const k = keys[Math.floor(rnd() * 3)];
      act(() => {
        if (rnd() < 0.4) store.dispatch({ type: 'remove', key: k });
        else store.dispatch({ type: 'set', key: k, value: Math.floor(rnd() * 3) });
      });
      const st = store.getState() as Dyn;
      keys.forEach((kk, j) => {
        if (hooks[j].result.current !== (kk in st ? st[kk] : 'missing')) stale++;
      });
    }
    expect(stale).toBe(0);
  });

  it('keeps counting slice versions from 1', () => {
    const store = createStore(dynReducer, { a: 0, b: 0 }, applyLensEnhancer()) as unknown as StoreWithLens<Dyn>;
    store.dispatch({ type: 'set', key: 'a', value: 1 });
    store.dispatch({ type: 'set', key: 'a', value: 2 });
    store.dispatch({ type: 'set', key: 'b', value: 1 });
    expect(store.__lens!.sliceVersions.get('a')).toBe(2);
    expect(store.__lens!.sliceVersions.get('b')).toBe(1);
  });
});

describe('1.6.1: revoked proxies in state are treated as opaque values', () => {
  const makeRevoked = () => {
    const { proxy, revoke } = Proxy.revocable({}, {});
    revoke();
    return proxy;
  };

  it('createProxySelector returns a revoked proxy instead of throwing', () => {
    const revoked = makeRevoked();
    const sel = createProxySelector((s: { x: object; n: number }) => s.x);
    expect(sel({ x: revoked, n: 1 })).toBe(revoked);
    const selRoot = createProxySelector((s: object) => s);
    expect(selRoot(revoked)).toBe(revoked);
  });

  it('useSmartSelector (auto-tracking) returns a revoked proxy instead of throwing', () => {
    const revoked = makeRevoked();
    const store = createStore(((s = { x: revoked }) => s) as Reducer<{ x: object }>, applyLensEnhancer());
    let seen: unknown;
    function View() {
      seen = useSmartSelector((s: { x: object }) => s.x);
      return null;
    }
    render(
      <Provider store={store}>
        <View />
      </Provider>
    );
    expect(seen).toBe(revoked);
  });

  it('shallowEqual and diffTopLevel compare revoked proxies by reference instead of throwing', () => {
    const a = makeRevoked();
    const b = makeRevoked();
    expect(shallowEqual(a, a)).toBe(true);
    expect(shallowEqual(a, b)).toBe(false);
    expect(shallowEqual(a, {})).toBe(false);
    expect(shallowEqual([], b)).toBe(false);
    expect(diffTopLevel(a, a)).toEqual([]);
    expect(diffTopLevel(a, b)).toEqual(['__root__']);
    expect(diffTopLevel({ x: 1 }, b)).toEqual(['__root__']);
    expect(diffTopLevel(a, { x: 1 }, ['x'])).toEqual(['__root__']);
  });

  it('useSmartSelector({ shallow: true }) follows a value that changes between revoked proxies', () => {
    const first = makeRevoked();
    const second = makeRevoked();
    const store = createStore(
      ((s = { x: first, n: 0 }, ac: { type: string }) =>
        ac.type === 'swap' ? { ...s, x: second } : s) as Reducer<{ x: object; n: number }>,
      applyLensEnhancer()
    );
    const { result } = renderHook(() => useSmartSelector((s: { x: object }) => s.x, { shallow: true }), {
      wrapper: wrap(store)
    });
    expect(result.current).toBe(first);
    act(() => {
      store.dispatch({ type: 'swap' });
    });
    expect(result.current).toBe(second);
  });

  it('applyLensEnhancer handles a revoked proxy as the root state (with and without paths)', () => {
    for (const enhancer of [applyLensEnhancer(), applyLensEnhancer({ paths: ['x'] })]) {
      const roots = [makeRevoked(), makeRevoked()];
      let i = 0;
      const store = createStore(
        ((s: object | undefined, ac: { type: string }) =>
          ac.type === 'next' ? roots[++i % 2] : (s ?? roots[0])) as unknown as Reducer<object>,
        enhancer
      );
      expect(() => store.dispatch({ type: 'next' })).not.toThrow();
      expect((store as unknown as StoreWithLens).__lens!.lastDirty.has('__root__')).toBe(true);
    }
  });
});
