import React, { StrictMode } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { configureStore, createEntityAdapter, createSlice, type PayloadAction } from '@reduxjs/toolkit';
import { legacy_createStore as createStore } from 'redux';
import { Provider } from 'react-redux';
import {
  applyLensEnhancer,
  applyRTKLensEnhancer,
  createEntityLens,
  createProxySelector,
  createSmartSelector,
  diffTopLevel,
  getLensMetrics,
  logLastDirty,
  shallowEqual,
  useSmartSelector,
  type StoreWithLens
} from '../index';

describe('react-lens-cache v1.4 features and audit fixes', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('createProxySelector', () => {
    it('reuses memoized result when unrelated sibling keys or streaming tokens mutate', () => {
      interface ChatState {
        user: { name: string; lastSeen: number };
        stream: { tokens: string[]; active: boolean };
        meta: { tick: number };
      }

      let runs = 0;
      const selectBadge = createProxySelector((s: ChatState) => {
        runs++;
        return { label: s.user.name.toUpperCase() };
      });

      const s1: ChatState = {
        user: { name: 'Ada', lastSeen: 1 },
        stream: { tokens: ['Hello'], active: true },
        meta: { tick: 0 }
      };
      const r1 = selectBadge(s1);
      expect(r1).toEqual({ label: 'ADA' });
      expect(runs).toBe(1);

      // High-frequency streaming token + unrelated user sibling change -> cache HIT
      const s2: ChatState = {
        user: { name: 'Ada', lastSeen: 2 },
        stream: { tokens: ['Hello', ' world', '!'], active: true },
        meta: { tick: 99 }
      };
      const r2 = selectBadge(s2);
      expect(r2).toBe(r1);
      expect(runs).toBe(1);
      expect(selectBadge.getStats()).toEqual({ hits: 1, misses: 1, size: 1 });

      // Accessed property actually changes -> cache MISS
      const s3: ChatState = {
        ...s2,
        user: { name: 'Grace', lastSeen: 3 }
      };
      const r3 = selectBadge(s3);
      expect(r3).toEqual({ label: 'GRACE' });
      expect(r3).not.toBe(r1);
      expect(runs).toBe(2);
    });

    it('tracks arrays, in-operator, Object.keys, spread, getOwnPropertyDescriptor, and getPrototypeOf', () => {
      const selKeys = createProxySelector((s: { bag: Record<string, number>; tick: number }) =>
        Object.keys(s.bag).join(',')
      );
      expect(selKeys({ bag: { a: 1, b: 2 }, tick: 0 })).toBe('a,b');
      expect(selKeys({ bag: { a: 10, b: 20 }, tick: 1 })).toBe('a,b');
      expect(selKeys.getStats().misses).toBe(1);
      expect(selKeys({ bag: { a: 10, b: 20, c: 30 }, tick: 2 })).toBe('a,b,c');
      expect(selKeys.getStats().misses).toBe(2);

      const selHas = createProxySelector((s: { bag: Record<string, number> }) => 'flag' in s.bag);
      expect(selHas({ bag: {} })).toBe(false);
      expect(selHas({ bag: { other: 1 } })).toBe(false);
      expect(selHas.getStats().misses).toBe(1);
      expect(selHas({ bag: { flag: 1 } })).toBe(true);
      expect(selHas.getStats().misses).toBe(2);

      const selSpread = createProxySelector((s: { cfg: { a: number; b?: number }; tick: number }) => ({
        ...s.cfg
      }));
      const sp1 = selSpread({ cfg: { a: 1 }, tick: 0 });
      const sp2 = selSpread({ cfg: { a: 1 }, tick: 1 });
      expect(sp2).toBe(sp1);
      const sp3 = selSpread({ cfg: { a: 2 }, tick: 2 });
      expect(sp3).toEqual({ a: 2 });
      expect(sp3).not.toBe(sp1);

      const selDesc = createProxySelector((s: { cfg: Record<string, number> }) =>
        Boolean(Object.getOwnPropertyDescriptor(s.cfg, 'x')?.enumerable)
      );
      const o1: Record<string, number> = {};
      Object.defineProperty(o1, 'x', { value: 1, enumerable: false, configurable: true });
      const o2: Record<string, number> = {};
      Object.defineProperty(o2, 'x', { value: 1, enumerable: true, configurable: true });
      expect(selDesc({ cfg: o1 })).toBe(false);
      expect(selDesc({ cfg: o2 })).toBe(true);

      const selProto = createProxySelector((s: { obj: object }) => Object.getPrototypeOf(s.obj));
      expect(selProto({ obj: {} })).toBe(Object.prototype);
      expect(selProto({ obj: Object.create(null) })).toBeNull();
    });

    it('unwraps returned proxies and invalidates when a returned object reference changes', () => {
      interface S {
        user: { name: string; age: number };
        items: Array<{ id: number; active: boolean; label: string }>;
        tick: number;
      }

      const selRoot = createProxySelector((s: S) => s);
      const s1: S = {
        user: { name: 'Ada', age: 30 },
        items: [
          { id: 1, active: true, label: 'one' },
          { id: 2, active: false, label: 'two' }
        ],
        tick: 0
      };
      expect(selRoot(s1)).toBe(s1);
      const s2: S = { ...s1, tick: 1 };
      expect(selRoot(s2)).toBe(s2);

      // Direct sub-object return: must unwrap and invalidate when ref changes even without prop reads
      const selUser = createProxySelector((s: S) => s.user);
      expect(selUser(s1)).toBe(s1.user);
      expect(selUser(s2)).toBe(s1.user);
      expect(selUser.getStats().hits).toBe(1);
      const s3: S = { ...s2, user: { name: 'Ada', age: 31 } };
      expect(selUser(s3)).toBe(s3.user);
      expect(selUser(s3)).not.toBe(s1.user);

      // Nested returned sub-object combined with prop read
      const selWrapped = createProxySelector((s: S) => ({ u: s.user, name: s.user.name }));
      const w1 = selWrapped(s1);
      expect(w1.u).toBe(s1.user);
      const w3 = selWrapped(s3);
      expect(w3.u).toBe(s3.user);

      // Array filter: inactive item non-active field change should still hit!
      let filterRuns = 0;
      const selActive = createProxySelector((s: S) => {
        filterRuns++;
        return s.items.filter((x) => x.active);
      });
      const a1 = selActive(s1);
      expect(a1).toHaveLength(1);
      expect(a1[0]).toBe(s1.items[0]);
      const s4: S = {
        ...s1,
        items: [s1.items[0], { id: 2, active: false, label: 'changed' }]
      };
      const a2 = selActive(s4);
      expect(a2).toBe(a1);
      expect(filterRuns).toBe(1);
      // Active item ref changes -> must update
      const s5: S = {
        ...s1,
        items: [{ id: 1, active: true, label: 'updated' }, s1.items[1]]
      };
      const a3 = selActive(s5);
      expect(a3[0]).toBe(s5.items[0]);
      expect(filterRuns).toBe(2);
    });

    it('handles frozen/sealed objects (Immer/RTK), non-configurable props, and getters safely', () => {
      const frozenState = Object.freeze({
        nested: Object.freeze({
          list: Object.freeze([Object.freeze({ title: 'A', extra: 1 })]),
          get upperTitle() {
            return this.list[0].title.toUpperCase();
          }
        }),
        tick: 0
      });

      const sel = createProxySelector((s: { nested: { upperTitle: string } }) => s.nested.upperTitle);
      expect(sel(frozenState)).toBe('A');

      const frozenState2 = Object.freeze({
        nested: Object.freeze({
          list: Object.freeze([Object.freeze({ title: 'A', extra: 2 })]),
          get upperTitle() {
            return this.list[0].title.toUpperCase();
          }
        }),
        tick: 1
      });
      expect(sel(frozenState2)).toBe('A');
      expect(sel.getStats().hits).toBe(1);

      // Non-frozen object with a single non-configurable, non-writable data property
      const host: { fixed?: { v: number }; tick: number } = { tick: 0 };
      Object.defineProperty(host, 'fixed', {
        value: { v: 7 },
        writable: false,
        configurable: false,
        enumerable: true
      });
      const selFixed = createProxySelector((s: typeof host) => s.fixed?.v);
      expect(selFixed(host)).toBe(7);

      // Sealed object
      const sealed = Object.seal({ a: Object.seal({ x: 5 }), b: 1 });
      const selSealed = createProxySelector((s: typeof sealed) => s.a.x);
      expect(selSealed(sealed)).toBe(5);
    });

    it('handles circular inputs and outputs without infinite recursion', () => {
      interface Node {
        name: string;
        tick: number;
        self?: Node;
      }
      const n1: Node = { name: 'loop', tick: 0 };
      n1.self = n1;
      const n2: Node = { name: 'loop', tick: 1 };
      n2.self = n2;
      const n3: Node = { name: 'changed', tick: 2 };
      n3.self = n3;

      let runs = 0;
      const sel = createProxySelector((s: Node) => {
        runs++;
        return s.self!.self!.name;
      });
      expect(sel(n1)).toBe('loop');
      expect(sel(n2)).toBe('loop');
      expect(runs).toBe(1);
      expect(sel(n3)).toBe('changed');
      expect(runs).toBe(2);

      // Cyclic return object
      const selCycleOut = createProxySelector((s: Node) => {
        const out: any = { ref: s.self };
        out.self = out;
        return out;
      });
      const out = selCycleOut(n1);
      expect(out.self).toBe(out);
      expect(out.ref).toBe(n1);
    });

    it('treats Map, Set, Date, RegExp, private-field classes, and primitives safely', () => {
      class SecretBox {
        #secret: number;
        constructor(v: number) {
          this.#secret = v;
        }
        reveal() {
          return this.#secret;
        }
      }

      const sel = createProxySelector(
        (s: { map: Map<string, number>; set: Set<number>; date: Date; re: RegExp; box: SecretBox }) =>
          `${s.map.get('k')}-${s.set.has(1)}-${s.date.getTime()}-${s.re.test('ab')}-${s.box.reveal()}`
      );
      const input = {
        map: new Map([['k', 1]]),
        set: new Set([1]),
        date: new Date(100),
        re: /a/,
        box: new SecretBox(42)
      };
      expect(sel(input)).toBe('1-true-100-true-42');
      expect(sel({ ...input })).toBe('1-true-100-true-42');
      expect(sel.getStats().hits).toBe(1);

      // Root non-proxyable values
      const selMap = createProxySelector((m: Map<string, number>) => m.get('x'));
      const m = new Map([['x', 9]]);
      expect(selMap(m)).toBe(9);
      expect(selMap(m)).toBe(9);
      expect(selMap.getStats().hits).toBe(1);

      const selPrim = createProxySelector((n: number | null) => (n === null ? -1 : n * 2));
      expect(selPrim(3)).toBe(6);
      expect(selPrim(3)).toBe(6);
      expect(selPrim(null)).toBe(-1);
    });

    it('distinguishes missing property from explicit undefined and enforces read-only proxy', () => {
      const sel = createProxySelector((s: { a?: number }) => ('a' in s ? `has:${s.a}` : 'missing'));
      expect(sel({})).toBe('missing');
      expect(sel({ a: undefined })).toBe('has:undefined');
      expect(sel.getStats().misses).toBe(2);

      const selMutate = createProxySelector((s: { a: number }) => {
        (s as any).a = 999;
        return s.a;
      });
      expect(() => selMutate({ a: 1 })).toThrow(TypeError);

      const selDelete = createProxySelector((s: { a?: number }) => {
        delete s.a;
        return s.a;
      });
      expect(() => selDelete({ a: 1 })).toThrow(TypeError);
    });

    it('propagates throwing selector and getter errors cleanly without corrupting cache', () => {
      let shouldThrow = true;
      const sel = createProxySelector((s: { a: number }) => {
        if (shouldThrow) throw new Error('boom');
        return s.a * 10;
      });
      expect(() => sel({ a: 2 })).toThrow('boom');
      expect(sel.getStats()).toEqual({ hits: 0, misses: 1, size: 0 });
      shouldThrow = false;
      expect(sel({ a: 2 })).toBe(20);
      expect(sel.getStats()).toEqual({ hits: 0, misses: 2, size: 1 });

      const objWithBadGetter = {
        get bad() {
          throw new Error('getter boom');
        }
      };
      const selGetter = createProxySelector((s: typeof objWithBadGetter) => s.bad);
      expect(() => selGetter(objWithBadGetter)).toThrow('getter boom');
      expect(selGetter.getStats()).toEqual({ hits: 0, misses: 1, size: 0 });
    });

    it('supports maxSize LRU eviction, equalityFn, and memoize: weakmap mode', () => {
      let runs = 0;
      const selLru = createProxySelector(
        (s: { id: string; tag: string }) => {
          runs++;
          return { id: s.id };
        },
        { maxSize: 2, equalityFn: shallowEqual }
      );

      const rA = selLru({ id: 'a', tag: '1' });
      const rB = selLru({ id: 'b', tag: '1' });
      expect(selLru({ id: 'a', tag: '2' })).toBe(rA); // hit + promotes 'a'
      expect(runs).toBe(2);
      // Adding 'c' evicts 'b'
      selLru({ id: 'c', tag: '1' });
      expect(selLru.getStats().size).toBe(2);
      // equalityFn preserves rA if recomputed from 'a' after eviction
      const rC = selLru({ id: 'c', tag: '2' });
      expect(rC).not.toBe(rB);
      selLru({ id: 'd', tag: '1' });
      selLru.clearCache();
      expect(selLru.getStats()).toEqual({ hits: 0, misses: 0, size: 0 });

      // weakmap mode
      let wRuns = 0;
      const selWeak = createProxySelector(
        (s: { user: { name: string }; tokens: string[] }) => {
          wRuns++;
          return { upper: s.user.name.toUpperCase() };
        },
        { memoize: 'weakmap', equalityFn: shallowEqual }
      );
      const ws1 = { user: { name: 'ada' }, tokens: ['a'] };
      const ws2 = { user: { name: 'ada' }, tokens: ['a', 'b'] };
      const ws3 = { user: { name: 'ADA' }, tokens: ['a', 'b', 'c'] };
      const wr1 = selWeak(ws1);
      expect(selWeak(ws1)).toBe(wr1); // exact WeakMap hit
      expect(selWeak(ws2)).toBe(wr1); // streaming access-tree hit
      expect(wRuns).toBe(1);
      expect(selWeak(ws3)).toBe(wr1); // recomputed, preserved via equalityFn
      expect(wRuns).toBe(2);
      expect(selWeak.getStats()).toEqual({ hits: 2, misses: 2, size: 0 });
      selWeak.clearCache();
      expect(selWeak.getStats()).toEqual({ hits: 0, misses: 0, size: 0 });
    });

    it('integrates cleanly with useSmartSelector to prevent re-renders during streaming updates', () => {
      const chatSlice = createSlice({
        name: 'chat',
        initialState: { messages: ['hi'], streamingBuffer: '' },
        reducers: {
          appendToken(state, action: PayloadAction<string>) {
            state.streamingBuffer += action.payload;
          },
          addMessage(state, action: PayloadAction<string>) {
            state.messages.push(action.payload);
          }
        }
      });
      const store = configureStore({
        reducer: { chat: chatSlice.reducer },
        enhancers: (g) => g().concat(applyRTKLensEnhancer())
      });
      type State = ReturnType<typeof store.getState>;

      const selectMessageCount = createProxySelector((s: State) => s.chat.messages.length);
      let renders = 0;

      function MessageCounter() {
        renders++;
        const count = useSmartSelector(selectMessageCount, { slice: 'chat' });
        return <span data-testid="msg-count">{count}</span>;
      }

      render(
        <Provider store={store}>
          <MessageCounter />
        </Provider>
      );

      expect(screen.getByTestId('msg-count')).toHaveTextContent('1');
      const baseRenders = renders;

      act(() => {
        store.dispatch(chatSlice.actions.appendToken('t1'));
        store.dispatch(chatSlice.actions.appendToken('t2'));
      });
      expect(renders).toBe(baseRenders);

      act(() => {
        store.dispatch(chatSlice.actions.addMessage('hello'));
      });
      expect(screen.getByTestId('msg-count')).toHaveTextContent('2');
      expect(renders).toBeGreaterThan(baseRenders);
    });
  });

  describe('createSmartSelector memoize: weakmap and TTL edge cases', () => {
    it('supports multi-arg WeakMap trie, primitives, -0/+0, Symbols, undefined values, and custom key', () => {
      let calls = 0;
      const sel = createSmartSelector(
        (...args: any[]) => {
          calls++;
          return args.length === 0 ? 'empty' : { tag: args.length, first: args[0] };
        },
        { memoize: 'weakmap' }
      );

      const objA = { id: 1 };
      const objB = { id: 2 };
      const s1 = Symbol('dup');
      const s2 = Symbol('dup');

      expect(sel()).toBe('empty');
      expect(sel()).toBe('empty');
      expect(calls).toBe(1);

      const r1 = sel(objA, 'tab1');
      expect(sel(objA, 'tab1')).toBe(r1);
      expect(sel(objA, 'tab2')).not.toBe(r1);
      expect(sel(objA)).not.toBe(sel(objA, undefined));
      expect(sel(objB, 'tab1')).not.toBe(r1);

      expect(sel(0)).not.toBe(sel(-0));
      expect(sel(-0)).toBe(sel(-0));
      expect(sel(NaN)).toBe(sel(NaN));
      expect(sel(s1)).not.toBe(sel(s2));
      expect(sel(s1)).toBe(sel(s1));
      expect(sel(Symbol.for('shared'))).toBe(sel(Symbol.for('shared')));

      expect(sel.cacheSize).toBe(0);
      expect(sel.getStats().size).toBe(0);
      expect(sel.has(objA, 'tab1')).toBe(true);
      expect(sel.invalidate(objA, 'tab1')).toBe(true);
      expect(sel.has(objA, 'tab1')).toBe(false);
      expect(sel.invalidate(objA, 'tab1')).toBe(false);

      // Cached undefined value must hit
      let undefCalls = 0;
      const selUndef = createSmartSelector(
        (_o: object) => {
          undefCalls++;
          return undefined;
        },
        { memoize: 'weakmap' }
      );
      expect(selUndef(objA)).toBeUndefined();
      expect(selUndef(objA)).toBeUndefined();
      expect(undefCalls).toBe(1);

      // Custom object key
      const keyObj = { k: 1 };
      const selCustom = createSmartSelector(
        (x: { v: number }) => x.v * 2,
        { memoize: 'weakmap', key: () => keyObj }
      );
      expect(selCustom({ v: 5 })).toBe(10);
      expect(selCustom({ v: 99 })).toBe(10);
      selCustom.clearCache();
      expect(selCustom({ v: 99 })).toBe(198);
    });

    it('handles TTL expiry, invalidation of expired entries, ttl <= 0, Infinity, and NaN in both modes', () => {
      vi.useFakeTimers();
      vi.setSystemTime(1000);

      for (const mode of ['lru', 'weakmap'] as const) {
        const onEvict = vi.fn();
        const sel = createSmartSelector((n: number) => n * 3, {
          memoize: mode,
          ttl: 50,
          onEvict
        });
        expect(sel(2)).toBe(6);
        expect(sel.has(2)).toBe(true);
        vi.setSystemTime(1100);
        // Invalidating an already-expired entry returns false and reports 'expired'
        expect(sel.invalidate(2)).toBe(false);
        expect(onEvict).toHaveBeenCalledWith('n:2', 6, 'expired');

        // Reset clock for next mode
        vi.setSystemTime(1000);
      }

      // ttl <= 0 never caches or evicts live entries
      const selZero = createSmartSelector((n: number) => n + 1, { ttl: 0 });
      expect(selZero(1)).toBe(2);
      expect(selZero(1)).toBe(2);
      expect(selZero.has(1)).toBe(false);
      expect(selZero.getStats()).toEqual({ hits: 0, misses: 2, size: 0 });

      // ttl: Infinity never expires
      const selInf = createSmartSelector((n: number) => n + 1, { ttl: Infinity });
      expect(selInf(5)).toBe(6);
      vi.setSystemTime(999_999_999);
      expect(selInf.has(5)).toBe(true);
      expect(selInf(5)).toBe(6);

      // ttl: NaN treated as no expiry
      const selNaN = createSmartSelector((n: number) => n + 1, { ttl: Number.NaN });
      expect(selNaN(5)).toBe(6);
      expect(selNaN.has(5)).toBe(true);
    });
  });

  describe('getLensMetrics and applyLensEnhancer robustness', () => {
    it('tracks dispatches, no-ops, dirty counts, defensive snapshots, and ignores @@INIT', () => {
      const a = createSlice({
        name: 'a',
        initialState: { v: 0 },
        reducers: { inc: (s) => { s.v += 1; } }
      });
      const b = createSlice({
        name: 'b',
        initialState: { v: 0 },
        reducers: { inc: (s) => { s.v += 1; } }
      });

      const store = configureStore({
        reducer: { a: a.reducer, b: b.reducer },
        preloadedState: { a: { v: 10 }, b: { v: 20 } },
        enhancers: (g) => g().concat(applyLensEnhancer({ paths: ['a'] }))
      });

      expect(getLensMetrics(store as unknown as StoreWithLens)).toEqual({
        version: 0,
        totalDispatches: 0,
        noopDispatches: 0,
        sliceDirtyCounts: {},
        lastDirty: []
      });

      store.dispatch(a.actions.inc());
      store.dispatch(b.actions.inc());
      store.dispatch({ type: 'noop/unknown' });

      const metrics = getLensMetrics(store as unknown as StoreWithLens);
      expect(metrics).toEqual({
        version: 2,
        totalDispatches: 3,
        noopDispatches: 1,
        sliceDirtyCounts: { a: 1, __other__: 1 },
        lastDirty: []
      });

      // Mutating returned snapshot must NOT mutate internal store metrics
      metrics.lastDirty.push('hacked');
      metrics.sliceDirtyCounts.a = 999;
      metrics.version = 999;

      const fresh = getLensMetrics(store as unknown as StoreWithLens);
      expect(fresh.version).toBe(2);
      expect(fresh.sliceDirtyCounts.a).toBe(1);
      expect(fresh.lastDirty).toEqual([]);
    });

    it('isolates metrics per store, handles plain/null stores, and stays atomic on thrown reducers', () => {
      const plainStore = createStore((s = { x: 0 }) => s);
      expect(getLensMetrics(plainStore as unknown as StoreWithLens)).toEqual({
        version: 0,
        totalDispatches: 0,
        noopDispatches: 0,
        sliceDirtyCounts: {},
        lastDirty: []
      });
      expect(getLensMetrics(null)).toEqual({
        version: 0,
        totalDispatches: 0,
        noopDispatches: 0,
        sliceDirtyCounts: {},
        lastDirty: []
      });
      expect(() => logLastDirty(undefined as unknown as StoreWithLens)).not.toThrow();

      const reducer = (s = { a: 1 }, action: { type: string }) => {
        if (action.type === 'THROW') throw new Error('reducer failure');
        if (action.type === 'INC') return { a: s.a + 1 };
        return s;
      };
      const store1 = createStore(reducer, applyLensEnhancer());
      const store2 = createStore(reducer, applyLensEnhancer());

      store1.dispatch({ type: 'INC' });
      expect(() => store1.dispatch({ type: 'THROW' })).toThrow('reducer failure');

      expect(getLensMetrics(store1 as unknown as StoreWithLens)).toEqual({
        version: 1,
        totalDispatches: 1,
        noopDispatches: 0,
        sliceDirtyCounts: { a: 1 },
        lastDirty: ['a']
      });
      expect(getLensMetrics(store2 as unknown as StoreWithLens)).toEqual({
        version: 0,
        totalDispatches: 0,
        noopDispatches: 0,
        sliceDirtyCounts: {},
        lastDirty: []
      });

      // replaceReducer atomicity: throwing nextReducer must not bump version
      const badNext = () => {
        throw new Error('replace boom');
      };
      expect(() => store2.replaceReducer(badNext)).toThrow('replace boom');
      expect(getLensMetrics(store2 as unknown as StoreWithLens).version).toBe(0);

      // replaceReducer returning same state bumps version once (not twice)
      store2.replaceReducer((s = { a: 1 }) => s);
      expect(getLensMetrics(store2 as unknown as StoreWithLens).version).toBe(1);
    });

    it('detects __proto__ safely without polluting Object.prototype and catches non-whitelisted undefined key additions', () => {
      const state1: Record<string, unknown> = Object.create(null);
      state1.a = 1;
      const state2: Record<string, unknown> = Object.create(null);
      state2.a = 1;
      Object.defineProperty(state2, '__proto__', { value: { evil: true }, enumerable: true });

      expect(diffTopLevel(state1, state2)).toContain('__proto__');
      expect(({} as any).evil).toBeUndefined();

      const protoStore = createStore(
        (s: any = state1, action: any) => (action.type === 'POLLUTE' ? state2 : s),
        applyLensEnhancer()
      );
      protoStore.dispatch({ type: 'POLLUTE' });
      const protoMetrics = getLensMetrics(protoStore as unknown as StoreWithLens);
      expect(Object.getOwnPropertyDescriptor(protoMetrics.sliceDirtyCounts, '__proto__')?.value).toBe(1);
      expect(({} as any).evil).toBeUndefined();

      const s1 = { a: 1 };
      const s2 = { a: 1, extra: undefined };
      const store = createStore((s: any = s1, action: any) => (action.type === 'ADD' ? s2 : s), applyLensEnhancer({ paths: ['a'] }));
      store.dispatch({ type: 'ADD' });
      expect((store as unknown as StoreWithLens).__lens!.sliceVersions.get('__other__')).toBe(1);

      // Inherited enumerable property must not trigger otherKeysChanged
      const proto = { inherited: 123 };
      const p1 = Object.create(proto);
      p1.a = 1;
      const p2 = { a: 1 };
      const storeProto = createStore(
        (s: any = p1, action: any) => (action.type === 'SWAP' ? p2 : s),
        applyLensEnhancer({ paths: ['a'] })
      );
      storeProto.dispatch({ type: 'SWAP' });
      expect((storeProto as unknown as StoreWithLens).__lens!.sliceVersions.get('__other__')).toBeUndefined();
    });
  });

  describe('entity, shallowEqual, and useSmartSelector audit fixes', () => {
    it('createEntityLens blocks prototype lookups and freezes empty singletons', () => {
      interface Item {
        id: string;
        label: string;
      }
      const adapter = createEntityAdapter<Item>();
      const state = {
        items: adapter.setAll(adapter.getInitialState(), [{ id: '1', label: 'One' }])
      };
      const lens = createEntityLens<typeof state, Item, 'items'>('items');
      expect(lens.selectById('toString')(state)).toBeUndefined();
      expect(lens.selectById('constructor')(state)).toBeUndefined();
      expect(lens.selectById('__proto__')(state)).toBeUndefined();

      const missingSliceLens = createEntityLens<Record<string, any>, Item>('constructor');
      expect(missingSliceLens.selectIds(state)).toEqual([]);
      expect(Object.isFrozen(missingSliceLens.selectIds(state))).toBe(true);
      expect(Object.isFrozen(missingSliceLens.selectEntities(state))).toBe(true);
    });

    it('shallowEqual and diffTopLevel handle Array vs object, Date, RegExp, Map, and Set', () => {
      expect(shallowEqual([1, 2], { 0: 1, 1: 2 })).toBe(false);
      expect(shallowEqual(new Date(100), new Date(200))).toBe(false);
      expect(shallowEqual(new Date(100), new Date(100))).toBe(true);
      expect(shallowEqual(/a/i, /a/g)).toBe(false);
      expect(shallowEqual(/a/i, /a/i)).toBe(true);
      expect(shallowEqual(new Map([['a', 1]]), new Map([['a', 2]]))).toBe(false);
      expect(shallowEqual(new Map([['a', 1]]), new Map([['a', 1]]))).toBe(true);
      expect(shallowEqual(new Set([1]), new Set([2]))).toBe(false);
      expect(shallowEqual(new Set([1]), new Set([1]))).toBe(true);

      expect(diffTopLevel(new Date(1), new Date(2))).toEqual(['__root__']);
      expect(diffTopLevel(new Set([1]), new Set([1]))).toEqual(['__root__']);
      expect(diffTopLevel(new Map(), new Map())).toEqual(['__root__']);
    });

    it('useSmartSelector handles store switching, slice-key encoding, Symbol props, non-plain root state, and StrictMode', () => {
      const makeSlice = (initial: number) =>
        createSlice({
          name: 's',
          initialState: { val: initial },
          reducers: { inc: (st) => { st.val += 1; } }
        });

      const s1Slice = makeSlice(10);
      const s2Slice = makeSlice(999);
      const store1 = configureStore({
        reducer: { a: s1Slice.reducer },
        enhancers: (g) => g().concat(applyRTKLensEnhancer())
      });
      const store2 = configureStore({
        reducer: { a: s2Slice.reducer },
        enhancers: (g) => g().concat(applyRTKLensEnhancer())
      });
      // Advance both stores to version 1 on slice 'a'
      store1.dispatch(s1Slice.actions.inc());
      store2.dispatch(s2Slice.actions.inc());

      const selectA = (s: { a: { val: number } }) => s.a.val;
      const sliceHint = ['a'];
      function ValueView() {
        const val = useSmartSelector(selectA, { slice: sliceHint });
        return <span data-testid="v">{val}</span>;
      }

      const { rerender } = render(
        <StrictMode>
          <Provider store={store1}>
            <ValueView />
          </Provider>
        </StrictMode>
      );
      expect(screen.getByTestId('v')).toHaveTextContent('11');

      // Mutate caller's slice array after render: must not affect hook
      sliceHint.push('b');

      // Switch Provider to store2 with identical slice version (1) -> must show store2's value!
      rerender(
        <StrictMode>
          <Provider store={store2}>
            <ValueView />
          </Provider>
        </StrictMode>
      );
      expect(screen.getByTestId('v')).toHaveTextContent('1000');

      // Non-plain root state (Map) must not throw Proxy receiver mismatch
      const mapStore = createStore(
        (s: Map<string, number> = new Map([['x', 1]]), action: any) =>
          action.type === 'SET' ? new Map([['x', 2]]) : s,
        applyLensEnhancer()
      );
      function MapView() {
        const x = useSmartSelector((s: Map<string, number>) => s.get('x'));
        return <span data-testid="m">{x}</span>;
      }
      render(
        <Provider store={mapStore}>
          <MapView />
        </Provider>
      );
      expect(screen.getByTestId('m')).toHaveTextContent('1');
      act(() => {
        mapStore.dispatch({ type: 'SET' });
      });
      expect(screen.getByTestId('m')).toHaveTextContent('2');

      // Symbol key read alongside string key must invalidate via ROOT_KEY
      const sym = Symbol('extra');
      const symStore = createStore(
        (s: any = { a: 1, [sym]: 'v1' }, action: any) =>
          action.type === 'SYM' ? { ...s, [sym]: 'v2' } : s,
        applyLensEnhancer()
      );
      function SymView() {
        const out = useSmartSelector((s: any) => `${s.a}:${s[sym]}`);
        return <span data-testid="sym">{out}</span>;
      }
      render(
        <Provider store={symStore}>
          <SymView />
        </Provider>
      );
      expect(screen.getByTestId('sym')).toHaveTextContent('1:v1');
      act(() => {
        symStore.dispatch({ type: 'SYM' });
      });
      expect(screen.getByTestId('sym')).toHaveTextContent('1:v2');
    });
  });
});
