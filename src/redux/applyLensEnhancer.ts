import type { AnyAction, StoreEnhancer, StoreEnhancerStoreCreator } from 'redux';
import { diffTopLevel } from '../core/shallow';
import type { LensMeta, StoreWithLens } from '../core/types';

export interface LensEnhancerOptions {
  // Future: allow path-based lensing. For PoC we track only top-level keys.
  paths?: string[];
}

export function applyLensEnhancer(_opts: LensEnhancerOptions = {}): StoreEnhancer {
  return (createStore: StoreEnhancerStoreCreator) =>
    (reducer, preloadedState) => {
      const store = createStore(reducer, preloadedState) as StoreWithLens;
      const meta: LensMeta = {
        version: 0,
        sliceVersions: new Map<string, number>(),
        lastDirty: new Set<string>(),
      };
      store.__lens = meta;

      const baseDispatch = store.dispatch;
      store.dispatch = ((action: AnyAction) => {
        const prev = store.getState();
        const result = baseDispatch(action);
        const next = store.getState();

        meta.version++;
        const dirty = diffTopLevel(prev, next);
        meta.lastDirty = new Set(dirty);
        for (const k of dirty) {
          meta.sliceVersions.set(k, (meta.sliceVersions.get(k) ?? 0) + 1);
        }
        if (dirty.length === 0) {
          meta.sliceVersions.set('__root__', (meta.sliceVersions.get('__root__') ?? 0) + 1);
        }
        return result;
      }) as any;

      return store;
    };
}

export { applyLensEnhancer as applyRTKLensEnhancer };
