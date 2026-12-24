import React, { StrictMode } from 'react';
import vm from 'node:vm';
import { describe, it, expect, vi } from 'vitest';
import { act, render, renderHook } from '@testing-library/react';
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

describe('1.6.2: objects without own keys are equal only when both are plain', () => {
  class Priv {
    #v: number;
    constructor(v: number) {
      this.#v = v;
    }
    get v() {
      return this.#v;
    }
  }

  it('distinct key-less non-plain objects are not equal', () => {
    const cases: Array<[unknown, unknown]> = [
      [new SharedArrayBuffer(1), new SharedArrayBuffer(2)],
      [new Blob(['a']), new Blob(['bbb'])],
      [new URL('https://a.example/'), new URL('https://b.example/')],
      [new Error('a'), new Error('b')],
      [new Headers({ a: '1' }), new Headers({ b: '2' })],
      [new Priv(1), new Priv(2)],
      [vm.runInNewContext('new Date(1)'), vm.runInNewContext('new Date(2)')],
      [{}, new Priv(1)]
    ];
    for (const [x, y] of cases) expect(shallowEqual(x, y)).toBe(false);
  });

  it('plain objects (null-prototype and cross-realm included) and arrays stay equal', () => {
    expect(shallowEqual({}, {})).toBe(true);
    expect(shallowEqual([], [])).toBe(true);
    expect(shallowEqual(Object.create(null), Object.create(null))).toBe(true);
    expect(shallowEqual(vm.runInNewContext('({})'), {})).toBe(true);
    expect(shallowEqual(vm.runInNewContext('({ a: 1 })'), { a: 1 })).toBe(true);
    // Class instances with own keys keep the react-redux key comparison.
    class P {
      constructor(public x: number) {}
    }
    expect(shallowEqual(new P(1), new P(1))).toBe(true);
    expect(shallowEqual(new P(1), new P(2))).toBe(false);
  });

  it('a selector that returns a new key-less instance on every call does not loop', () => {
    class Empty {}
    type S = { a: { v: number }; b: { v: number } };
    const reducer: Reducer<S, { type: 'a' | 'b' }> = (s = { a: { v: 0 }, b: { v: 0 } }, act) =>
      act.type === 'a' ? { ...s, a: { v: s.a.v + 1 } } : act.type === 'b' ? { ...s, b: { v: s.b.v + 1 } } : s;
    for (const enhanced of [true, false]) {
      const store = enhanced ? createStore(reducer, applyLensEnhancer()) : createStore(reducer);
      let renders = 0;
      const C = () => {
        renders++;
        useSmartSelector((s: S) => (s.a.v, new Empty()), { shallow: true });
        return null;
      };
      const errors: unknown[] = [];
      const spy = vi.spyOn(console, 'error').mockImplementation((...args) => errors.push(args[0]));
      render(
        <StrictMode>
          <Provider store={store}>
            <C />
          </Provider>
        </StrictMode>
      );
      const afterMount = renders;
      for (let i = 0; i < 5; i++) act(() => void store.dispatch({ type: 'a' }));
      spy.mockRestore();
      expect(errors).toEqual([]);
      expect(afterMount).toBeLessThanOrEqual(2);
      // StrictMode renders twice per update: bounded, not a loop.
      expect(renders - afterMount).toBeLessThanOrEqual(10);
    }
  });
});

describe('1.6.2: typed arrays compare by constructor, length and items', () => {
  it('keeps Object.is item semantics and requires the same constructor', () => {
    expect(shallowEqual(new Float64Array([NaN]), new Float64Array([NaN]))).toBe(true);
    expect(shallowEqual(new Float64Array([0]), new Float64Array([-0]))).toBe(false);
    expect(shallowEqual(new Uint8Array([1]), new Int8Array([1]))).toBe(false);
    expect(shallowEqual(new Uint8Array([1, 2]), new Uint8Array([1]))).toBe(false);
    expect(shallowEqual(new BigInt64Array([1n]), new BigInt64Array([1n]))).toBe(true);
    expect(shallowEqual(new Uint8Array([1]), [1])).toBe(false);
  });

  it('DataViews from another realm compare by reference', () => {
    const [x, y] = vm.runInNewContext('[new DataView(new ArrayBuffer(1)), new DataView(new ArrayBuffer(2))]');
    expect(shallowEqual(x, y)).toBe(false);
    expect(shallowEqual(x, x)).toBe(true);
  });

  it('compares 5,000,000 items without building index keys (coarse perf bound)', () => {
    const a = new Uint8Array(5_000_000).fill(7);
    const b = new Uint8Array(5_000_000).fill(7);
    const t0 = performance.now();
    expect(shallowEqual(a, b)).toBe(true);
    // Object.keys-based comparison took ~700 ms here; an index loop takes a few ms.
    expect(performance.now() - t0).toBeLessThan(250);
  });
});
