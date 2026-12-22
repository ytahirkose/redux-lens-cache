import type { StoreWithLens } from '../core/types';

/**
 * Logs the top-level slice keys dirtied by the last dispatch (`store.__lens.lastDirty`).
 * No-op for stores without `applyLensEnhancer`.
 *
 * @example
 * store.subscribe(() => logLastDirty(store, 'app')); // "[app] dirty slices: ['chat']"
 */
export function logLastDirty(store: StoreWithLens, label = 'lens') {
  const last = store?.__lens?.lastDirty;
  if (!last) return;
  console.log(`[${label}] dirty slices:`, Array.from(last));
}
