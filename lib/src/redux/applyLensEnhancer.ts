import type { Action, Reducer, StoreEnhancer, StoreEnhancerStoreCreator } from 'redux';
import { diffTopLevel, isObjectLike } from '../core/shallow';
import { OTHER_SLICES_KEY, ROOT_KEY, type LensMeta, type StoreWithLens } from '../core/types';

export interface LensEnhancerOptions {
  /**
   * Optional whitelist of top-level state keys to track with their own version.
   * Changes to any other top-level key bump a shared `__other__` catch-all version,
   * so selectors reading non-whitelisted keys still update (they just cannot
   * distinguish between different non-whitelisted slices).
   */
  paths?: string[];
}

function bump(meta: LensMeta, key: string): void {
  meta.sliceVersions.set(key, (meta.sliceVersions.get(key) ?? 0) + 1);
}

function otherKeysChanged(prev: unknown, next: unknown, paths: ReadonlySet<string>): boolean {
  if (!isObjectLike(prev) || !isObjectLike(next)) return true;
  for (const k in next) {
    if (!paths.has(k) && !Object.is(prev[k], next[k])) return true;
  }
  for (const k in prev) {
    if (!paths.has(k) && !(k in next)) return true;
  }
  return false;
}

export function applyLensEnhancer(opts: LensEnhancerOptions = {}): StoreEnhancer {
  const paths = opts.paths && opts.paths.length > 0 ? new Set(opts.paths) : undefined;
  const pathList = paths ? Array.from(paths) : undefined;

  const enhancer =
    (createStore: StoreEnhancerStoreCreator) =>
    <S, A extends Action, PreloadedState = S>(
      reducer: Reducer<S, A, PreloadedState>,
      preloadedState?: PreloadedState
    ) => {
      const meta: LensMeta = {
        version: 0,
        sliceVersions: new Map<string, number>(),
        lastDirty: new Set<string>(),
        paths
      };

      const wrapReducer = <P>(targetReducer: Reducer<S, A, P>): Reducer<S, A, P> => {
        return (state: S | P | undefined, action: A): S => {
          const nextState = targetReducer(state, action);
          if (state === undefined) return nextState;
          // Update slice versions synchronously during reduction BEFORE Redux notifies subscribers
          if (!Object.is(nextState, state)) {
            meta.version++;
            const dirty = diffTopLevel(state, nextState, pathList);
            if (paths && otherKeysChanged(state, nextState, paths)) {
              dirty.push(OTHER_SLICES_KEY);
            }
            meta.lastDirty = new Set(dirty);
            for (const k of dirty) bump(meta, k);
            if (!meta.lastDirty.has(ROOT_KEY)) bump(meta, ROOT_KEY);
          } else if (meta.lastDirty.size > 0) {
            // A no-op dispatch dirtied nothing; do not keep reporting the previous dispatch.
            meta.lastDirty = new Set();
          }
          return nextState;
        };
      };

      const store = createStore(wrapReducer(reducer), preloadedState) as StoreWithLens<S, A>;
      store.__lens = meta;

      const baseReplaceReducer = store.replaceReducer;
      store.replaceReducer = (nextReducer: Reducer<S, A, S>) => {
        meta.version++;
        bump(meta, ROOT_KEY);
        if (paths) bump(meta, OTHER_SLICES_KEY);
        return baseReplaceReducer(wrapReducer(nextReducer));
      };

      return store;
    };

  return enhancer as unknown as StoreEnhancer;
}

export { applyLensEnhancer as applyRTKLensEnhancer };
