interface CacheEntry<V> {
  data: V
  expiresAt: number
}

/**
 * Bounded in-memory LRU + TTL cache.
 * Refreshes entry recency on reads and prunes expired entries before evicting live items.
 */
export class BoundedTtlCache<V> {
  private readonly store = new Map<string, CacheEntry<V>>()

  constructor(private readonly maxSize: number) {}

  get(key: string): V | undefined {
    const entry = this.store.get(key)
    if (!entry)
      return undefined
    if (entry.expiresAt <= Date.now()) {
      this.store.delete(key)
      return undefined
    }
    // Refresh LRU order
    this.store.delete(key)
    this.store.set(key, entry)
    return entry.data
  }

  set(key: string, data: V, ttlMs: number): void {
    const now = Date.now()
    if (this.store.has(key))
      this.store.delete(key)

    if (this.store.size >= this.maxSize) {
      for (const [k, entry] of this.store) {
        if (entry.expiresAt <= now)
          this.store.delete(k)
      }
    }

    while (this.store.size >= this.maxSize) {
      const oldest = this.store.keys().next().value
      if (oldest === undefined)
        break
      this.store.delete(oldest)
    }

    this.store.set(key, { data, expiresAt: now + ttlMs })
  }
}
