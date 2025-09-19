import type { Store } from 'redux';

export type SliceKey = string;

export interface LensMeta {
  version: number;                    // global version
  sliceVersions: Map<SliceKey, number>; // per top-level slice version
  lastDirty: Set<SliceKey>;             // slices changed on last dispatch (debug)
}

export type StoreWithLens<S = any, A extends import('redux').Action = import('redux').Action> = Store<S, A> & {
  __lens?: LensMeta;
};
