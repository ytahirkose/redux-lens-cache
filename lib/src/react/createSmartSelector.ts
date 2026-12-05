import { LRU } from '../core/lru';

export interface SmartSelectorOptions<K = any> {
  key?: (...args: any[]) => K;
  cacheSize?: number;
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

export function createSmartSelector<Args extends any[], R>(
  projector: (...args: Args) => R,
  opts: SmartSelectorOptions = {}
): SmartSelectorFunction<Args, R> {
  const cache = new LRU<any, R>(opts.cacheSize ?? 200);
  const keyFn = opts.key ?? defaultKey;
  let hits = 0;
  let misses = 0;

  const smartSelector = ((...args: Args): R => {
    const k = keyFn(...args);
    if (cache.has(k)) {
      hits++;
      return cache.get(k) as R;
    }
    misses++;
    const res = projector(...args);
    cache.set(k, res);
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

  return smartSelector;
}
