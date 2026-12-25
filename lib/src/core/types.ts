import type { Store } from 'redux';

export type SliceKey = string;

/**
 * Catch-all version key bumped whenever a top-level key that is NOT part of the
 * `applyLensEnhancer({ paths })` whitelist changes. Selectors that read a
 * non-whitelisted slice depend on this version instead of a per-slice version.
 */
export const OTHER_SLICES_KEY = '__other__';

/** Version key bumped on every state change (and `replaceReducer`). */
export const ROOT_KEY = '__root__';

export interface LensMeta {
  version: number;                    // global version
  sliceVersions: Map<SliceKey, number>; // per top-level slice version
  lastDirty: Set<SliceKey>;             // slices changed on last dispatch (debug)
  /** Whitelisted top-level keys (from `applyLensEnhancer({ paths })`); undefined when every key is tracked. */
  paths?: ReadonlySet<SliceKey>;
}

export interface InternalLensMetrics {
  totalDispatches: number;
  noopDispatches: number;
  sliceDirtyCounts: Map<SliceKey, number>;
  /** State the slice versions currently describe. */
  trackedState?: unknown;
}

/**
 * WeakMap keyed by `LensMeta` so dispatch metrics are garbage-collected automatically
 * with the store and remain decoupled from `LensMeta`.
 */
export const lensMetricsRegistry = new WeakMap<LensMeta, InternalLensMetrics>();

export type StoreWithLens<S = any, A extends import('redux').Action = import('redux').Action> = Store<S, A> & {
  __lens?: LensMeta;
};

/**
 * Resolves the version-map key a selector reading `slice` must depend on.
 * Non-whitelisted slices share the `__other__` catch-all version.
 */
export function versionKeyFor(meta: LensMeta, slice: SliceKey): SliceKey {
  if (meta.paths && slice !== ROOT_KEY && !meta.paths.has(slice)) {
    return OTHER_SLICES_KEY;
  }
  return slice;
}

export function sliceVersion(meta: LensMeta, slice: SliceKey): number {
  return meta.sliceVersions.get(versionKeyFor(meta, slice)) ?? 0;
}
