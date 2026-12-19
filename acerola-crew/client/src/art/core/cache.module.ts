// Bounded cache for the generated sprites: when it fills up it drops the oldest quarter (Map insertion order) instead of wiping
// everything and regenerating the whole screen at once.

/** Size-limited key/value cache that evicts the oldest quarter of its entries when full. */
export class Cache<T> {
  private readonly entries = new Map<string, T>();

  constructor(private readonly limit: number) {}

  /** How many entries are cached right now. */
  get size(): number {
    return this.entries.size;
  }

  /** Returns the cached value for `key`, or builds it with `make`, stores it and returns it. */
  get(key: string, make: () => T): T {
    let value = this.entries.get(key);
    if (value === undefined) {
      if (this.entries.size >= this.limit) this.evictOldest();
      value = make();
      this.entries.set(key, value);
    }
    return value;
  }

  private evictOldest(): void {
    let remaining = Math.max(1, Math.ceil(this.limit / 4));
    for (const key of this.entries.keys()) {
      if (remaining-- <= 0) break;
      this.entries.delete(key);
    }
  }
}
