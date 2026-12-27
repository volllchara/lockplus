import { afterEach, describe, expect, it, vi } from 'vitest'
import { BoundedTtlCache } from '../../app/services/deadlock/cache'

describe('bounded TTL cache (cache.ts)', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('stores and retrieves values before TTL expires and drops them after TTL', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-27T10:00:00Z'))

    const cache = new BoundedTtlCache<string>(4)
    cache.set('k1', 'v1', 1000)
    expect(cache.get('k1')).toBe('v1')

    vi.advanceTimersByTime(1000)
    expect(cache.get('k1')).toBeUndefined()
  })

  it('refreshes LRU recency on get and evicts the least recently used entry', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-27T10:00:00Z'))

    const cache = new BoundedTtlCache<number>(2)
    cache.set('a', 1, 10_000)
    cache.set('b', 2, 10_000)

    // Touch 'a' so 'b' becomes the oldest
    expect(cache.get('a')).toBe(1)

    cache.set('c', 3, 10_000)
    expect(cache.get('b')).toBeUndefined()
    expect(cache.get('a')).toBe(1)
    expect(cache.get('c')).toBe(3)
  })

  it('prunes expired entries before evicting live entries when full', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-27T10:00:00Z'))

    const cache = new BoundedTtlCache<string>(2)
    cache.set('short', 'old', 500)
    cache.set('long', 'keep', 5000)

    vi.advanceTimersByTime(600)
    cache.set('fresh', 'new', 5000)

    expect(cache.get('short')).toBeUndefined()
    expect(cache.get('long')).toBe('keep')
    expect(cache.get('fresh')).toBe('new')
  })
})
