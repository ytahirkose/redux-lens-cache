import React from 'react';
import { describe, it, expect } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { legacy_createStore as createStore, type Reducer } from 'redux';
import { Provider } from 'react-redux';
import { applyLensEnhancer, shallowEqual, useSmartSelector } from '../index';

describe('1.6.2: shallowEqual compares opaque built-ins by reference', () => {
  it('different ArrayBuffers / DataViews / WeakMaps / WeakSets are not equal', () => {
    const b1 = new Uint8Array([1]).buffer;
    const b2 = new Uint8Array([2]).buffer;
    expect(shallowEqual(b1, b2)).toBe(false);
    expect(shallowEqual(new DataView(b1), new DataView(b2))).toBe(false);
    expect(shallowEqual(new WeakMap(), new WeakMap())).toBe(false);
    expect(shallowEqual(new WeakSet(), new WeakSet())).toBe(false);
    expect(shallowEqual(b1, {})).toBe(false);
    expect(shallowEqual({}, new WeakMap())).toBe(false);
  });

  it('the same reference is still equal, and typed arrays still compare by items', () => {
    const b = new ArrayBuffer(4);
    expect(shallowEqual(b, b)).toBe(true);
    expect(shallowEqual(new Uint8Array([1, 2]), new Uint8Array([1, 2]))).toBe(true);
    expect(shallowEqual(new Uint8Array([1, 2]), new Uint8Array([1, 3]))).toBe(false);
    expect(shallowEqual({ a: 1 }, { a: 1 })).toBe(true);
  });

  it('useSmartSelector({ shallow: true }) updates when an ArrayBuffer is replaced', () => {
    type S = { file: { data: ArrayBuffer } };
    const reducer: Reducer<S, { type: 'set'; data: ArrayBuffer } | { type: 'x' }> = (
      s = { file: { data: new Uint8Array([1]).buffer } },
      a
    ) => (a.type === 'set' ? { file: { data: a.data } } : s);
    const store = createStore(reducer, applyLensEnhancer());
    const wrapper = ({ children }: { children: React.ReactNode }) => <Provider store={store}>{children}</Provider>;
    const { result } = renderHook(
      () => useSmartSelector((s: S) => s.file.data, { shallow: true }),
      { wrapper }
    );
    expect(new Uint8Array(result.current)[0]).toBe(1);
    act(() => {
      store.dispatch({ type: 'set', data: new Uint8Array([2]).buffer });
    });
    expect(new Uint8Array(result.current)[0]).toBe(2);
  });
});
