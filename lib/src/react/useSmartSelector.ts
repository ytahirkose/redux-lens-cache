import * as React from 'react';
import { ReactReduxContext, type ReactReduxContextValue } from 'react-redux';
import { ROOT_KEY, lensMetricsRegistry, sliceVersion, type LensMeta, type StoreWithLens } from '../core/types';
import { isPlainObjectOrArray, shallowEqual as defaultShallow } from '../core/shallow';
import { isDevEnv } from '../core/env';
import { TROUBLESHOOTING_URL, describeFn } from '../core/docs';

/**
 * Dev-mode slice-hint check frequency:
 * - `'once'` (default): on the first computation of each hook instance, verify that the
 *   selector only reads the slices listed in `slice` and `console.warn` otherwise.
 * - `'always'`: verify on every recomputation.
 * - `'never'`: disable the check.
 * The check never runs in production builds (`process.env.NODE_ENV === 'production'`).
 */
export type SliceCheckMode = 'once' | 'always' | 'never';

/**
 * Dev-mode selector stability check frequency (react-redux `stabilityCheck` parity):
 * - `'never'` (default): disabled.
 * - `'once'`: on the first computation of each hook instance, call the selector a second time
 *   with the same state and `console.warn` if the two results are not equal (by `equalityFn` /
 *   `shallow`). A selector that returns a new object/array on every call re-renders on every
 *   relevant dispatch; memoize it (e.g. `createProxySelector`, `createSmartSelector`).
 * - `'always'`: check on every recomputation.
 * Never runs in production builds.
 */
export type StabilityCheckMode = 'once' | 'always' | 'never';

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
   * Opt-in dev-only check that the selector returns an equal result when called twice with the
   * same state (default `'never'`). See {@link StabilityCheckMode}.
   */
  stabilityCheck?: StabilityCheckMode;
  /**
   * Custom React context passed to react-redux `<Provider context={...}>`
   * (default: react-redux's `ReactReduxContext`).
   */
  context?: React.Context<ReactReduxContextValue<any, any> | null>;
}

/** Larger plain-object/array results are almost always state sub-trees; they are not scanned. */
const MAX_UNWRAP_SCAN_KEYS = 64;

/**
 * Replaces the top-level tracking proxy with the real state when it is the result itself or a
 * direct element/own value of a plain array/object result (one level, copy-on-write).
 * Non-extensible results (frozen Immer/RTK state, `Object.freeze`d values) are skipped in O(1):
 * an object created by the selector to hold the proxy is extensible.
 */
function unwrapRootProxy<T>(result: T, proxy: object, state: unknown): T {
  if ((result as unknown) === proxy) return state as T;
  if (!isPlainObjectOrArray(result) || !Object.isExtensible(result)) return result;
  if (Array.isArray(result)) {
    if (result.length > MAX_UNWRAP_SCAN_KEYS || result.indexOf(proxy) === -1) return result;
    return result.map((v) => (v === proxy ? state : v)) as unknown as T;
  }
  const obj = result as Record<string, unknown>;
  const keys = Object.keys(obj);
  if (keys.length > MAX_UNWRAP_SCAN_KEYS) return result;
  let descs: PropertyDescriptorMap | undefined;
  for (let i = 0; i < keys.length; i++) {
    const desc = Object.getOwnPropertyDescriptor(obj, keys[i]);
    if (!desc || !('value' in desc) || desc.value !== proxy) continue;
    if (!descs) descs = Object.getOwnPropertyDescriptors(obj);
    descs[keys[i]] = { ...desc, value: state };
  }
  if (!descs) return result;
  try {
    // Built from descriptors, so non-writable / non-configurable properties are copied as-is.
    return Object.create(Object.getPrototypeOf(obj), descs) as T;
  } catch {
    return result;
  }
}

interface Reads {
  slices: string[];
  /** Depends on the whole state. Can become `true` later, see `track` in `evaluateAndTrackSlices`. */
  wholeState: boolean;
}

