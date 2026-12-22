import React from 'react';
import { describe, it, expect, expectTypeOf, vi, afterEach } from 'vitest';
import { render, act, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { renderToString } from 'react-dom/server';
import { hydrateRoot } from 'react-dom/client';
import {
  configureStore,
  createEntityAdapter,
  createSlice,
  type EntityState
} from '@reduxjs/toolkit';
import { legacy_createStore as createStore, type Reducer } from 'redux';
import { Provider, shallowEqual as rrShallowEqual, useSelector } from 'react-redux';
import {
  applyLensEnhancer,
  applyRTKLensEnhancer,
  createEntityLens,
  createProxySelector,
  useSmartSelector,
  type StoreWithLens
} from '../index';

afterEach(() => {
  vi.restoreAllMocks();
});

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const key of Reflect.ownKeys(value as object)) {
      deepFreeze((value as Record<PropertyKey, unknown>)[key]);
    }
    Object.freeze(value);
  }
  return value;
}

// ---------------------------------------------------------------------------
// BUG: useSmartSelector ignored <Provider serverState>
// ---------------------------------------------------------------------------
describe('useSmartSelector honours <Provider serverState> (SSR + hydration)', () => {
  type S = { a: { v: string } };
  const makeStore = (v: string) =>
    createStore(((s: S = { a: { v } }) => s) as Reducer<S>, applyLensEnhancer());

  it('renderToString uses serverState, like useSelector', () => {
    const store = makeStore('client');
    function C() {
      return <b>{useSmartSelector((s: S) => s.a.v)}</b>;
    }
    const html = renderToString(
      <Provider store={store} serverState={{ a: { v: 'server' } }}>
        <C />
      </Provider>
    );
    expect(html).toBe('<b>server</b>');
  });

  it('hydrates server HTML without a mismatch, then shows the client value', async () => {
    const serverState: S = { a: { v: 'server' } };
    function C() {
      return <b data-testid="v">{useSmartSelector((s: S) => s.a.v)}</b>;
    }
    const container = document.createElement('div');
    container.innerHTML = renderToString(
      <Provider store={makeStore('server')}>
        <C />
      </Provider>
    );
    document.body.appendChild(container);
    const recoverable = vi.fn();
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const clientStore = makeStore('client');
    let root: ReturnType<typeof hydrateRoot> | undefined;
    await act(async () => {
      root = hydrateRoot(
        container,
        <Provider store={clientStore} serverState={serverState}>
          <C />
        </Provider>,
        { onRecoverableError: recoverable }
      );
    });
    expect(recoverable).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();
    expect(container.textContent).toBe('client');
    act(() => root!.unmount());
    container.remove();
  });

  it('equalityFn/shallow applies across the server -> client snapshot boundary (no extra render, useSelector parity)', async () => {
    type U = { u: { a: number } };
    const makeU = () =>
      createStore(((s: U = { u: { a: 1 } }) => s) as Reducer<U>, applyLensEnhancer());
    const count = async (useHook: (renders: () => void) => void) => {
      let renders = 0;
      function C() {
        useHook(() => {
          renders++;
        });
        return <b>x</b>;
      }
      const container = document.createElement('div');
      container.innerHTML = renderToString(<Provider store={makeU()}><C /></Provider>);
      document.body.appendChild(container);
      renders = 0;
      let root: ReturnType<typeof hydrateRoot> | undefined;
      // Content-equal but a different reference (as with JSON-preloaded state).
      const serverState: U = JSON.parse(JSON.stringify({ u: { a: 1 } }));
      await act(async () => {
        root = hydrateRoot(container, <Provider store={makeU()} serverState={serverState}><C /></Provider>);
      });
      act(() => root!.unmount());
      container.remove();
      return renders;
    };
    const lens = await count((onRender) => {
      onRender();
      useSmartSelector((s: U) => ({ a: s.u.a }), { shallow: true });
    });
    const rr = await count((onRender) => {
      onRender();
      useSelector((s: U) => ({ a: s.u.a }), {
        equalityFn: rrShallowEqual,
        devModeChecks: { stabilityCheck: 'never', identityFunctionCheck: 'never' }
      });
    });
    expect(rr).toBe(1);
    expect(lens).toBe(rr);
  });

  it('without serverState the server snapshot is the store state (unchanged)', () => {
    const store = makeStore('client');
    function C() {
      return <b>{useSmartSelector((s: S) => s.a.v)}</b>;
    }
    expect(renderToString(<Provider store={store}><C /></Provider>)).toBe('<b>client</b>');
  });
});

