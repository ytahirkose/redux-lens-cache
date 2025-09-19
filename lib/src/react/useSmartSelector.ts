import * as React from 'react';
import { ReactReduxContext, ReactReduxContextValue } from 'react-redux';
import type { StoreWithLens } from '../core/types';
import { shallowEqual as defaultShallow } from '../core/shallow';

export interface UseSmartSelectorOptions<TSelected> {
  equalityFn?: (a: TSelected, b: TSelected) => boolean;
  shallow?: boolean;
  slice?: string; // top-level slice hint; if missing, dev tries to infer
}

function inferSliceDev<S>(state: S, selector: (s: S) => any): string | undefined {
  if (process.env.NODE_ENV === 'production') return undefined;
  let firstKey: string | undefined;
  const handler: ProxyHandler<any> = {
    get(target, prop, receiver) {
      if (firstKey === undefined && typeof prop === 'string') firstKey = prop;
      return Reflect.get(target, prop, receiver);
    }
  };
  if (state && typeof state === 'object') {
    try {
      const proxy = new Proxy(state as any, handler);
      selector(proxy);
      return firstKey;
    } catch { return undefined; }
  }
  return undefined;
}

export function useSmartSelector<S, TSelected>(
  selector: (state: S) => TSelected,
  opts: UseSmartSelectorOptions<TSelected> = {}
): TSelected {
  const rr = React.useContext(ReactReduxContext as React.Context<ReactReduxContextValue<S, any>>);
  if (!rr) throw new Error('[react-lens-cache] useSmartSelector must be used under react-redux <Provider>.');
  const { store } = rr;
  const lensStore = store as unknown as StoreWithLens;

  const equality: (a: TSelected, b: TSelected) => boolean =
    opts.shallow ? (defaultShallow as any) : (opts.equalityFn ?? Object.is);

  const inferred = React.useMemo(
    () => opts.slice ?? inferSliceDev<S>(store.getState(), selector),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [opts.slice]
  );

  const lastRef = React.useRef<{ sel?: TSelected; sliceVersion?: number }>({});

  const getSnapshot = React.useCallback(() => {
    const state = store.getState();
    const sliceKey = inferred ?? '__root__';
    const currentSliceVersion = lensStore.__lens?.sliceVersions.get(sliceKey) ?? 0;

    if (lastRef.current.sliceVersion === currentSliceVersion && 'sel' in lastRef.current) {
      return lastRef.current.sel as TSelected;
    }

    const nextSel = selector(state);
    const prevSel = lastRef.current.sel as TSelected | undefined;

    if (prevSel !== undefined && equality(prevSel, nextSel)) {
      lastRef.current.sliceVersion = currentSliceVersion;
      return prevSel;
    }

    lastRef.current.sel = nextSel;
    lastRef.current.sliceVersion = currentSliceVersion;
    return nextSel;
  }, [store, selector, equality, lensStore, inferred]);

  const subscribe = React.useCallback((notify: () => void) => store.subscribe(notify), [store]);
  const getServerSnapshot = getSnapshot;

  return (React as any).useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
