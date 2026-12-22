import { lensMetricsRegistry, type SliceKey, type StoreWithLens } from '../core/types';

export interface LensMetrics {
  /** Global version bumped on every state-changing dispatch (and `replaceReducer`). */
  version: number;
  /** Total number of dispatches processed after store initialization. */
  totalDispatches: number;
  /** Number of dispatches where the reducer returned the exact same state reference (`Object.is`). */
  noopDispatches: number;
  /** Defensive snapshot mapping each dirtied top-level slice key to its dirty count. */
  sliceDirtyCounts: Record<SliceKey, number>;
  /** Defensive snapshot of the slice keys dirtied by the most recent dispatch. */
  lastDirty: SliceKey[];
}

/**
 * Returns a defensive snapshot of dispatch and slice-dirty telemetry for a store.
 * Returns a zeroed snapshot gracefully if the store does not have `applyLensEnhancer` installed.
 */
export function getLensMetrics(store: StoreWithLens | null | undefined): LensMetrics {
  const meta = store?.__lens;
  if (!meta) {
    return {
      version: 0,
      totalDispatches: 0,
      noopDispatches: 0,
      sliceDirtyCounts: {},
      lastDirty: []
    };
  }

  const metrics = lensMetricsRegistry.get(meta);
  const sliceDirtyCounts: Record<SliceKey, number> = {};
  if (metrics) {
    for (const [key, count] of metrics.sliceDirtyCounts) {
      Object.defineProperty(sliceDirtyCounts, key, {
        value: count,
        enumerable: true,
        writable: true,
        configurable: true
      });
    }
  }

  return {
    version: meta.version,
    totalDispatches: metrics?.totalDispatches ?? 0,
    noopDispatches: metrics?.noopDispatches ?? 0,
    sliceDirtyCounts,
    lastDirty: Array.from(meta.lastDirty)
  };
}

/**
 * Resets the dispatch counters reported by `getLensMetrics` (`totalDispatches`,
 * `noopDispatches`, `sliceDirtyCounts`) to zero, e.g. between benchmark runs or tests.
 * Slice versions, `version` and `lastDirty` are not touched, so caches stay valid.
 * No-op for stores without `applyLensEnhancer`.
 *
 * @example
 * resetLensMetrics(store);
 * runScenario();
 * console.table(getLensMetrics(store).sliceDirtyCounts);
 */
export function resetLensMetrics(store: StoreWithLens | null | undefined): void {
  const meta = store?.__lens;
  if (!meta) return;
  const metrics = lensMetricsRegistry.get(meta);
  if (!metrics) return;
  metrics.totalDispatches = 0;
  metrics.noopDispatches = 0;
  metrics.sliceDirtyCounts.clear();
}
