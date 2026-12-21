import * as React from 'react';
import { ReactReduxContext, type ReactReduxContextValue } from 'react-redux';
import { ROOT_KEY, sliceVersion, type LensMeta, type StoreWithLens } from '../core/types';
import { isPlainObjectOrArray, shallowEqual as defaultShallow } from '../core/shallow';
import { isDevEnv } from '../core/env';

/**
 * Dev-mode slice-hint check frequency:
 * - `'once'` (default): on the first computation of each hook instance, verify that the
 *   selector only reads the slices listed in `slice` and `console.warn` otherwise.
 * - `'always'`: verify on every recomputation.
 * - `'never'`: disable the check.
 * The check never runs in production builds (`process.env.NODE_ENV === 'production'`).
 */
export type SliceCheckMode = 'once' | 'always' | 'never';

export interface UseSmartSelectorOptions<TSelected, TSliceKey extends string = string> {
  /** Custom equality used to keep the previous result reference (default `Object.is`). */
  equalityFn?: (a: TSelected, b: TSelected) => boolean;
  /** Use `shallowEqual` as the equality function (takes precedence over `equalityFn`). */
  shallow?: boolean;
  /**
   * Top-level slice key(s) the selector depends on. When omitted (or an empty array), the
   * accessed top-level slices are inferred automatically on every recomputation.
   * A wrong hint makes the component miss updates; in development `sliceCheck` warns about it.
   */
  slice?: TSliceKey | ReadonlyArray<TSliceKey>;
  /** Dev-only check that `slice` lists every slice the selector reads (default `'once'`). */
  sliceCheck?: SliceCheckMode;
  /**
   * Custom React context passed to react-redux `<Provider context={...}>`
   * (default: react-redux's `ReactReduxContext`).
   */
  context?: React.Context<ReactReduxContextValue<any, any> | null>;
}

function evaluateAndTrackSlices<S, TSelected>(
  state: S,
  selector: (s: S) => TSelected
): { result: TSelected; slices: string[] } {
  if (!isPlainObjectOrArray(state)) {
    return { result: selector(state), slices: [ROOT_KEY] };
  }
  const accessed = new Set<string>();
  let tracking = true;
  let wholeState = false;
  const target = state as Record<string | symbol, unknown>;
  const proxy = new Proxy(target, {
    get(t, prop, receiver) {
      if (tracking) {
        if (typeof prop === 'string') accessed.add(prop);
        else wholeState = true;
      }
      return Reflect.get(t, prop, receiver);
    },
    has(t, prop) {
      if (tracking) {
        if (typeof prop === 'string') accessed.add(prop);
        else wholeState = true;
      }
      return Reflect.has(t, prop);
    },
    ownKeys(t) {
      // Enumerating keys (Object.keys, spread, for..in) depends on the whole state shape.
      if (tracking) wholeState = true;
      return Reflect.ownKeys(t);
    },
    getOwnPropertyDescriptor(t, prop) {
      if (tracking) {
        if (typeof prop === 'string') accessed.add(prop);
        else wholeState = true;
      }
      return Reflect.getOwnPropertyDescriptor(t, prop);
    }
  });
  let result: TSelected;
  try {
    result = selector(proxy as unknown as S);
  } finally {
    tracking = false;
  }
  // Never leak the tracking proxy to callers (e.g. `s => s`).
  if ((result as unknown) === proxy) result = state as unknown as TSelected;
  if (wholeState) accessed.add(ROOT_KEY);
  const slices = accessed.size > 0 ? Array.from(accessed) : [ROOT_KEY];
  return { result, slices };
}

function readVersions(lens: LensMeta, slices: string[]): number[] {
  const out = new Array<number>(slices.length);
  for (let i = 0; i < slices.length; i++) out[i] = sliceVersion(lens, slices[i]);
  return out;
}

