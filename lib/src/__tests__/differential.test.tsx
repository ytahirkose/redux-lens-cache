/**
 * Randomised differential tests: every cached result is compared with what the plain selector
 * returns for the same state. Seeded, so a failure prints the seed that reproduces it.
 * `FUZZ_ROUNDS=5000 pnpm --filter react-lens-cache exec vitest --run differential` runs more seeds.
 */
import * as React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { combineReducers, legacy_createStore as createStore } from 'redux';
import { Provider, useSelector } from 'react-redux';
import { applyLensEnhancer, createEntityLens, createProxySelector, createSmartSelector, useSmartSelector } from '..';

const ROUNDS = Number(process.env.FUZZ_ROUNDS ?? 150);
const KEYS = ['a', 'b', 'c', 'd'];

type Rand = (n: number) => number;
function rng(seed: number): Rand {
  let t = seed * 0x9e3779b9;
  return (n) => {
    t = (t + 0x6d2b79f5) | 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) % n;
  };
}
const pick = <T,>(r: Rand, xs: readonly T[]): T => xs[r(xs.length)];

function value(r: Rand, depth: number): any {
  const kind = r(depth > 0 ? 12 : 4);
  if (kind < 2) return r(3);
  if (kind === 2) return pick(r, ['', 'x', undefined, null]);
  if (kind === 3) return r(2) === 0;
  if (kind < 8) return record(r, depth);
  if (kind < 10) return Array.from({ length: r(4) }, () => value(r, depth - 1));
  if (kind === 10) return new Map(KEYS.slice(0, r(3)).map((k) => [k, value(r, depth - 1)]));
  return new Set([value(r, depth - 1), r(3)]);
}
function record(r: Rand, depth: number): any {
  const out: any = r(10) === 0 ? Object.create(null) : {};
  for (const k of KEYS) if (r(3) > 0) out[k] = value(r, depth - 1);
  return out;
}

const isPlain = (v: any): boolean =>
  Array.isArray(v) || (v !== null && typeof v === 'object' && !(v instanceof Map) && !(v instanceof Set));
const cloneShallow = (v: any): any =>
  Array.isArray(v) ? v.slice() : Object.assign(Object.create(Object.getPrototypeOf(v)), v);

/** Immutable random change below `v`: replace, delete, re-create equal content, or alias. */
function change(r: Rand, v: any, root: any, depth: number): any {
  if (!isPlain(v) || r(5) === 0) {
    const kind = r(6);
    if (kind === 0) return pickNode(r, root);
    if (kind === 1 && isPlain(v)) return cloneShallow(v);
    if (kind === 2 && Array.isArray(v)) return { ...v };
    return value(r, depth);
  }
  const keys = Object.keys(v);
  const copy = cloneShallow(v);
  if (keys.length === 0 || r(8) === 0) {
    if (Array.isArray(copy)) copy.push(value(r, 1));
    else copy[pick(r, KEYS)] = value(r, 1);
    return copy;
  }
  const k: any = pick(r, keys);
  if (r(8) === 0) {
    if (Array.isArray(copy)) copy.splice(Number(k), 1);
    else delete copy[k];
  } else copy[k] = change(r, v[k], root, depth - 1);
  return copy;
}
function pickNode(r: Rand, v: any): any {
  while (isPlain(v) && Object.keys(v).length > 0 && r(3) > 0) v = v[pick(r, Object.keys(v))];
  return v;
}
function deepFreeze(v: any): any {
  if (isPlain(v) && !Object.isFrozen(v)) {
    Object.freeze(v);
    for (const k of Object.keys(v)) deepFreeze(v[k]);
  }
  return v;
}

