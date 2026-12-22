import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, act, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { legacy_createStore as createStore, type Reducer } from 'redux';
import { Provider } from 'react-redux';
import {
  applyLensEnhancer,
  createProxySelector,
  getLensMetrics,
  useSmartSelector,
  type StoreWithLens
} from '../index';
import { sliceVersion } from '../core/types';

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

describe('1.6.1: applyLensEnhancer does not grow with removed top-level keys', () => {
  it('drops versions and dirty counts of keys removed from the state', () => {
    const store = createStore(dynReducer, applyLensEnhancer()) as unknown as StoreWithLens<Dyn>;
    for (let i = 0; i < 500; i++) {
      store.dispatch({ type: 'set', key: `k${i}`, value: i });
      store.dispatch({ type: 'remove', key: `k${i}` });
    }
    const lens = store.__lens!;
    // Only the internal `__root__` version remains.
    expect(Array.from(lens.sliceVersions.keys())).toEqual(['__root__']);
    expect(getLensMetrics(store).sliceDirtyCounts).toEqual({});
    expect(getLensMetrics(store).totalDispatches).toBe(1000);
  });

  it('a removed and re-added key never reuses a version a cached selector has seen', () => {
    const store = createStore(dynReducer, applyLensEnhancer()) as unknown as StoreWithLens<Dyn>;
    const lens = store.__lens!;
    store.dispatch({ type: 'set', key: 'a', value: 1 });
    const seen = sliceVersion(lens, 'a');
    store.dispatch({ type: 'remove', key: 'a' });
    expect(sliceVersion(lens, 'a')).not.toBe(seen);
    store.dispatch({ type: 'set', key: 'a', value: 2 });
    expect(sliceVersion(lens, 'a')).not.toBe(seen);
    expect(sliceVersion(lens, 'a')).not.toBe(0);
    // Further changes keep counting up.
    const v = sliceVersion(lens, 'a');
    store.dispatch({ type: 'set', key: 'a', value: 3 });
    expect(sliceVersion(lens, 'a')).toBe(v + 1);
  });

  it('keeps counting from 1 for stores that never remove top-level keys', () => {
    const store = createStore(dynReducer, { a: 0, b: 0 }, applyLensEnhancer()) as unknown as StoreWithLens<Dyn>;
    store.dispatch({ type: 'set', key: 'a', value: 1 });
    store.dispatch({ type: 'set', key: 'a', value: 2 });
    store.dispatch({ type: 'set', key: 'b', value: 1 });
    expect(store.__lens!.sliceVersions.get('a')).toBe(2);
    expect(store.__lens!.sliceVersions.get('b')).toBe(1);
  });

  it('useSmartSelector with a slice hint follows a key through removal and re-adding', () => {
    const store = createStore(dynReducer, applyLensEnhancer());
    function View() {
      const v = useSmartSelector((s: Dyn) => s.a ?? 'none', { slice: 'a' });
      return <span data-testid="v">{String(v)}</span>;
    }
    render(
      <Provider store={store}>
        <View />
      </Provider>
    );
    expect(screen.getByTestId('v')).toHaveTextContent('none');
    act(() => {
      store.dispatch({ type: 'set', key: 'a', value: 1 });
    });
    expect(screen.getByTestId('v')).toHaveTextContent('1');
    act(() => {
      store.dispatch({ type: 'remove', key: 'a' });
    });
    expect(screen.getByTestId('v')).toHaveTextContent('none');
    act(() => {
      store.dispatch({ type: 'set', key: 'a', value: 2 });
    });
    expect(screen.getByTestId('v')).toHaveTextContent('2');
  });

  it('prunes whitelisted keys too, and the __other__ catch-all is kept', () => {
    const store = createStore(dynReducer, applyLensEnhancer({ paths: ['a'] })) as unknown as StoreWithLens<Dyn>;
    store.dispatch({ type: 'set', key: 'a', value: 1 });
    store.dispatch({ type: 'set', key: 'x', value: 1 });
    store.dispatch({ type: 'remove', key: 'a' });
    store.dispatch({ type: 'remove', key: 'x' });
    const keys = Array.from(store.__lens!.sliceVersions.keys()).sort();
    expect(keys).toEqual(['__other__', '__root__']);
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
});
