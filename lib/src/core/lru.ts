/**
 * Small bounded least-recently-used cache (`Map`-based). `limit` defaults to `200`; non-finite
 * values fall back to `200` and values below `1` become `1`. `onEvict` runs for capacity evictions.
 *
 * @example
 * const cache = new LRU<string, number>(2);
 * cache.set('a', 1); cache.set('b', 2); cache.get('a'); cache.set('c', 3); // evicts 'b'
 */
export class LRU<K, V> {
  private limit: number;
  private map = new Map<K, V>();
  private onEvict?: (key: K, value: V) => void;

  constructor(limit = 200, onEvict?: (key: K, value: V) => void) {
    const safeLimit = Number.isFinite(limit) ? Math.floor(limit) : 200;
    this.limit = Math.max(1, safeLimit);
    this.onEvict = onEvict;
  }

  get size(): number {
    return this.map.size;
  }

  has(k: K): boolean {
    return this.map.has(k);
  }

  peek(k: K): V | undefined {
    return this.map.get(k);
  }

  get(k: K): V | undefined {
    if (!this.map.has(k)) return undefined;
    const v = this.map.get(k) as V;
    this.map.delete(k);
    this.map.set(k, v);
    return v;
  }

  set(k: K, v: V): void {
    if (this.map.has(k)) {
      this.map.delete(k);
    }
    this.map.set(k, v);
    if (this.map.size > this.limit) {
      const firstKey = this.map.keys().next().value as K;
      const firstValue = this.map.get(firstKey) as V;
      this.map.delete(firstKey);
      this.onEvict?.(firstKey, firstValue);
    }
  }

  /** Iterates keys from least- to most-recently used (does not affect recency). */
  keys(): IterableIterator<K> {
    return this.map.keys();
  }

  delete(k: K): boolean {
    return this.map.delete(k);
  }

  clear(): void {
    this.map.clear();
  }
}
