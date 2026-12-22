import type { Action, Reducer, StoreEnhancer, StoreEnhancerStoreCreator } from 'redux';
import { diffTopLevel, isObjectLike } from '../core/shallow';
import {
  OTHER_SLICES_KEY,
  ROOT_KEY,
  lensMetricsRegistry,
  type InternalLensMetrics,
  type LensMeta,
  type StoreWithLens
} from '../core/types';

export interface LensEnhancerOptions {
  /**
   * Optional whitelist of top-level state keys to track with their own version.
   * Changes to any other top-level key bump a shared `__other__` catch-all version,
   * so selectors reading non-whitelisted keys still update (they just cannot
   * distinguish between different non-whitelisted slices).
   */
  paths?: string[];
}

const hasOwn = Object.prototype.hasOwnProperty;

/**
 * Increments `key`'s version. `floor` is used as the starting value for a key that has no entry:
 * `0` (so the first version is `1`) until a removed key has been pruned, then the global version.
 * A slice version never exceeds `meta.version` (each bump goes with a global bump), so a key that
 * was pruned and comes back can never repeat a version a cached selector has already seen.
 */
function bump(meta: LensMeta, key: string, floor = 0): void {
  const current = meta.sliceVersions.get(key);
  meta.sliceVersions.set(key, current === undefined ? Math.max(floor, 0) + 1 : current + 1);
}

function otherKeysChanged(prev: unknown, next: unknown, paths: ReadonlySet<string>): boolean {
  if (!isObjectLike(prev) || !isObjectLike(next)) return true;
  const nextKeys = Object.keys(next);
  for (let i = 0; i < nextKeys.length; i++) {
    const k = nextKeys[i];
    if (paths.has(k)) continue;
    if (!hasOwn.call(prev, k) || !Object.is(prev[k], next[k])) return true;
  }
  const prevKeys = Object.keys(prev);
  for (let i = 0; i < prevKeys.length; i++) {
    const k = prevKeys[i];
    if (paths.has(k)) continue;
    if (!hasOwn.call(next, k)) return true;
  }
  return false;
}

/**
 * Redux store enhancer that records per-top-level-slice versions synchronously during reduction
 * (before subscribers are notified) and attaches them as `store.__lens`. `useSmartSelector` uses
 * these versions to skip selectors whose slices did not change. Also exported as
 * `applyRTKLensEnhancer`.
 *
 * @example
 * // Redux Toolkit
 * const store = configureStore({
 *   reducer: { user, chat },
 *   enhancers: (getDefault) => getDefault().concat(applyRTKLensEnhancer())
 * });
 * // Plain Redux
 * const store = createStore(rootReducer, applyLensEnhancer({ paths: ['user', 'chat'] }));
 */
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
      const metrics: InternalLensMetrics = {
        totalDispatches: 0,
        noopDispatches: 0,
        sliceDirtyCounts: new Map<string, number>()
      };
      lensMetricsRegistry.set(meta, metrics);

      let ready = false;
      // Set once a removed top-level key has been pruned (see `bump`).
      let pruned = false;

      const wrapReducer = <P>(targetReducer: Reducer<S, A, P>): Reducer<S, A, P> => {
        return (state: S | P | undefined, action: A): S => {
          const nextState = targetReducer(state, action);
          if (!ready) return nextState;
          metrics.totalDispatches++;
          // Update slice versions synchronously during reduction BEFORE Redux notifies subscribers
          if (!Object.is(nextState, state)) {
            meta.version++;
            const dirty = diffTopLevel(state, nextState, pathList);
            if (paths && otherKeysChanged(state, nextState, paths)) {
              dirty.push(OTHER_SLICES_KEY);
            }
            meta.lastDirty = new Set(dirty);
            const floor = pruned ? meta.version - 1 : 0;
            for (const k of dirty) {
              if (k !== ROOT_KEY && k !== OTHER_SLICES_KEY && isObjectLike(nextState) && !hasOwn.call(nextState, k)) {
                // The key left the state: forget it so stores with dynamic top-level keys do not
                // grow forever. Readers of a missing key see version 0, which differs from every
                // version recorded while it existed.
                meta.sliceVersions.delete(k);
                metrics.sliceDirtyCounts.delete(k);
                pruned = true;
                continue;
              }
              bump(meta, k, floor);
              metrics.sliceDirtyCounts.set(k, (metrics.sliceDirtyCounts.get(k) ?? 0) + 1);
            }
            if (!meta.lastDirty.has(ROOT_KEY)) bump(meta, ROOT_KEY);
          } else {
            metrics.noopDispatches++;
            if (meta.lastDirty.size > 0) {
              // A no-op dispatch dirtied nothing; do not keep reporting the previous dispatch.
              meta.lastDirty = new Set();
            }
          }
          return nextState;
        };
      };

      const store = createStore(wrapReducer(reducer), preloadedState) as StoreWithLens<S, A>;
      ready = true;
      store.__lens = meta;

      const baseReplaceReducer = store.replaceReducer;
      store.replaceReducer = (nextReducer: Reducer<S, A, S>) => {
        const versionBefore = meta.version;
        const result = baseReplaceReducer(wrapReducer(nextReducer));
        if (meta.version === versionBefore) {
          meta.version++;
          bump(meta, ROOT_KEY);
          if (paths) bump(meta, OTHER_SLICES_KEY);
        } else if (paths && !meta.lastDirty.has(OTHER_SLICES_KEY)) {
          bump(meta, OTHER_SLICES_KEY);
        }
        return result;
      };

      return store;
    };

  return enhancer as unknown as StoreEnhancer;
}

export { applyLensEnhancer as applyRTKLensEnhancer };
