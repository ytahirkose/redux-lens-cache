import type { StoreWithLens } from '../core/types';

export function logLastDirty(store: StoreWithLens, label = 'lens') {
  const last = store?.__lens?.lastDirty;
  if (!last) return;
  console.log(`[${label}] dirty slices:`, Array.from(last));
}