function evaluateAndTrackSlices<S, TSelected>(
  state: S,
  selector: (s: S) => TSelected
): { result: TSelected; reads: Reads } {
  if (!isPlainObjectOrArray(state)) {
    return { result: selector(state), reads: { slices: [ROOT_KEY], wholeState: true } };
  }
  const accessed = new Set<string>();
  const reads: Reads = { slices: [], wholeState: false };
  let tracking = true;
  // A read after the selector returned means the proxy left it (nested in the result, or in a
  // closure). Any slice may be read that way, so the value then depends on the whole state.
  const track = (prop: string | symbol): void => {
    if (tracking && typeof prop === 'string') accessed.add(prop);
    else reads.wholeState = true;
  };
  const target = state as Record<string | symbol, unknown>;
  const proxy = new Proxy(target, {
    get(t, prop, receiver) {
      if (tracking && typeof prop === 'string') accessed.add(prop);
      else reads.wholeState = true;
      return Reflect.get(t, prop, receiver);
    },
    has(t, prop) {
      track(prop);
      return Reflect.has(t, prop);
    },
    ownKeys(t) {
      // Enumerating keys (Object.keys, spread, for..in) depends on the whole state shape.
      reads.wholeState = true;
      return Reflect.ownKeys(t);
    },
    getOwnPropertyDescriptor(t, prop) {
      track(prop);
      return Reflect.getOwnPropertyDescriptor(t, prop);
    }
  });
  let result: TSelected;
  try {
    result = selector(proxy as unknown as S);
  } finally {
    tracking = false;
  }
  // Never leak the tracking proxy to callers (e.g. `s => s`, `s => [s]`, `s => ({ root: s })`).
  const unwrapped = unwrapRootProxy(result, proxy, state);
  // The state itself is (part of) the result: every slice matters, not only those that were read.
  if (!Object.is(unwrapped, result) || accessed.size === 0) reads.wholeState = true;
  reads.slices = Array.from(accessed);
  if (reads.wholeState) reads.slices.push(ROOT_KEY);
  return { result: unwrapped, reads };
}

function readVersions(lens: LensMeta, slices: string[]): number[] {
  const out = new Array<number>(slices.length);
  for (let i = 0; i < slices.length; i++) out[i] = sliceVersion(lens, slices[i]);
  return out;
}

function isCurrent({ reads, versions, rootVersion }: NonNullable<Memo<any, any>['lens']>, lens: LensMeta): boolean {
  if (reads.wholeState) return rootVersion === sliceVersion(lens, ROOT_KEY);
  for (let i = 0; i < versions.length; i++) {
    if (versions[i] !== sliceVersion(lens, reads.slices[i])) return false;
  }
  return true;
}

