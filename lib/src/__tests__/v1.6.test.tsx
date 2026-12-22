import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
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
import { Provider } from 'react-redux';
import {
  applyLensEnhancer,
  applyRTKLensEnhancer,
  createEntityLens,
  createProxySelector,
  useSmartSelector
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
