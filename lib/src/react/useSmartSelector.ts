import * as React from 'react';
import { ReactReduxContext, type ReactReduxContextValue } from 'react-redux';
import type { StoreWithLens } from '../core/types';
import { shallowEqual as defaultShallow } from '../core/shallow';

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
  if (!state || typeof state !== 'object') {
    return { result: selector(state), slices: ['__root__'] };
  }
  const accessed = new Set<string>();
  const proxy = new Proxy(state as Record<string | symbol, unknown>, {
    get(target, prop, receiver) {
      if (typeof prop === 'string') {
        accessed.add(prop);
      }
      return Reflect.get(target, prop, receiver);
    }
  });
  const result = selector(proxy as unknown as S);
  const slices = accessed.size > 0 ? Array.from(accessed) : ['__root__'];
  return { result, slices };
}

function versionsMatch(a: number[] | undefined, b: number[]): boolean {
  if (!a || a.length !== b.length) return false;
  for (let i = 0; i < b.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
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
  const lensStore = store as unknown as StoreWithLens<S>;

  const equality: (a: TSelected, b: TSelected) => boolean = opts.shallow
    ? (defaultShallow as any)
    : (opts.equalityFn ?? Object.is);

  const explicitSliceKey = Array.isArray(opts.slice)
    ? opts.slice.join('\0')
    : opts.slice;

  const trackedSlicesRef = React.useRef<{ key: string | undefined; slices: string[] }>({
    key: undefined,
    slices: []
  });

  if (explicitSliceKey !== undefined) {
    if (trackedSlicesRef.current.key !== explicitSliceKey) {
      trackedSlicesRef.current = {
        key: explicitSliceKey,
        slices: Array.isArray(opts.slice) ? opts.slice : [opts.slice!]
      };
    }
  } else if (trackedSlicesRef.current.key !== undefined) {
    trackedSlicesRef.current = {
      key: undefined,
      slices: []
    };
  }

  const lastRef = React.useRef<{
    hasValue: boolean;
    sel?: TSelected;
    versions?: number[];
    state?: S;
    selector?: (state: S) => TSelected;
    sliceKey?: string;
  }>({
    hasValue: false
  });

  const getSnapshot = React.useCallback(() => {
    const state = store.getState();
    const lens = lensStore.__lens;
    const selectorChanged = lastRef.current.selector !== selector;

    if (lens) {
      const needsDynamicTrack =
        explicitSliceKey === undefined && trackedSlicesRef.current.slices.length === 0;
      const sliceKeys = trackedSlicesRef.current.slices;
      let currentVersions = sliceKeys.map((k) => lens.sliceVersions.get(k) ?? 0);

      if (
        lastRef.current.hasValue &&
        !needsDynamicTrack &&
        !selectorChanged &&
        lastRef.current.sliceKey === explicitSliceKey &&
        versionsMatch(lastRef.current.versions, currentVersions)
      ) {
        return lastRef.current.sel as TSelected;
      }

      let nextSel: TSelected;
      if (explicitSliceKey === undefined) {
        const tracked = evaluateAndTrackSlices<S, TSelected>(state, selector);
        nextSel = tracked.result;
        trackedSlicesRef.current = {
          key: undefined,
          slices: tracked.slices
        };
        currentVersions = tracked.slices.map((k) => lens.sliceVersions.get(k) ?? 0);
      } else {
        nextSel = selector(state);
      }

      if (lastRef.current.hasValue && equality(lastRef.current.sel as TSelected, nextSel)) {
        lastRef.current.versions = currentVersions;
        lastRef.current.state = state;
        lastRef.current.selector = selector;
        lastRef.current.sliceKey = explicitSliceKey;
        return lastRef.current.sel as TSelected;
      }

      lastRef.current = {
        hasValue: true,
        sel: nextSel,
        versions: currentVersions,
        state,
        selector,
        sliceKey: explicitSliceKey
      };
      return nextSel;
    }

    // Fallback when store does not have applyLensEnhancer installed
    if (lastRef.current.hasValue && !selectorChanged && Object.is(lastRef.current.state, state)) {
      return lastRef.current.sel as TSelected;
    }

    const nextSel = selector(state);
    if (lastRef.current.hasValue && equality(lastRef.current.sel as TSelected, nextSel)) {
      lastRef.current.state = state;
      lastRef.current.selector = selector;
      return lastRef.current.sel as TSelected;
    }

    lastRef.current = {
      hasValue: true,
      sel: nextSel,
      state,
      selector
    };
    return nextSel;
  }, [store, selector, equality, lensStore, explicitSliceKey]);

  const subscribe = React.useCallback((notify: () => void) => store.subscribe(notify), [store]);

  return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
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
