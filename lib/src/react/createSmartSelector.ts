import { LRU } from '../core/lru';

/**
 * Why a cached entry left the cache:
 * - `'capacity'`: evicted as least-recently-used because `cacheSize` was exceeded
 * - `'expired'`: its `ttl` elapsed (detected lazily on read/write/size/has)
 * - `'invalidated'`: removed with `.invalidate(...args)`
 * - `'cleared'`: removed with `.clearCache()`
 */
export type SmartSelectorEvictReason = 'capacity' | 'expired' | 'invalidated' | 'cleared';

/**
 * Memoization backend for `createSmartSelector`:
 * - `'lru'` (default): bounded LRU cache keyed by serialized argument identities or custom `key`.
 * - `'weakmap'`: GC-friendly WeakMap trie keyed by input object references (with Map fallback for primitives).
 */
export type SmartSelectorMemoizeMode = 'lru' | 'weakmap';

export interface SmartSelectorOptions<K = any, R = any> {
  key?: (...args: any[]) => K;
  cacheSize?: number;
  /** Optional memoization backend: `'lru'` (default) or `'weakmap'` (GC-friendly, Reselect v5 parity). */
  memoize?: SmartSelectorMemoizeMode;
  /** Optional time-to-live (ms) after which cached entries expire */
  ttl?: number;
  /**
   * Optional callback invoked whenever an entry leaves the cache, with the reason
   * (`'capacity' | 'expired' | 'invalidated' | 'cleared'`).
   * Note: in `'weakmap'` mode, `clearCache()` cannot enumerate WeakMap entries, so `'cleared'` is not fired.
   */
  onEvict?: (key: K, value: R, reason: SmartSelectorEvictReason) => void;
}

export interface SmartSelectorStats {
  hits: number;
  misses: number;
  /** Number of live cached entries (`0` in `'weakmap'` mode because WeakMap entries are not enumerable). */
  size: number;
}