type Program = (s: any) => any;
/** A random pure selector. `top` restricts the first key of paths (used for `slice` hints). */
function program(r: Rand, depth: number, top: readonly string[] = KEYS): Program {
  const path = [pick(r, top), ...Array.from({ length: r(3) }, () => pick(r, [...KEYS, '0', '1', 'length']))];
  const at: Program = (s) => path.reduce((v, k) => (v === null || v === undefined ? v : v[k]), s);
  const sub = () => program(r, depth - 1, top);
  switch (r(depth > 0 ? 22 : 8)) {
    case 0:
    case 1:
      return at;
    case 2:
      return (s) => typeof at(s);
    case 3:
      return (s) => (isPlain(at(s)) ? Object.keys(at(s)) : 0);
    case 4: {
      const k = pick(r, KEYS);
      return (s) => (isPlain(at(s)) ? k in at(s) : 0);
    }
    case 5:
      return (s) => Boolean(at(s));
    case 6:
      return (s) => JSON.stringify(at(s));
    case 7:
      return (s) => (isPlain(at(s)) ? { ...at(s) } : at(s));
    case 8: {
      const [c, x, y] = [sub(), sub(), sub()];
      return (s) => (c(s) ? x(s) : y(s));
    }
    case 9: {
      const [x, y] = [sub(), sub()];
      return (s) => ({ x: x(s), nested: { y: y(s) } });
    }
    case 10: {
      const [x, y] = [sub(), sub()];
      return (s) => [x(s), y(s)];
    }
    case 11: {
      const x = sub();
      return (s) => (Array.isArray(at(s)) ? at(s).map((v: any) => (isPlain(v) ? x({ a: v, b: v, c: v, d: v }) : v)) : x(s));
    }
    case 12:
      return (s) => (Array.isArray(at(s)) ? at(s).filter((v: any) => v?.a) : null);
    case 13:
      return (s) => (Array.isArray(at(s)) ? [...at(s)].reverse() : null);
    case 14:
      return (s) => (at(s) instanceof Map ? at(s).get('a') : null);
    case 15:
      return (s) => (at(s) instanceof Set ? [...at(s)] : null);
    case 16: {
      const x = sub();
      return (s) => new Map([['k', x(s)], ['at', at(s)]]);
    }
    case 17: {
      const x = sub();
      return (s) => new Set([x(s), at(s)]);
    }
    case 18: {
      const [x, y] = [sub(), sub()];
      return (s) => x(s) === y(s);
    }
    case 19:
      return (s) => (isPlain(at(s)) ? Object.entries(at(s)).map(([k, v]: any) => [k, v?.a]) : 0);
    case 20:
      return (s) => (Array.isArray(at(s)) ? 'array' : 'other') + typeof at(s)?.a;
    default: {
      const x = sub();
      return (s) => {
        const seen: string[] = [];
        if (isPlain(at(s))) for (const k in at(s)) seen.push(k);
        return [seen, x(s)];
      };
    }
  }
}

function collect(v: any, out: Set<object>): Set<object> {
  if (v === null || typeof v !== 'object' || out.has(v)) return out;
  out.add(v);
  if (v instanceof Map || v instanceof Set) for (const x of v.values()) collect(x, out);
  else for (const k of Object.keys(v)) collect(v[k], out);
  return out;
}
/** Structural equality, but objects that belong to the state must be the very same reference. */
function matches(actual: any, expected: any, state: Set<object>): boolean {
  if (Object.is(actual, expected)) return true;
  if (typeof expected !== 'object' || expected === null || typeof actual !== 'object' || actual === null) return false;
  if (state.has(expected)) return false;
  if (expected instanceof Map)
    return actual instanceof Map && matches([...actual], [...expected], state);
  if (expected instanceof Set)
    return actual instanceof Set && matches([...actual], [...expected], state);
  if (Array.isArray(actual) !== Array.isArray(expected)) return false;
  const [ak, ek] = [Object.keys(actual), Object.keys(expected)];
  return ak.length === ek.length && ek.every((k, i) => ak[i] === k && matches(actual[k], expected[k], state));
}

afterEach(cleanup);