// ---------------------------------------------------------------------------
// BUG: createProxySelector inside useSmartSelector enumerated a frozen root state
// ---------------------------------------------------------------------------
describe('createProxySelector composed with useSmartSelector on a frozen root state', () => {
  type Root = { chat: { messages: number[]; buf: string }; other: { n: number } };
  const init: Root = deepFreeze({ chat: { messages: [1], buf: '' }, other: { n: 0 } });
  const reducer: Reducer<Root> = (s = init, a) =>
    a.type === 'inc' ? deepFreeze({ ...s, other: { n: s.other.n + 1 } }) : s;

  for (const memoize of ['weakmap', 'lru'] as const) {
    it(`[${memoize}] slice hint: no false sliceCheck warning`, () => {
      const store = createStore(reducer, applyLensEnhancer());
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const sel = createProxySelector((s: Root) => s.chat.messages.length, { memoize });
      function C() {
        return <b>{useSmartSelector(sel, { slice: 'chat' })}</b>;
      }
      render(<Provider store={store}><C /></Provider>);
      expect(warn).not.toHaveBeenCalled();
    });

    it(`[${memoize}] auto-tracking: unrelated dispatches never call the selector`, () => {
      const store = createStore(reducer, applyLensEnhancer());
      const sel = createProxySelector((s: Root) => s.chat.messages.length, { memoize });
      let outer = 0;
      const tracked = (s: Root) => {
        outer++;
        return sel(s);
      };
      function C() {
        return <b>{useSmartSelector(tracked)}</b>;
      }
      render(<Provider store={store}><C /></Provider>);
      const before = outer;
      act(() => {
        for (let i = 0; i < 10; i++) store.dispatch({ type: 'inc' });
      });
      expect(outer - before).toBe(0);
    });
  }
});

