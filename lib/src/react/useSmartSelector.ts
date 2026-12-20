import * as React from 'react';
import { ReactReduxContext, type ReactReduxContextValue } from 'react-redux';
import { ROOT_KEY, sliceVersion, type LensMeta, type StoreWithLens } from '../core/types';
import { isPlainObjectOrArray, shallowEqual as defaultShallow } from '../core/shallow';

export interface UseSmartSelectorOptions<TSelected> {
  equalityFn?: (a: TSelected, b: TSelected) => boolean;
  shallow?: boolean;
  /** Top-level slice key(s); if omitted, accessed top-level slices are inferred automatically */
  slice?: string | string[];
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

export function useSmartSelector<S = any, TSelected = any>(
  selector: (state: S) => TSelected,
  opts: UseSmartSelectorOptions<TSelected> = {}
): TSelected {
  const rr = React.useContext(ReactReduxContext as React.Context<ReactReduxContextValue<S, any>>);
  if (!rr) {
    throw new Error('[react-lens-cache] useSmartSelector must be used under react-redux <Provider>.');
  }
  const { store } = rr;

  const equality: (a: TSelected, b: TSelected) => boolean = opts.shallow
    ? (defaultShallow as any)
    : (opts.equalityFn ?? Object.is);

  const explicitSlices = opts.slice === undefined
    ? undefined
    : Array.isArray(opts.slice) ? opts.slice.slice() : [opts.slice];
  const explicitSliceKey = explicitSlices ? encodeSliceKey(explicitSlices) : undefined;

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
          next = selector(state);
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
  }, [store, selector, explicitSliceKey, equality]);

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
 * Factory for creating a pre-typed useSmartSelector hook for your RootState.
 */
export function createTypedSmartSelectorHook<S>() {
  return function useTypedSmartSelector<TSelected>(
    selector: (state: S) => TSelected,
    opts?: UseSmartSelectorOptions<TSelected>
  ): TSelected {
    return useSmartSelector<S, TSelected>(selector, opts);
  };
}
