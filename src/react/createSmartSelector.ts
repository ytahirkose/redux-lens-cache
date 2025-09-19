import { LRU } from '../core/lru';

export interface SmartSelectorOptions<K = any> {
  key?: (...args: any[]) => K;
  cacheSize?: number;
}

export function createSmartSelector<Args extends any[], R>(
  projector: (...args: Args) => R,
  opts: SmartSelectorOptions = {}
): (...args: Args) => R {
  const cache = new LRU<any, R>(opts.cacheSize ?? 200);
  const keyFn = opts.key ?? ((...args: any[]) => JSON.stringify(args));
  return (...args: Args) => {
    const k = keyFn(...args);
    const hit = cache.get(k);
    if (hit !== undefined) return hit;
    const res = projector(...args);
    cache.set(k, res);
    return res;
  };
}