export interface SmartSelectorFunction<Args extends any[], R> {
  (...args: Args): R;
  clearCache: () => void;
  /** Number of live (non-expired) cached entries (`0` in `'weakmap'` mode). */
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

interface TrieNode<R> {
  objects?: WeakMap<object, TrieNode<R>>;
  primitives?: Map<unknown, TrieNode<R>>;
  negZero?: TrieNode<R>;
  entry?: CacheEntry<R>;
}

const SUPPORTS_SYMBOL_WEAKMAP = (() => {
  try {
    const wm = new WeakMap<object, number>();
    wm.set(Symbol() as unknown as object, 1);
    return true;
  } catch {
    return false;
  }
})();

let idCounter = 0;
const objectIds = new WeakMap<object, number>();

function isWeakKey(value: unknown): value is object {
  if (value === null) return false;
  const t = typeof value;
  if (t === 'object' || t === 'function') return true;
  if (t === 'symbol' && SUPPORTS_SYMBOL_WEAKMAP) {
    return Symbol.keyFor(value as symbol) === undefined;
  }
  return false;
}

function normalizeTtl(ttl: number | undefined): { ttlMs: number | undefined; disabled: boolean } {
  if (ttl === undefined) return { ttlMs: undefined, disabled: false };
  if (Number.isNaN(ttl) || ttl === Infinity) return { ttlMs: undefined, disabled: false };
  if (ttl <= 0) return { ttlMs: undefined, disabled: true };
  return { ttlMs: ttl, disabled: false };
}

function isExpired<R>(entry: CacheEntry<R>, now: number): boolean {
  return entry.expiresAt !== undefined && now >= entry.expiresAt;
}

/**
 * Memoized parameterized selector. `'lru'` (default) keeps up to `cacheSize` (200) entries keyed by
 * argument identity (or a custom `key`), with optional `ttl` and `onEvict`. `'weakmap'` keeps a
 * GC-friendly WeakMap trie for object/function/unique-symbol arguments; primitive-only argument
 * branches live in a `Map` that is not size-bounded.
 *
 * @example
 * const selectTodo = createSmartSelector((todos: Todo[], id: string) => todos.find((t) => t.id === id), {
 *   cacheSize: 50
 * });
 * selectTodo(state.todos, 'a');
 */
export function createSmartSelector<Args extends any[], R, K = any>(
  projector: (...args: Args) => R,
  opts: SmartSelectorOptions<K, R> = {}
): SmartSelectorFunction<Args, R> {
  const { onEvict } = opts;
  const memoize: SmartSelectorMemoizeMode = opts.memoize ?? 'lru';
  const { ttlMs, disabled: ttlDisabled } = normalizeTtl(opts.ttl);
  // On legacy ES2020 runtimes without WeakMap symbol support, keep unique symbols scoped per selector
  // so cleared/discarded selectors never leak symbols into a module-level Map.
  const legacySymbolIds = SUPPORTS_SYMBOL_WEAKMAP ? undefined : new Map<symbol, number>();

  const serializeArg = (arg: unknown): string => {
    if (arg === null) return 'null';
    if (arg === undefined) return 'undef';
    const t = typeof arg;
    if (t === 'string') return `s${(arg as string).length}:${arg as string}`;
    if (t === 'number') return Object.is(arg, -0) ? 'n:-0' : `n:${String(arg)}`;
    if (t === 'boolean') return `b:${String(arg)}`;
    if (t === 'bigint') return `bi:${String(arg)}`;
    if (t === 'symbol') {
      const sym = arg as symbol;
      const registered = Symbol.keyFor(sym);
      if (registered !== undefined) return `symr${registered.length}:${registered}`;
      if (SUPPORTS_SYMBOL_WEAKMAP) {
        const key = sym as unknown as object;
        let id = objectIds.get(key);
        if (id === undefined) {
          id = ++idCounter;
          objectIds.set(key, id);
        }
        return `sym:${id}`;
      }
      let id = legacySymbolIds!.get(sym);
      if (id === undefined) {
        id = ++idCounter;
        legacySymbolIds!.set(sym, id);
      }
      return `sym:${id}`;
    }
    let id = objectIds.get(arg as object);
    if (id === undefined) {
      id = ++idCounter;
      objectIds.set(arg as object, id);
    }
    return `o:${id}`;
  };

  const defaultKey = (...args: any[]): string => {
    if (args.length === 0) return '';
    if (args.length === 1) return serializeArg(args[0]);
    return args.map(serializeArg).join('|');
  };

  const keyFn = opts.key ?? defaultKey;
  let hits = 0;
  let misses = 0;

  if (memoize === 'weakmap') {
    let rootTrie: TrieNode<R> = {};

    const getChild = (node: TrieNode<R>, arg: unknown, create: boolean): TrieNode<R> | undefined => {
      if (typeof arg === 'number' && Object.is(arg, -0)) {
        if (!node.negZero && create) node.negZero = {};
        return node.negZero;
      }
      if (isWeakKey(arg)) {
        if (!node.objects) {
          if (!create) return undefined;
          node.objects = new WeakMap<object, TrieNode<R>>();
        }
        let child = node.objects.get(arg);
        if (!child && create) {
          child = {};
          node.objects.set(arg, child);
        }
        return child;
      }
      if (!node.primitives) {
        if (!create) return undefined;
        node.primitives = new Map<unknown, TrieNode<R>>();
      }
      let child = node.primitives.get(arg);
      if (!child && create) {
        child = {};
        node.primitives.set(arg, child);
      }
      return child;
    };

    const resolveKeyAndNode = (
      args: Args,
      create: boolean
    ): { node: TrieNode<R> | undefined; hasCustomKey: boolean; customKey?: K } => {
      if (opts.key) {
        const customKey = opts.key(...args);
        return {
          node: getChild(rootTrie, customKey, create),
          hasCustomKey: true,
          customKey
        };
      }
      let node: TrieNode<R> | undefined = rootTrie;
      for (let i = 0; i < args.length; i++) {
        node = getChild(node, args[i], create);
        if (!node) return { node: undefined, hasCustomKey: false };
      }
      return { node, hasCustomKey: false };
    };

    const evictKeyFor = (args: Args, hasCustomKey: boolean, customKey?: K): K =>
      (hasCustomKey ? customKey : defaultKey(...args)) as K;

    const lookupNode = (
      node: TrieNode<R> | undefined,
      args: Args,
      hasCustomKey: boolean,
      customKey?: K
    ): CacheEntry<R> | undefined => {
      if (!node || !node.entry) return undefined;
      if (isExpired(node.entry, Date.now())) {
        const expired = node.entry;
        node.entry = undefined;
        onEvict?.(evictKeyFor(args, hasCustomKey, customKey), expired.value, 'expired');
        return undefined;
      }
      return node.entry;
    };

    const weakSelector = ((...args: Args): R => {
      if (ttlDisabled) {
        misses++;
        return projector(...args);
      }
      const { node, hasCustomKey, customKey } = resolveKeyAndNode(args, false);
      const hit = lookupNode(node, args, hasCustomKey, customKey);
      if (hit) {
        hits++;
        return hit.value;
      }
      misses++;
      const res = projector(...args);
      const targetNode = hasCustomKey
        ? getChild(rootTrie, customKey, true)!
        : resolveKeyAndNode(args, true).node!;
      const expiresAt = ttlMs !== undefined ? Date.now() + ttlMs : undefined;
      targetNode.entry = { value: res, expiresAt };
      return res;
    }) as SmartSelectorFunction<Args, R>;

    weakSelector.clearCache = () => {
      rootTrie = {};
      legacySymbolIds?.clear();
      hits = 0;
      misses = 0;
    };

    Object.defineProperty(weakSelector, 'cacheSize', {
      get: () => 0
    });

    weakSelector.getStats = () => ({ hits, misses, size: 0 });

    weakSelector.has = (...args: Args): boolean => {
      if (ttlDisabled) return false;
      const { node, hasCustomKey, customKey } = resolveKeyAndNode(args, false);
      return lookupNode(node, args, hasCustomKey, customKey) !== undefined;
    };

    weakSelector.invalidate = (...args: Args): boolean => {
      if (ttlDisabled) return false;
      const { node, hasCustomKey, customKey } = resolveKeyAndNode(args, false);
      const entry = lookupNode(node, args, hasCustomKey, customKey);
      if (!entry || !node) return false;
      node.entry = undefined;
      onEvict?.(evictKeyFor(args, hasCustomKey, customKey), entry.value, 'invalidated');
      return true;
    };

    return weakSelector;
  }

  // Default `'lru'` backend
  const cache = new LRU<any, CacheEntry<R>>(
    opts.cacheSize ?? 200,
    onEvict ? (key, entry) => onEvict(key, entry.value, 'capacity') : undefined
  );
  // Earliest expiry among cached entries; lets pruning stay O(1) until something can expire.
  let nextExpiry = Infinity;

  const remove = (k: unknown, entry: CacheEntry<R>, reason: SmartSelectorEvictReason): void => {
    cache.delete(k);
    onEvict?.(k as K, entry.value, reason);
  };

  const pruneExpired = (): void => {
    if (ttlMs === undefined) return;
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
    if (ttlDisabled) {
      misses++;
      return projector(...args);
    }
    const k = keyFn(...args);
    if (lookup(k)) {
      hits++;
      return cache.get(k)!.value;
    }
    misses++;
    const res = projector(...args);
    pruneExpired();
    const expiresAt = ttlMs !== undefined ? Date.now() + ttlMs : undefined;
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
    legacySymbolIds?.clear();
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

  smartSelector.has = (...args: Args): boolean => {
    if (ttlDisabled) return false;
    return lookup(keyFn(...args)) !== undefined;
  };

  smartSelector.invalidate = (...args: Args): boolean => {
    if (ttlDisabled) return false;
    const k = keyFn(...args);
    const entry = lookup(k);
    if (!entry) return false;
    remove(k, entry, 'invalidated');
    return true;
  };

  return smartSelector;
}
