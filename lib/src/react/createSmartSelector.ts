import { LRU } from '../core/lru';

/**
 * Why a cached entry left the cache:
 * - `'capacity'`: evicted as least-recently-used because `cacheSize` was exceeded
 * - `'expired'`: its `ttl` elapsed (detected lazily on read/write/size/has)
 * - `'invalidated'`: removed with `.invalidate(...args)`
 * - `'cleared'`: removed with `.clearCache()`
 */
export type SmartSelectorEvictReason = 'capacity' | 'expired' | 'invalidated' | 'cleared';

export interface SmartSelectorOptions<K = any, R = any> {
  key?: (...args: any[]) => K;
  cacheSize?: number;
  /** Optional time-to-live (ms) after which cached entries expire */
  ttl?: number;
  /**
   * Optional callback invoked whenever an entry leaves the cache, with the reason
   * (`'capacity' | 'expired' | 'invalidated' | 'cleared'`).
   */
  onEvict?: (key: K, value: R, reason: SmartSelectorEvictReason) => void;
}

export interface SmartSelectorStats {
  hits: number;
  misses: number;
  size: number;
}

export interface SmartSelectorFunction<Args extends any[], R> {
  (...args: Args): R;
  clearCache: () => void;
  /** Number of live (non-expired) cached entries */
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

let idCounter = 0;
const objectIds = new WeakMap<object, number>();
// Symbols cannot portably be WeakMap keys (ES2023+ only for non-registered symbols),
// so unique symbols get an id from a Map. Registered symbols (Symbol.for) are keyed by name.
const symbolIds = new Map<symbol, number>();

function serializeArg(arg: unknown): string {
  if (arg === null) return 'null';
  const t = typeof arg;
  if (t === 'undefined') return 'undef';
  if (t === 'string') return `s${(arg as string).length}:${arg as string}`;
  if (t === 'number') return Object.is(arg, -0) ? 'n:-0' : `n:${String(arg)}`;
  if (t === 'boolean') return `b:${String(arg)}`;
  if (t === 'bigint') return `bi:${String(arg)}`;
  if (t === 'symbol') {
    const sym = arg as symbol;
    const registered = Symbol.keyFor(sym);
    if (registered !== undefined) return `symr${registered.length}:${registered}`;
    let id = symbolIds.get(sym);
    if (id === undefined) {
      id = ++idCounter;
      symbolIds.set(sym, id);
    }
    return `sym:${id}`;
  }
  // object or function
  let id = objectIds.get(arg as object);
  if (id === undefined) {
    id = ++idCounter;
    objectIds.set(arg as object, id);
  }
  return `o:${id}`;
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
    onEvict ? (key, entry) => onEvict(key, entry.value, 'capacity') : undefined
  );
  const keyFn = opts.key ?? defaultKey;
  let hits = 0;
  let misses = 0;
  // Earliest expiry among cached entries; lets pruning stay O(1) until something can expire.
  let nextExpiry = Infinity;

  const isExpired = (entry: CacheEntry<R>, now: number): boolean =>
    entry.expiresAt !== undefined && now >= entry.expiresAt;

  const remove = (k: unknown, entry: CacheEntry<R>, reason: SmartSelectorEvictReason): void => {
    cache.delete(k);
    onEvict?.(k as K, entry.value, reason);
  };

  const pruneExpired = (): void => {
    if (ttl === undefined) return;
    const now = Date.now();
    if (now < nextExpiry) return;
    let earliest = Infinity;
    const expired: Array<[unknown, CacheEntry<R>]> = [];
    for (const k of cache.keys()) {
      const entry = cache.peek(k)!;
      if (isExpired(entry, now)) expired.push([k, entry]);
      else if (entry.expiresAt !== undefined && entry.expiresAt < earliest) earliest = entry.expiresAt;
    }
    nextExpiry = earliest;
    for (const [k, entry] of expired) remove(k, entry, 'expired');
  };

  /** Returns the live entry for `k`, removing it (reason `'expired'`) if its TTL elapsed. */
  const lookup = (k: unknown): CacheEntry<R> | undefined => {
    if (!cache.has(k)) return undefined;
    const entry = cache.peek(k)!;
    if (isExpired(entry, Date.now())) {
      remove(k, entry, 'expired');
      return undefined;
    }
    return entry;
  };

  const smartSelector = ((...args: Args): R => {
    const k = keyFn(...args);
    if (lookup(k)) {
      hits++;
      return cache.get(k)!.value;
    }
    misses++;
    const res = projector(...args);
    pruneExpired();
    const expiresAt = ttl !== undefined ? Date.now() + ttl : undefined;
    if (expiresAt !== undefined && expiresAt < nextExpiry) nextExpiry = expiresAt;
    cache.set(k, { value: res, expiresAt });
    return res;
  }) as SmartSelectorFunction<Args, R>;

  smartSelector.clearCache = () => {
    if (onEvict) {
      const entries: Array<[unknown, CacheEntry<R>]> = [];
      for (const k of cache.keys()) entries.push([k, cache.peek(k)!]);
      cache.clear();
      for (const [k, entry] of entries) onEvict(k as K, entry.value, 'cleared');
    } else {
      cache.clear();
    }
    nextExpiry = Infinity;
    hits = 0;
    misses = 0;
  };

  Object.defineProperty(smartSelector, 'cacheSize', {
    get: () => {
      pruneExpired();
      return cache.size;
    }
  });

  smartSelector.getStats = () => {
    pruneExpired();
    return { hits, misses, size: cache.size };
  };

  smartSelector.has = (...args: Args): boolean => lookup(keyFn(...args)) !== undefined;

  smartSelector.invalidate = (...args: Args): boolean => {
    const k = keyFn(...args);
    if (!cache.has(k)) return false;
    remove(k, cache.peek(k)!, 'invalidated');
    return true;
  };

  return smartSelector;
}
