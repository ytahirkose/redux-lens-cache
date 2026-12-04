import type { Action, Reducer, StoreEnhancer, StoreEnhancerStoreCreator } from 'redux';
import { diffTopLevel } from '../core/shallow';
import type { LensMeta, StoreWithLens } from '../core/types';

export interface LensEnhancerOptions {
  /** Optional whitelist of top-level state keys to track */
  paths?: string[];
}

export function applyLensEnhancer(opts: LensEnhancerOptions = {}): StoreEnhancer {
  const enhancer =
    (createStore: StoreEnhancerStoreCreator) =>
    <S, A extends Action, PreloadedState = S>(
      reducer: Reducer<S, A, PreloadedState>,
      preloadedState?: PreloadedState
    ) => {
      const meta: LensMeta = {
        version: 0,
        sliceVersions: new Map<string, number>(),
        lastDirty: new Set<string>()
      };

      const wrapReducer = <P>(targetReducer: Reducer<S, A, P>): Reducer<S, A, P> => {
        return (state: S | P | undefined, action: A): S => {
          const nextState = targetReducer(state, action);
          // Update slice versions synchronously during reduction BEFORE Redux notifies subscribers
          if (state !== undefined && !Object.is(nextState, state)) {
            meta.version++;
            const dirty = diffTopLevel(state, nextState, opts.paths);
            meta.lastDirty = new Set(dirty);
            for (const k of dirty) {
              meta.sliceVersions.set(k, (meta.sliceVersions.get(k) ?? 0) + 1);
            }
            meta.sliceVersions.set('__root__', (meta.sliceVersions.get('__root__') ?? 0) + 1);
          }
          return nextState;
        };
      };

      const store = createStore(wrapReducer(reducer), preloadedState) as StoreWithLens<S, A>;
      store.__lens = meta;

      const baseReplaceReducer = store.replaceReducer;
      store.replaceReducer = (nextReducer: Reducer<S, A, S>) => {
        meta.version++;
        meta.sliceVersions.set('__root__', (meta.sliceVersions.get('__root__') ?? 0) + 1);
        return baseReplaceReducer(wrapReducer(nextReducer));
      };

      return store;
    };

  return enhancer as unknown as StoreEnhancer;
}

export { applyLensEnhancer as applyRTKLensEnhancer };