function versionsMatch(a: number[], b: number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < b.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

interface Memo<S, TSelected> {
  sel: TSelected;
  state: S;
  slices: string[];
  versions: number[];
}

interface Committed<S, TSelected> {
  hasValue: boolean;
  store?: unknown;
  value?: TSelected;
  memo?: Memo<S, TSelected>;
  selector?: (state: S) => TSelected;
  sliceKey?: string;
}

function encodeSliceKey(slices: ReadonlyArray<string>): string {
  if (slices.length === 0) return '';
  let key = `${slices[0].length}:${slices[0]}`;
  for (let i = 1; i < slices.length; i++) {
    key += `|${slices[i].length}:${slices[i]}`;
  }
  return key;
}

function missingSlices(accessed: ReadonlyArray<string>, declared: ReadonlyArray<string>): string[] {
  const out: string[] = [];
  for (const key of accessed) {
    if (!declared.includes(key)) out.push(key === ROOT_KEY ? '(whole state)' : key);
  }
  return out;
}

function useSmartSelectorImpl<S = any, TSelected = any>(
  selector: (state: S) => TSelected,
  opts: UseSmartSelectorOptions<TSelected> = {}
): TSelected {
  const ctx = (opts.context ?? ReactReduxContext) as React.Context<ReactReduxContextValue<S, any> | null>;
  const rr = React.useContext(ctx);
  if (!rr) {
    throw new Error(
      '[react-lens-cache] useSmartSelector must be used under a react-redux <Provider store={store}> ' +
        '(or the custom `context` passed in options).'
    );
  }
  const { store } = rr;

  const equality: (a: TSelected, b: TSelected) => boolean = opts.shallow
    ? (defaultShallow as any)
    : (opts.equalityFn ?? Object.is);

  const rawSlices: string[] | undefined =
    opts.slice === undefined
      ? undefined
      : typeof opts.slice === 'string'
        ? [opts.slice]
        : Array.from(opts.slice as ReadonlyArray<string>);
  // An empty array has no versions to compare and would freeze the value forever: auto-track instead.
  const explicitSlices = rawSlices && rawSlices.length > 0 ? rawSlices : undefined;
  const explicitSliceKey = explicitSlices ? encodeSliceKey(explicitSlices) : undefined;
  const sliceCheck: SliceCheckMode = opts.sliceCheck ?? 'once';
  const sliceCheckedRef = React.useRef(false);

  // Last value that React actually committed. Written only in an effect (never during
  // render) and used to keep references stable when the memoized snapshot is rebuilt.
  const committedRef = React.useRef<Committed<S, TSelected>>({ hasValue: false });

  // `getSnapshot` is a pure function of (store, state, slice versions, selector, slice hint):
  // its memo lives in the closure, so renders that React discards never mutate shared refs.
  const { getSnapshot, getMemo } = React.useMemo(() => {
    const lensStore = store as unknown as StoreWithLens<S>;
    const fixedSlices = explicitSliceKey === undefined ? undefined : explicitSlices!;
    const committed = committedRef.current;
    const sameStore = committed.hasValue && committed.store === store;
    // Reuse the committed memo when store, selector & slice hint are unchanged (e.g. only a new
    // inline `equalityFn` was passed), so no recomputation happens.
    let memo: Memo<S, TSelected> | undefined =
      sameStore && committed.selector === selector && committed.sliceKey === explicitSliceKey
        ? committed.memo
        : undefined;
    const hasPrev = sameStore;
    const prevValue = committed.value as TSelected;

    const settle = (next: TSelected): TSelected => {
      if (memo) return equality(memo.sel, next) ? memo.sel : next;
      if (hasPrev) return equality(prevValue, next) ? prevValue : next;
      return next;
    };

    const snapshot = (): TSelected => {
      const state = store.getState();
      const lens = lensStore.__lens;

      if (lens) {
        if (memo && versionsMatch(memo.versions, readVersions(lens, memo.slices))) {
          return memo.sel;
        }
        let next: TSelected;
        let slices: string[];
        if (fixedSlices) {
          if (
            sliceCheck !== 'never' &&
            (sliceCheck === 'always' || !sliceCheckedRef.current) &&
            isDevEnv()
          ) {
            sliceCheckedRef.current = true;
            const tracked = evaluateAndTrackSlices<S, TSelected>(state, selector);
            next = tracked.result;
            const missing = missingSlices(tracked.slices, fixedSlices);
            if (missing.length > 0) {
              console.warn(
                `[react-lens-cache] useSmartSelector: the selector read ${missing
                  .map((k) => JSON.stringify(k))
                  .join(', ')} but \`slice\` only lists ${JSON.stringify(fixedSlices)}. ` +
                  'The component will not update when those slices change. Add them to `slice`, ' +
                  'or omit `slice` to track accessed slices automatically. ' +
                  "(Silence with `sliceCheck: 'never'`.)"
              );
            }
          } else {
            next = selector(state);
          }
          slices = fixedSlices;
        } else {
          const tracked = evaluateAndTrackSlices<S, TSelected>(state, selector);
          next = tracked.result;
          slices = tracked.slices;
        }
        const sel = settle(next);
        memo = { sel, state, slices, versions: readVersions(lens, slices) };
        return sel;
      }

      // Fallback when store does not have applyLensEnhancer installed
      if (memo && Object.is(memo.state, state)) return memo.sel;
      const sel = settle(selector(state));
      memo = { sel, state, slices: [], versions: [] };
      return sel;
    };

    return { getSnapshot: snapshot, getMemo: () => memo };
    // `explicitSlices` is intentionally represented by `explicitSliceKey` in the deps.
  }, [store, selector, explicitSliceKey, equality, sliceCheck]);

  const subscribe = React.useCallback((notify: () => void) => store.subscribe(notify), [store]);

  const value = React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  React.useEffect(() => {
    const memo = getMemo();
    committedRef.current = {
      hasValue: true,
      store,
      value,
      memo: memo && Object.is(memo.sel, value) ? memo : undefined,
      selector,
      sliceKey: explicitSliceKey
    };
  }, [store, value, getMemo, selector, explicitSliceKey]);

  return value;
}

/**
 * A `useSmartSelector` hook pre-bound to a root state type. `slice` is type-checked against the
 * top-level keys of `S`.
 */
export type TypedUseSmartSelector<S> = <TSelected>(
  selector: (state: S) => TSelected,
  opts?: UseSmartSelectorOptions<TSelected, Extract<keyof S, string>>
) => TSelected;

/**
 * Factory for creating a pre-typed useSmartSelector hook for your RootState.
 *
 * @example
 * export const useAppSmartSelector = createTypedSmartSelectorHook<RootState>();
 */
export function createTypedSmartSelectorHook<S>(): TypedUseSmartSelector<S> {
  return function useTypedSmartSelector<TSelected>(
    selector: (state: S) => TSelected,
    opts?: UseSmartSelectorOptions<TSelected, Extract<keyof S, string>>
  ): TSelected {
    return useSmartSelectorImpl<S, TSelected>(selector, opts as UseSmartSelectorOptions<TSelected>);
  };
}

export interface UseSmartSelector {
  <S = any, TSelected = any>(
    selector: (state: S) => TSelected,
    opts?: UseSmartSelectorOptions<TSelected>
  ): TSelected;
  /**
   * Returns this hook pre-typed for `RootState` (react-redux `useSelector.withTypes` parity).
   *
   * @example
   * export const useAppSmartSelector = useSmartSelector.withTypes<RootState>();
   */
  withTypes: <S>() => TypedUseSmartSelector<S>;
}

/**
 * Slice-aware replacement for react-redux `useSelector`.
 *
 * With `applyLensEnhancer()` installed, the selector only re-runs when one of the top-level
 * slices it depends on changed (given by `slice`, or tracked automatically via a Proxy).
 * Without the enhancer it behaves like `useSelector` (re-runs when the root state reference
 * changes). Uses `useSyncExternalStore`, so it is safe for React 18/19 concurrent rendering and SSR.
 *
 * @example
 * const name = useSmartSelector((s: RootState) => s.user.name, { slice: 'user' });
 */
export const useSmartSelector: UseSmartSelector = Object.assign(useSmartSelectorImpl, {
  withTypes: <S,>() => createTypedSmartSelectorHook<S>()
});
