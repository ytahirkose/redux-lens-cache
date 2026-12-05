export class LRU<K, V> {
  private limit: number;
  private map = new Map<K, V>();

  constructor(limit = 200) {
    const safeLimit = Number.isFinite(limit) ? Math.floor(limit) : 200;
    this.limit = Math.max(1, safeLimit);
  }

  get size(): number {
    return this.map.size;
  }

  has(k: K): boolean {
    return this.map.has(k);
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
      const first = this.map.keys().next().value as K;
      this.map.delete(first);
    }
  }

  delete(k: K): boolean {
    return this.map.delete(k);
  }

  clear(): void {
    this.map.clear();
  }
}