// ---------------------------------------------------------------------------
// PERF: lazy shadow target — no eager copy of frozen objects
// ---------------------------------------------------------------------------
describe('createProxySelector lazy shadow targets', () => {
  it('reading one entity from a large frozen dictionary does not copy the dictionary', () => {
    const entities: Record<string, { v: number }> = {};
    for (let i = 0; i < 5000; i++) entities[`e${i}`] = { v: i };
    const state = deepFreeze({ todos: { entities } });
    const sel = createProxySelector((s: typeof state) => s.todos.entities.e5.v);
    const gopd = vi.spyOn(Object, 'getOwnPropertyDescriptor');
    const ownKeys = vi.spyOn(Reflect, 'ownKeys');
    expect(sel(state)).toBe(5);
    // A copying implementation calls these once per key (5,000+ times).
    expect(gopd.mock.calls.length + ownKeys.mock.calls.length).toBeLessThan(50);
  });

  it('keeps every observable operation identical to the raw value (frozen, sealed, non-extensible)', () => {
    const sym = Symbol('s');
    const makeValue = () => {
      const arr: unknown[] = [1, { x: 2 }, [3]];
      // eslint-disable-next-line no-sparse-arrays
      const holey = [1, , 3];
      const obj: Record<PropertyKey, unknown> = {
        a: 1,
        nested: { b: { c: 'deep' } },
        arr,
        holey,
        date: new Date(5),
        map: new Map([['k', 1]]),
        set: new Set([1, 2]),
        [sym]: 'symbol-value'
      };
      Object.defineProperty(obj, 'hidden', { value: 'h', enumerable: false });
      Object.defineProperty(obj, 'getter', {
        get(this: { a: number }) {
          return this.a + 1;
        },
        enumerable: true
      });
      return obj;
    };

    const variants: Array<[string, Record<PropertyKey, any>]> = [
      ['plain', makeValue()],
      ['frozen', deepFreeze(makeValue())],
      ['sealed', Object.seal(makeValue())],
      ['preventExtensions', Object.preventExtensions(makeValue())]
    ];

    const probe = (s: Record<PropertyKey, any>) => ({
      keys: Object.keys(s),
      ownKeys: Reflect.ownKeys(s).map(String),
      entries: JSON.stringify(Object.entries(s).filter(([k]) => k !== 'map' && k !== 'set')),
      json: JSON.stringify(s),
      spreadKeys: Object.keys({ ...s }),
      inA: 'a' in s,
      inMissing: 'zzz' in s,
      inSym: sym in s,
      symVal: s[sym],
      hidden: s.hidden,
      hiddenDesc: Object.getOwnPropertyDescriptor(s, 'hidden')?.enumerable,
      getter: s.getter,
      deep: s.nested.b.c,
      deepKeys: Object.keys(s.nested.b),
      isArray: Array.isArray(s.arr),
      arrLen: s.arr.length,
      arrSpread: JSON.stringify([...s.arr]),
      arrIter: (() => {
        const out: unknown[] = [];
        for (const v of s.arr) out.push(typeof v);
        return out;
      })(),
      arrMap: s.arr.map((v: unknown) => typeof v),
      holeyKeys: Object.keys(s.holey),
      holeyHas1: 1 in s.holey,
      holeyLen: s.holey.length,
      date: s.date.getTime(),
      mapGet: s.map.get('k'),
      setHas: s.set.has(2),
      proto: Object.getPrototypeOf(s) === Object.prototype,
      arrProto: s.arr instanceof Array,
      forIn: (() => {
        const ks: string[] = [];
        for (const k in s) ks.push(k);
        return ks;
      })()
    });

    for (const [name, value] of variants) {
      const expected = probe(value);
      const sel = createProxySelector(probe);
      expect(sel(value), name).toEqual(expected);
      // Second, structurally equal (but new) snapshot: still correct on a hit/miss.
      const sel2 = createProxySelector(probe, { memoize: 'weakmap' });
      expect(sel2(value), name).toEqual(expected);
    }
  });

  it('still reports updates after a nested frozen change and reuses results otherwise', () => {
    let runs = 0;
    const sel = createProxySelector((s: { list: Array<{ id: number; t: string }>; other: number }) => {
      runs++;
      return s.list.map((i) => i.t).join(',');
    });
    const s1 = deepFreeze({ list: [{ id: 1, t: 'a' }, { id: 2, t: 'b' }], other: 0 });
    expect(sel(s1)).toBe('a,b');
    const s2 = deepFreeze({ ...s1, other: 1 });
    expect(sel(s2)).toBe('a,b');
    expect(runs).toBe(1);
    const s3 = deepFreeze({ ...s2, list: [s2.list[0], { id: 2, t: 'c' }] });
    expect(sel(s3)).toBe('a,c');
    const s4 = deepFreeze({ ...s3, list: [...s3.list, { id: 3, t: 'd' }] });
    expect(sel(s4)).toBe('a,c,d');
    expect(runs).toBe(3);
  });

  it('mutation through a frozen-state proxy still throws the read-only TypeError', () => {
    const state = deepFreeze({ items: [3, 1, 2] });
    const sel = createProxySelector((s: { items: number[] }) => s.items.sort());
    expect(() => sel(state)).toThrow(/read-only inside selectors/);
  });
});

