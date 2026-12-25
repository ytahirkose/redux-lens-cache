import * as React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToString } from 'react-dom/server';
import { act, cleanup, render } from '@testing-library/react';
import { compose, legacy_createStore as createStore, type StoreEnhancer } from 'redux';
import { Provider } from 'react-redux';
import { applyLensEnhancer, createProxySelector, useSmartSelector } from '..';

afterEach(cleanup);

interface S {
  a: { n: number; ready: boolean };
  b: { n: number };
}
const initial: S = { a: { n: 1, ready: true }, b: { n: 1 } };
const reducer = (s: S = initial, action: { type: string }): S =>
  action.type === 'b' ? { ...s, b: { n: s.b.n + 1 } } : s;

function mount<T>(enhancer: StoreEnhancer, selector: (s: S) => T) {
  const store = createStore(reducer, enhancer);
  const out: { current?: T } = {};
  function Probe() {
    out.current = useSmartSelector(selector);
    return null;
  }
  render(
    <Provider store={store}>
      <Probe />
    </Provider>
  );
  return { store, out };
}

describe('useSmartSelector without `slice`: the root state in the result', () => {
  it('updates when a slice is read and the root state is returned', () => {
    const { store, out } = mount(applyLensEnhancer(), (s) => (s.a.ready ? s : null));
    act(() => void store.dispatch({ type: 'b' }));
    expect(out.current).toBe(store.getState());
  });

  it('updates when the root state is a property next to a slice value', () => {
    const { store, out } = mount(applyLensEnhancer(), (s) => ({ n: s.a.n, root: s }));
    act(() => void store.dispatch({ type: 'b' }));
    expect(out.current!.root).toBe(store.getState());
  });

  it('updates when the root state is nested deeper and read during render', () => {
    const store = createStore(reducer, applyLensEnhancer());
    const selector = (s: S) => ({ n: s.a.n, deep: { root: s } });
    function Probe() {
      return <i data-testid="v">{useSmartSelector(selector).deep.root.b.n}</i>;
    }
    const view = render(
      <Provider store={store}>
        <Probe />
      </Provider>
    );
    act(() => void store.dispatch({ type: 'b' }));
    expect(view.getByTestId('v').textContent).toBe('2');
  });

  it('updates when the selector returns a function that reads the state later', () => {
    const store = createStore(reducer, applyLensEnhancer());
    const selector = (s: S) => {
      const { n } = s.a;
      return () => n + s.b.n;
    };
    function Probe() {
      return <i data-testid="v">{useSmartSelector(selector)()}</i>;
    }
    const view = render(
      <Provider store={store}>
        <Probe />
      </Provider>
    );
    act(() => void store.dispatch({ type: 'b' }));
    expect(view.getByTestId('v').textContent).toBe('3');
  });
});

describe('server rendering with module-level selectors', () => {
  it('never renders data of another request', () => {
    const selectById = createProxySelector(
      (s: { items: { id: number; secret: string }[] }) => new Map(s.items.map((i) => [i.id, i]))
    );
    const Page = () => <p>{useSmartSelector(selectById).get(1)!.secret}</p>;
    for (const user of ['ann', 'bob', 'ann']) {
      const state = { items: [{ id: 1, secret: user }] };
      const store = createStore((s: typeof state = state) => s, applyLensEnhancer());
      const html = renderToString(
        <Provider store={store}>
          <Page />
        </Provider>
      );
      expect(html).toBe(`<p>${user}</p>`);
    }
  });
});

describe('enhancers that change what getState() returns', () => {
  /** Keeps a wrapper object as the store state and serves the user state from `getState()`. */
  const lifting: StoreEnhancer = (next) => (r: any, preloaded: any) => {
    const store: any = next(
      ((lifted: any, action: any) => ({ user: r(lifted?.user ?? preloaded, action), log: 1 })) as any
    );
    return { ...store, getState: () => store.getState().user };
  };

  it('still updates when such an enhancer wraps applyLensEnhancer', () => {
    const { store, out } = mount(compose(lifting, applyLensEnhancer()) as StoreEnhancer, (s) => s.b.n);
    act(() => void store.dispatch({ type: 'b' }));
    expect(store.getState().b.n).toBe(2);
    expect(out.current).toBe(2);
  });

  it('and when it is wrapped by applyLensEnhancer', () => {
    const { store, out } = mount(compose(applyLensEnhancer(), lifting) as StoreEnhancer, (s) => s.b.n);
    act(() => void store.dispatch({ type: 'b' }));
    expect(out.current).toBe(2);
  });
});

