import { LRU } from '../core/lru';

export interface SmartSelectorOptions<K = any, R = any> {
  key?: (...args: any[]) => K;
  cacheSize?: number;
  /** Optional time-to-live (ms) after which cached entries expire */
  ttl?: number;
  /** Optional callback invoked when an entry is evicted due to cacheSize capacity */
  onEvict?: (key: K, value: R) => void;
}

export interface SmartSelectorStats {
  hits: number;
  misses: number;
  size: number;
}

export interface SmartSelectorFunction<Args extends any[], R> {
  (...args: Args): R;
  clearCache: () => void;
  readonly cacheSize: number;
  getStats: () => SmartSelectorStats;
  /** Check whether an entry for the given arguments exists in cache (and is not TTL-expired) */
  has: (...args: Args) => boolean;
  /** Remove a specific cached entry by arguments; returns true if an entry was removed */
  invalidate: (...args: Args) => boolean;
}

interface CacheEntry<R> {
  value: R;
  expiresAt: number | undefined;
}

let objectIdCounter = 0;
const objectIds = new WeakMap<object, number>();

function serializeArg(arg: unknown): string {
  if (arg === null) return 'null';
  const t = typeof arg;
  if (t === 'undefined') return 'undef';
  if (t === 'string') return `s${(arg as string).length}:${arg as string}`;
  if (t === 'number' || t === 'boolean') return `${t[0]}:${String(arg)}`;
  if (t === 'bigint') return `bi:${String(arg)}`;
  if (t === 'symbol') return `sym:${String(arg)}`;
  if (t === 'object' || t === 'function') {
    let id = objectIds.get(arg as object);
    if (id === undefined) {
      id = ++objectIdCounter;
      objectIds.set(arg as object, id);
    }
    return `o:${id}`;
  }
  return String(arg);
}

function defaultKey(...args: any[]): string {
  if (args.length === 0) return '';
  if (args.length === 1) return serializeArg(args[0]);
  return args.map(serializeArg).join('|');
}

export function createSmartSelector<Args extends any[], R, K = any>(
  projector: (...args: Args) => R,
  opts: SmartSelectorOptions<K, R> = {}
): SmartSelectorFunction<Args, R> {
  const { ttl, onEvict } = opts;
  const cache = new LRU<any, CacheEntry<R>>(
    opts.cacheSize ?? 200,
    onEvict ? (key, entry) => onEvict(key, entry.value) : undefined
  );
  const keyFn = opts.key ?? defaultKey;
  let hits = 0;
  let misses = 0;

  const isExpired = (entry: CacheEntry<R>): boolean =>
    entry.expiresAt !== undefined && Date.now() >= entry.expiresAt;

  const smartSelector = ((...args: Args): R => {
    const k = keyFn(...args);
    if (cache.has(k)) {
      const entry = cache.peek(k)!;
      if (!isExpired(entry)) {
        hits++;
        return cache.get(k)!.value;
      }
      cache.delete(k);
    }
    misses++;
    const res = projector(...args);
    const expiresAt = ttl !== undefined ? Date.now() + ttl : undefined;
    cache.set(k, { value: res, expiresAt });
    return res;
  }) as SmartSelectorFunction<Args, R>;

  smartSelector.clearCache = () => {
    cache.clear();
    hits = 0;
    misses = 0;
  };

  Object.defineProperty(smartSelector, 'cacheSize', {
    get: () => cache.size
  });

  smartSelector.getStats = () => ({
    hits,
    misses,
    size: cache.size
  });

  smartSelector.has = (...args: Args): boolean => {
    const k = keyFn(...args);
    if (!cache.has(k)) return false;
    const entry = cache.peek(k)!;
    if (isExpired(entry)) {
      cache.delete(k);
      return false;
    }
    return true;
  };

  smartSelector.invalidate = (...args: Args): boolean => {
    const k = keyFn(...args);
    return cache.delete(k);
  };

  return smartSelector;
}