// ---------------------------------------------------------------------------
// PERF: createEntityLens memoizes on entities/ids, not the slice object
// ---------------------------------------------------------------------------
describe('createEntityLens reference stability', () => {
  interface Todo {
    id: string;
    done: boolean;
    title: string;
  }
  const adapter = createEntityAdapter<Todo>();
  const todos = createSlice({
    name: 'todos',
    initialState: adapter.getInitialState({ status: 'idle' as string }),
    reducers: {
      add: adapter.addOne,
      update: adapter.updateOne,
      setAll: adapter.setAll,
      setStatus: (s, a: { payload: string }) => {
        s.status = a.payload;
      },
      reverse: (s) => {
        s.ids.reverse();
      }
    }
  });
  const makeStore = () => {
    const store = configureStore({ reducer: { todos: todos.reducer } });
    store.dispatch(
      todos.actions.setAll([
        { id: 'a', done: false, title: 'A' },
        { id: 'b', done: true, title: 'B' },
        { id: 'c', done: false, title: 'C' }
      ])
    );
    return store;
  };
  type Root = ReturnType<ReturnType<typeof makeStore>['getState']>;

  it('keeps every selector result when only a non-entity slice field changes', () => {
    const store = makeStore();
    const lens = createEntityLens<Root, Todo, 'todos'>('todos');
    const open = lens.selectWhere((t) => !t.done, 'open');
    const many = lens.selectMany(['a', 'c']);
    const byId = lens.selectById('a');
    const s1 = store.getState();
    const r1 = [lens.selectAll(s1), open(s1), many(s1), byId(s1), lens.selectIds(s1), lens.selectEntities(s1)];
    store.dispatch(todos.actions.setStatus('loading'));
    const s2 = store.getState();
    expect(s2.todos).not.toBe(s1.todos);
    const r2 = [lens.selectAll(s2), open(s2), many(s2), byId(s2), lens.selectIds(s2), lens.selectEntities(s2)];
    r2.forEach((value, i) => expect(value, `selector #${i}`).toBe(r1[i]));
  });

  it('documents the known limitation: in-place mutation of entities/ids (anti-pattern) is not picked up', () => {
    const lens = createEntityLens<Root, Todo, 'todos'>('todos');
    const entities: Record<string, Todo> = { a: { id: 'a', done: false, title: 'A' } };
    const ids = ['a'];
    const s1 = { todos: { ids, entities, status: 'idle' } } as unknown as Root;
    const all1 = lens.selectAll(s1);
    expect(all1.map((t) => t.title)).toEqual(['A']);
    // Mutating reducer: same `ids`/`entities` references, new slice object.
    entities.b = { id: 'b', done: false, title: 'B' };
    ids.push('b');
    const s2 = { todos: { ids, entities, status: 'idle' } } as unknown as Root;
    expect(lens.selectAll(s2)).toBe(all1);
  });

  it('returns a new array when an entity is updated (new entities object, same ids)', () => {
    const store = makeStore();
    const lens = createEntityLens<Root, Todo, 'todos'>('todos');
    const many = lens.selectMany(['a', 'b']);
    const s1 = store.getState();
    const all1 = lens.selectAll(s1);
    const many1 = many(s1);
    store.dispatch(todos.actions.update({ id: 'a', changes: { title: 'A2' } }));
    const s2 = store.getState();
    expect(s2.todos.ids).toBe(s1.todos.ids);
    const all2 = lens.selectAll(s2);
    expect(all2).not.toBe(all1);
    expect(all2[0].title).toBe('A2');
    expect(all2[1]).toBe(all1[1]); // unchanged entities keep their identity
    expect(many(s2)).not.toBe(many1);
    expect(many(s2)[0].title).toBe('A2');
  });

  it('keeps selectMany/selectWhere results when the change does not affect them', () => {
    const store = makeStore();
    const lens = createEntityLens<Root, Todo, 'todos'>('todos');
    const many = lens.selectMany(['a']);
    const open = lens.selectWhere((t) => !t.done, 'open');
    const s1 = store.getState();
    const m1 = many(s1);
    const o1 = open(s1);
    store.dispatch(todos.actions.update({ id: 'b', changes: { title: 'B2' } }));
    const s2 = store.getState();
    expect(many(s2)).toBe(m1);
    expect(open(s2)).toBe(o1);
    store.dispatch(todos.actions.update({ id: 'b', changes: { done: false } }));
    const o3 = open(store.getState());
    expect(o3).not.toBe(o1);
    expect(o3.map((t) => t.id)).toEqual(['a', 'b', 'c']);
  });

  it('detects an ids reorder', () => {
    const store = makeStore();
    const lens = createEntityLens<Root, Todo, 'todos'>('todos');
    const byId = lens.selectById('a');
    const s1 = store.getState();
    const all1 = lens.selectAll(s1);
    const ids1 = lens.selectIds(s1);
    const a1 = byId(s1);
    store.dispatch(todos.actions.reverse());
    const s2 = store.getState();
    expect(lens.selectAll(s2)).not.toBe(all1);
    expect(lens.selectAll(s2).map((t) => t.id)).toEqual(['c', 'b', 'a']);
    expect(lens.selectIds(s2)).not.toBe(ids1);
    expect(byId(s2)).toBe(a1);
  });

  it('still ignores prototype keys', () => {
    const lens = createEntityLens<{ todos: EntityState<Todo, string> }, Todo, 'todos'>('todos');
    const state = { todos: { ids: ['__proto__', 'toString'], entities: {} as Record<string, Todo> } };
    expect(lens.selectAll(state)).toEqual([]);
    expect(lens.selectById('toString')(state)).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// LOW: the top-level tracking proxy must not leak into nested results
// ---------------------------------------------------------------------------
describe('useSmartSelector auto-tracking does not leak its tracking proxy', () => {
  it('unwraps the root proxy one level deep in object and array results', () => {
    const store = createStore(
      ((s = { a: { x: 1 }, b: 1 }) => s) as Reducer<{ a: { x: number }; b: number }>,
      applyLensEnhancer()
    );
    let objResult: { root: unknown } | undefined;
    let arrResult: unknown[] | undefined;
    function C() {
      objResult = useSmartSelector((s: { a: { x: number } }) => ({ root: s }), { shallow: true });
      arrResult = useSmartSelector((s: { a: { x: number } }) => [s, s.a], { shallow: true });
      return null;
    }
    render(<Provider store={store}><C /></Provider>);
    expect(objResult!.root).toBe(store.getState());
    expect(arrResult![0]).toBe(store.getState());
    expect(arrResult![1]).toBe(store.getState().a);
  });
});

describe('unwrapRootProxy edge cases', () => {
  it('never throws for non-writable / non-configurable result properties holding the root', () => {
    type T = { a: number };
    const store = createStore(((s: T = { a: 1 }) => s) as Reducer<T>, applyLensEnhancer());
    let result: { root?: unknown; other?: number } | undefined;
    function C() {
      result = useSmartSelector((s: T) =>
        Object.defineProperty({ other: s.a }, 'root', { value: s, enumerable: true })
      );
      return null;
    }
    expect(() => render(<Provider store={store}><C /></Provider>)).not.toThrow();
    expect(result!.root).toBe(store.getState());
    expect(result!.other).toBe(1);
    expect(Object.getOwnPropertyDescriptor(result, 'root')).toMatchObject({ writable: false, configurable: false });
  });

  it('does not scan large array results (size cap)', () => {
    type T = { a: number };
    const store = createStore(((s: T = { a: 1 }) => s) as Reducer<T>, applyLensEnhancer());
    let result: unknown[] | undefined;
    function C() {
      result = useSmartSelector((s: T) => {
        const out: unknown[] = new Array(100).fill(0);
        out[99] = s;
        return out;
      });
      return null;
    }
    render(<Provider store={store}><C /></Provider>);
    // Documented limitation: arrays with more than 64 items are returned unchanged.
    expect(result![99]).not.toBe(store.getState());
  });
});

describe('RTK store composition sanity (unchanged behaviour)', () => {
  it('slice hint and auto-tracking keep skipping unrelated slices', () => {
    const a = createSlice({ name: 'a', initialState: { v: 0 }, reducers: { inc: (s) => { s.v++; } } });
    const b = createSlice({ name: 'b', initialState: { v: 0 }, reducers: { inc: (s) => { s.v++; } } });
    const store = configureStore({
      reducer: { a: a.reducer, b: b.reducer },
      enhancers: (g) => g().concat(applyRTKLensEnhancer())
    });
    let runs = 0;
    const sel = (s: { a: { v: number } }) => {
      runs++;
      return s.a.v;
    };
    function C() {
      return <span data-testid="v">{useSmartSelector(sel)}</span>;
    }
    render(<Provider store={store}><C /></Provider>);
    const before = runs;
    act(() => {
      store.dispatch(b.actions.inc());
    });
    expect(runs).toBe(before);
    act(() => {
      store.dispatch(a.actions.inc());
    });
    expect(screen.getByTestId('v')).toHaveTextContent('1');
  });
});

// ---------------------------------------------------------------------------
// Features: stabilityCheck, resetLensMetrics, createEntityLens.withTypes, warning text
// ---------------------------------------------------------------------------
describe('useSmartSelector stabilityCheck (opt-in)', () => {
  type S = { a: { v: number }; b: number };
  const makeStore = () =>
    createStore(
      ((s: S = { a: { v: 1 }, b: 0 }, ac: { type: string }) =>
        ac.type === 'b' ? { ...s, b: s.b + 1 } : s) as Reducer<S>,
      applyLensEnhancer()
    );

  it("is off by default ('never'): unstable selectors run once and do not warn", () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let runs = 0;
    function selectUnstable(s: S) {
      runs++;
      return { v: s.a.v };
    }
    function C() {
      useSmartSelector(selectUnstable, { slice: 'a', sliceCheck: 'never' });
      return null;
    }
    render(<Provider store={makeStore()}><C /></Provider>);
    expect(warn).not.toHaveBeenCalled();
    expect(runs).toBe(1);
  });

  it("'once' warns (with the selector name and docs link) for a selector returning new objects", () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    function selectUnstable(s: S) {
      return { v: s.a.v };
    }
    function C() {
      useSmartSelector(selectUnstable, { stabilityCheck: 'once' });
      return null;
    }
    const store = makeStore();
    render(<Provider store={store}><C /></Provider>);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toMatch(/useSmartSelector \(selectUnstable\)/);
    expect(String(warn.mock.calls[0][0])).toMatch(/GUIDE\.md#troubleshooting/);
  });

  it("'once' does not warn for stable selectors or when equalityFn makes results equal", () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    function C() {
      useSmartSelector((s: S) => s.a, { stabilityCheck: 'once' });
      useSmartSelector((s: S) => ({ v: s.a.v }), { stabilityCheck: 'once', shallow: true });
      useSmartSelector(createProxySelector((s: S) => ({ v: s.a.v })), { stabilityCheck: 'always' });
      return null;
    }
    render(<Provider store={makeStore()}><C /></Provider>);
    expect(warn).not.toHaveBeenCalled();
  });

  it('never runs the extra call in production builds', () => {
    const prev = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      let runs = 0;
      function C() {
        useSmartSelector(
          (s: S) => {
            runs++;
            return { v: s.a.v };
          },
          { stabilityCheck: 'always' }
        );
        return null;
      }
      render(<Provider store={makeStore()}><C /></Provider>);
      expect(runs).toBe(1);
      expect(warn).not.toHaveBeenCalled();
    } finally {
      process.env.NODE_ENV = prev;
    }
  });
});

describe('sliceCheck warning text', () => {
  it('names the selector and links the troubleshooting guide', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const store = createStore(
      ((s = { a: 1, b: 2 }) => s) as Reducer<{ a: number; b: number }>,
      applyLensEnhancer()
    );
    function selectSum(s: { a: number; b: number }) {
      return s.a + s.b;
    }
    function C() {
      useSmartSelector(selectSum, { slice: 'a' });
      return null;
    }
    render(<Provider store={store}><C /></Provider>);
    expect(String(warn.mock.calls[0][0])).toMatch(/useSmartSelector \(selectSum\): the selector read "b"/);
    expect(String(warn.mock.calls[0][0])).toMatch(/GUIDE\.md#troubleshooting/);
  });
});

describe('resetLensMetrics', () => {
  it('zeroes dispatch counters but keeps versions (caches stay valid)', async () => {
    const { getLensMetrics, resetLensMetrics } = await import('../index');
    const store = createStore(
      ((s = { a: 0 }, ac: { type: string }) => (ac.type === 'inc' ? { a: s.a + 1 } : s)) as Reducer<{ a: number }>,
      applyLensEnhancer()
    );
    store.dispatch({ type: 'inc' });
    store.dispatch({ type: 'noop' });
    const before = getLensMetrics(store);
    expect(before.totalDispatches).toBe(2);
    resetLensMetrics(store);
    const after = getLensMetrics(store);
    expect(after).toMatchObject({ totalDispatches: 0, noopDispatches: 0, sliceDirtyCounts: {} });
    expect(after.version).toBe(before.version);
    expect((store as StoreWithLens).__lens!.sliceVersions.get('a')).toBe(1);
    expect(() => resetLensMetrics(undefined)).not.toThrow();
    expect(() => resetLensMetrics(createStore(((s = 0) => s) as Reducer<number>))).not.toThrow();
  });
});

describe('createEntityLens.withTypes', () => {
  it('infers the entity type from RootState and behaves like createEntityLens', () => {
    interface Todo {
      id: string;
      title: string;
    }
    const adapter = createEntityAdapter<Todo>();
    const state = {
      todos: adapter.setAll(adapter.getInitialState(), [{ id: 'a', title: 'A' }]),
      other: 1
    };
    const lens = createEntityLens.withTypes<typeof state>()('todos', { maxSize: 10 });
    const todo = lens.selectById('a')(state);
    expectTypeOf(todo).toEqualTypeOf<Todo | undefined>();
    expectTypeOf(lens.selectAll(state)).toEqualTypeOf<Todo[]>();
    expect(todo?.title).toBe('A');
    expect(lens.selectAll(state)).toEqual([{ id: 'a', title: 'A' }]);
  });
});

describe('GUIDE recipe: frame-batched token streaming', () => {
  it('coalesces tokens to one dispatch per animation frame and keeps the full text', async () => {
    const chat = createSlice({
      name: 'chat',
      initialState: { streamingBuffer: '' },
      reducers: {
        tokenReceived: (s, a: { payload: string }) => {
          s.streamingBuffer += a.payload;
        }
      }
    });
    const store = configureStore({
      reducer: { chat: chat.reducer },
      enhancers: (g) => g().concat(applyRTKLensEnhancer())
    });
    type AppDispatch = typeof store.dispatch;

    // Mirrors docs/GUIDE.md "AI Chat / LLM Token Streaming".
    async function pipeStream(stream: AsyncIterable<string>, dispatch: AppDispatch) {
      let pending = '';
      let scheduled = false;
      const flush = () => {
        scheduled = false;
        if (pending) dispatch(chat.actions.tokenReceived(pending));
        pending = '';
      };
      for await (const token of stream) {
        pending += token;
        if (!scheduled) {
          scheduled = true;
          requestAnimationFrame(flush);
        }
      }
      flush();
    }

    const frames: Array<() => void> = [];
    vi.stubGlobal('requestAnimationFrame', (cb: () => void) => {
      frames.push(cb);
      return frames.length;
    });
    async function* tokens() {
      for (let i = 0; i < 30; i++) {
        yield `t${i} `;
        if (i % 10 === 9) frames.shift()?.(); // a frame passes every 10 tokens
      }
    }
    const { getLensMetrics, resetLensMetrics } = await import('../index');
    resetLensMetrics(store);
    await pipeStream(tokens(), store.dispatch);
    vi.unstubAllGlobals();
    expect(store.getState().chat.streamingBuffer.split(' ').filter(Boolean)).toHaveLength(30);
    expect(getLensMetrics(store).sliceDirtyCounts.chat).toBeLessThanOrEqual(4);
  });
});