interface Memo<S, TSelected> {
  sel: TSelected;
  state: S;
  /** Slice versions `sel` was computed from; absent when it is only valid for this exact `state`. */
  lens?: { reads: Reads; versions: number[]; rootVersion: number };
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
        `(or the custom \`context\` passed in options). See ${TROUBLESHOOTING_URL}`
    );
  }
  const { store } = rr;
  // react-redux >= 8 exposes `<Provider serverState>` as `getServerState` on the context value.
  const getServerState = (rr as { getServerState?: () => S }).getServerState;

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
  const stabilityCheck: StabilityCheckMode = opts.stabilityCheck ?? 'never';
  const stabilityCheckedRef = React.useRef(false);

  // Last value that React actually committed. Written only in an effect (never during
  // render) and used to keep references stable when the memoized snapshot is rebuilt.
  const committedRef = React.useRef<Committed<S, TSelected>>({ hasValue: false });

  // `getSnapshot` is a pure function of (store, state, slice versions, selector, slice hint):
  // its memo lives in the closure, so renders that React discards never mutate shared refs.
  const { getSnapshot, getServerSnapshot, getMemo } = React.useMemo(() => {
    const lens = (store as unknown as StoreWithLens<S>).__lens;
    // `undefined` when the enhancer comes from another copy of this package.
    const tracker = lens && lensMetricsRegistry.get(lens);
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

    const checkStability = (state: S, first: TSelected): void => {
      if (
        stabilityCheck === 'never' ||
        (stabilityCheck === 'once' && stabilityCheckedRef.current) ||
        !isDevEnv()
      ) {
        return;
      }
      stabilityCheckedRef.current = true;
      const second = selector(state);
      if (!equality(first, second)) {
        console.warn(
          `[react-lens-cache] useSmartSelector${describeFn(selector)}: the selector returned a ` +
            'different result when called twice with the same state, so the component re-renders ' +
            'whenever its slices change even if nothing it shows changed. Memoize the result ' +
            '(createProxySelector / createSmartSelector) or pass `shallow: true` / `equalityFn`. ' +
            `(Silence with \`stabilityCheck: 'never'\`.) See ${TROUBLESHOOTING_URL}`
        );
      }
    };

    // Server/hydration snapshot memo. Declared before `settle` so the first client snapshot after
    // hydration reuses the hydrated value when `equalityFn`/`shallow` says it is equal
    // (react-redux `useSelector` parity: no extra post-hydration render).
    let serverMemo: { state: S; sel: TSelected } | undefined;

    const settle = (next: TSelected): TSelected => {
      if (memo) return equality(memo.sel, next) ? memo.sel : next;
      if (hasPrev) return equality(prevValue, next) ? prevValue : next;
      if (serverMemo && equality(serverMemo.sel, next)) return serverMemo.sel;
      return next;
    };

    const snapshot = (): TSelected => {
      const state = store.getState();
      // The versions say nothing about `state` when an enhancer around `applyLensEnhancer` maps
      // `getState()` to something else than the inner store holds.
      if (lens && (!tracker || Object.is(tracker.trackedState, state))) {
        if (memo?.lens && isCurrent(memo.lens, lens)) return memo.sel;
        let next: TSelected;
        let reads: Reads;
        if (fixedSlices) {
          if (
            sliceCheck !== 'never' &&
            (sliceCheck === 'always' || !sliceCheckedRef.current) &&
            isDevEnv()
          ) {
            sliceCheckedRef.current = true;
            const tracked = evaluateAndTrackSlices<S, TSelected>(state, selector);
            next = tracked.result;
            const missing = missingSlices(tracked.reads.slices, fixedSlices);
            if (missing.length > 0) {
              console.warn(
                `[react-lens-cache] useSmartSelector${describeFn(selector)}: the selector read ${missing
                  .map((k) => JSON.stringify(k))
                  .join(', ')} but \`slice\` only lists ${JSON.stringify(fixedSlices)}. ` +
                  'The component will not update when those slices change. Add them to `slice`, ' +
                  'or omit `slice` to track accessed slices automatically. ' +
                  "(Silence with `sliceCheck: 'never'`.) " +
                  `See ${TROUBLESHOOTING_URL}`
              );
            }
          } else {
            next = selector(state);
          }
          reads = { slices: fixedSlices, wholeState: false };
        } else {
          const tracked = evaluateAndTrackSlices<S, TSelected>(state, selector);
          next = tracked.result;
          reads = tracked.reads;
        }
        checkStability(state, next);
        const sel = settle(next);
        memo = {
          sel,
          state,
          lens: { reads, versions: readVersions(lens, reads.slices), rootVersion: sliceVersion(lens, ROOT_KEY) }
        };
        return sel;
      }

      // Without (usable) versions, cache by state reference like `useSelector`.
      if (memo && Object.is(memo.state, state)) return memo.sel;
      const next = selector(state);
      checkStability(state, next);
      const sel = settle(next);
      memo = { sel, state };
      return sel;
    };

    // Server/hydration snapshot: `<Provider serverState>` when given (react-redux parity),
    // otherwise the live store state. Memoized on the server state reference.
    const serverSnapshot = getServerState
      ? (): TSelected => {
          const serverState = getServerState();
          if (serverMemo && Object.is(serverMemo.state, serverState)) return serverMemo.sel;
          const next = selector(serverState);
          const sel = serverMemo && equality(serverMemo.sel, next) ? serverMemo.sel : next;
          serverMemo = { state: serverState, sel };
          return sel;
        }
      : snapshot;

    return { getSnapshot: snapshot, getServerSnapshot: serverSnapshot, getMemo: () => memo };
    // `explicitSlices` is intentionally represented by `explicitSliceKey` in the deps.
  }, [store, getServerState, selector, explicitSliceKey, equality, sliceCheck, stabilityCheck]);

  const subscribe = React.useCallback((notify: () => void) => store.subscribe(notify), [store]);

  const value = React.useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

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