describe('differential', () => {
  for (const memoize of ['lru', 'weakmap'] as const) {
    it(`createProxySelector (${memoize}) returns what the plain selector returns`, () => {
      for (let seed = 1; seed <= ROUNDS * 4; seed++) {
        const r = rng(seed);
        const frozen = r(2) === 0;
        const plain = program(r, 3);
        const cached = createProxySelector(plain, { memoize, maxSize: 1 + r(4) });
        let state = record(r, 3);
        const history = [state];
        for (let step = 0; step < 12; step++) {
          if (frozen) deepFreeze(state);
          const actual = cached(state);
          if (!matches(actual, plain(state), collect(state, new Set()))) {
            throw new Error(`stale result: seed ${seed}, step ${step}`);
          }
          state = r(5) === 0 ? pick(r, history) : change(r, state, state, 3);
          if (!isPlain(state) || Array.isArray(state)) state = record(r, 3);
          history.push(state);
        }
      }
    });
  }

  it('createSmartSelector returns what the projector returns', () => {
    for (let seed = 1; seed <= ROUNDS; seed++) {
      const r = rng(seed);
      const pool = [0, -0, NaN, 1, '1', '', null, undefined, true, 'true', 1n, {}, [], Symbol('s'), Symbol.for('s'), () => 1];
      const projector = (...args: unknown[]) => args;
      const cached = createSmartSelector(projector, { memoize: r(2) ? 'lru' : 'weakmap', cacheSize: 1 + r(20) });
      for (let step = 0; step < 100; step++) {
        const args = Array.from({ length: r(4) }, () => pick(r, pool));
        const actual = cached(...args);
        if (actual.length !== args.length || !args.every((a, i) => Object.is(a, actual[i]))) {
          throw new Error(`wrong entry: seed ${seed}, step ${step}`);
        }
      }
    }
  });

  it('createEntityLens returns what a plain lookup returns', () => {
    for (let seed = 1; seed <= ROUNDS; seed++) {
      const r = rng(seed);
      const lens = createEntityLens<any, any>('e', { maxSize: 1 + r(4) });
      const wanted = ['x', 1, '__proto__', 'y'];
      const visible = (e: any) => e.v === 1;
      const where = lens.selectWhere(visible);
      let state: any = { e: { ids: [], entities: {} } };
      for (let step = 0; step < 25; step++) {
        const id = pick(r, ['x', 'y', 'z', 1]);
        const { ids, entities } = state.e;
        const op = r(5);
        if (op === 0) state = { ...state, other: step };
        else if (op === 1) state = { e: { ...state.e, status: step } };
        else if (op === 2) {
          const rest = { ...entities };
          delete rest[id];
          state = { e: { ids: ids.filter((x: any) => x !== id), entities: rest } };
        } else if (op === 3) state = { e: { ids: [...ids].reverse(), entities } };
        else
          state = {
            e: { ids: ids.includes(id) ? ids : [...ids, id], entities: { ...entities, [id]: { id, v: r(2) } } }
          };
        const s = state.e;
        const all = s.ids.map((i: any) => s.entities[i]);
        expect(lens.selectAll(state)).toEqual(all);
        expect(where(state)).toEqual(all.filter(visible));
        expect(lens.selectById(id)(state)).toBe(s.entities[id]);
        expect(lens.selectMany(wanted)(state)).toEqual(
          wanted.filter((w) => Object.prototype.hasOwnProperty.call(s.entities, w)).map((w) => s.entities[w])
        );
        expect(lens.selectIds(state)).toBe(s.ids);
        expect(lens.selectTotal(state)).toBe(s.ids.length);
      }
    }
  });

  it('useSmartSelector always renders what useSelector renders', () => {
    for (let seed = 1; seed <= ROUNDS; seed++) {
      const r = rng(seed);
      const plain = program(r, 2);
      const top = KEYS.slice(0, 1 + r(3));
      const hinted = program(r, 2, top);
      const tracked = createProxySelector(plain, { memoize: r(2) ? 'lru' : 'weakmap' });
      // Whole state, or the state next to a slice: the root itself is part of the result.
      const root: Program = (s) => (s.a ? s : { a: s.a, s });

      const slice = (key: string) => (state: any = 0, action: any) => (key in (action.set ?? {}) ? action.set[key] : state);
      const all = combineReducers(Object.fromEntries(KEYS.map((k) => [k, slice(k)]))) as any;
      const free = (state: any, action: any) => action.root ?? all(state, action);
      const paths = r(3) === 0 ? ['a', 'c'] : undefined;
      const store: any = createStore(free, { b: 1 } as any, applyLensEnhancer({ paths }) as any);

      const seen: any = {};
      const Probe = () => {
        seen.useSelector = [useSelector(plain), useSelector(hinted), useSelector(root)];
        seen.lens = [useSmartSelector(plain), useSmartSelector(hinted, { slice: top }), useSmartSelector(root)];
        seen.proxy = [useSmartSelector(tracked), seen.useSelector[1], seen.useSelector[2]];
        seen.inline = [useSmartSelector((s) => plain(s)), seen.useSelector[1], seen.useSelector[2]];
        return null;
      };
      const quiet = console.warn;
      console.warn = () => {};
      try {
        const view = render(
          <Provider store={store}>
            <Probe />
          </Provider>
        );
        for (let step = 0; step < 10; step++) {
          act(() => {
            const op = r(8);
            const next = change(r, store.getState(), store.getState(), 3);
            if (op === 0) store.dispatch({ type: 'noop' });
            else if (op === 1 && isPlain(next) && !Array.isArray(next)) store.dispatch({ type: 'root', root: next });
            else if (op === 2) store.replaceReducer((s: any, a: any) => free(s, a));
            else store.dispatch({ type: 'set', set: { [pick(r, KEYS)]: value(r, 2) ?? null } });
          });
          const own = collect(store.getState(), new Set());
          for (const name of ['lens', 'proxy', 'inline']) {
            if (!matches(seen[name], [plain, hinted, root].map((p) => p(store.getState())), own)) {
              throw new Error(`${name} is stale: seed ${seed}, step ${step}`);
            }
          }
        }
        view.unmount();
      } finally {
        console.warn = quiet;
      }
    }
  });
});