describe('createProxySelector: tracked objects that leave the selector', () => {
  interface Item {
    id: string;
    name: string;
  }
  const state = (name: string) => ({ items: [{ id: '1', name }] as Item[] });

  for (const memoize of ['lru', 'weakmap'] as const) {
    describe(memoize, () => {
      it('Map values', () => {
        const select = createProxySelector(
          (s: { items: Item[] }) => new Map(s.items.map((i) => [i.id, i])),
          { memoize }
        );
        select(state('old'));
        const next = state('new');
        expect(select(next).get('1')).toBe(next.items[0]);
      });

      it('Set members', () => {
        const select = createProxySelector(
          (s: { items: Item[] }) => new Set(s.items.filter((i) => i.id === '1')),
          { memoize }
        );
        select(state('old'));
        const next = state('new');
        expect([...select(next)][0]).toBe(next.items[0]);
      });

      it('class instance fields', () => {
        class View {
          item: Item;
          constructor(item: Item) {
            this.item = item;
          }
        }
        const select = createProxySelector(
          (s: { items: Item[] }) => (s.items[0].id ? new View(s.items[0]) : null),
          { memoize }
        );
        select(state('old'));
        const next = state('new');
        // Instances cannot be copied, so the field holds a read-only view of the new item.
        expect(select(next)!.item.name).toBe('new');
      });

      it('closures and private fields, once they are read', () => {
        class View {
          #item: Item;
          constructor(item: Item) {
            this.#item = item;
          }
          get name() {
            return this.#item.name;
          }
        }
        const closure = createProxySelector(
          (s: { items: Item[] }) => (s.items[0].id ? () => s.items[0].name : null),
          { memoize }
        );
        const instance = createProxySelector(
          (s: { items: Item[] }) => (s.items[0].id ? new View(s.items[0]) : null),
          { memoize }
        );
        expect(closure(state('old'))!()).toBe('old');
        expect(instance(state('old'))!.name).toBe('old');
        expect(closure(state('new'))!()).toBe('new');
        expect(instance(state('new'))!.name).toBe('new');
      });

      it('keeps symbol keys when it unwraps a result', () => {
        const KEY = Symbol('key');
        const select = createProxySelector((s: { items: Item[] }) => ({ item: s.items[0], [KEY]: s.items[0] }), {
          memoize
        });
        const s = state('x');
        expect(select(s)[KEY]).toBe(s.items[0]);
      });

      it('keeps the identity of state objects read out of a Map', () => {
        const inner = { id: 'x' };
        const s = { byId: new Map([['x', inner]]), user: { name: 'u' } };
        const select = createProxySelector((x: typeof s) => ({ user: x.user, item: x.byId.get('x') }), { memoize });
        expect(select(s).item).toBe(inner);
      });

      it('a proxy stored only under a symbol key', () => {
        const KEY = Symbol('key');
        const select = createProxySelector(
          (s: { items: Item[] }) => ({ id: s.items[0].id, [KEY]: s.items[0] }),
          { memoize }
        );
        select(state('old'));
        const next = state('new');
        expect(select(next)[KEY]).toBe(next.items[0]);
      });
    });
  }
});

describe('createProxySelector: identity comparisons between state objects', () => {
  const a = { id: 1, on: true };
  const b = { id: 1, on: true };
  interface Sel {
    x: { id: number; on: boolean };
    y: { id: number; on: boolean };
  }
  const run = vi.fn((s: Sel) => s.x.on && s.y.on && s.x === s.y);

  it('sees two references become different objects', () => {
    const select = createProxySelector(run);
    expect(select({ x: a, y: a })).toBe(true);
    expect(select({ x: a, y: b })).toBe(false);
  });

  it('sees two references become the same object', () => {
    const select = createProxySelector(run);
    expect(select({ x: a, y: b })).toBe(false);
    expect(select({ x: a, y: a })).toBe(true);
    const fresh = { id: 1, on: true };
    const other = createProxySelector(run);
    expect(other({ x: a, y: b })).toBe(false);
    expect(other({ x: fresh, y: fresh })).toBe(true);
  });

  it('sees an array replaced by an object with the same tracked values', () => {
    const select = createProxySelector((s: { v: any }) => (Array.isArray(s.v) ? 'array' : 'object') + s.v[0]);
    expect(select({ v: ['x'] })).toBe('arrayx');
    expect(select({ v: { 0: 'x' } })).toBe('objectx');
  });
});

describe('createProxySelector: state is read-only', () => {
  it('rejects Object.preventExtensions, Object.freeze and Object.setPrototypeOf', () => {
    const s = { user: {} };
    expect(() => createProxySelector((x: typeof s) => Object.preventExtensions(x.user))(s)).toThrow(/read-only/);
    expect(() => createProxySelector((x: typeof s) => Object.freeze(x.user))(s)).toThrow(/read-only/);
    expect(() => createProxySelector((x: typeof s) => Object.setPrototypeOf(x.user, null))(s)).toThrow(/read-only/);
    expect(Object.isExtensible(s.user)).toBe(true);
    expect(Object.getPrototypeOf(s.user)).toBe(Object.prototype);
  });
});
