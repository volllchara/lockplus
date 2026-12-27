import { describe, expect, it } from 'vitest'
import { CancellableInFlightMap, withClickhouseSlot } from '../../app/services/deadlock/concurrency'
import { isAbortError } from '../../shared/utils/abort'

describe('cancellableInFlightMap', () => {
  it('deduplicates concurrent subscribers and only aborts upstream when all subscribers abort', async () => {
    const map = new CancellableInFlightMap<string>()
    let factoryCalls = 0
    let upstreamAborted = false
    let resolveWork!: (v: string) => void

    const factory = (signal: AbortSignal) => {
      factoryCalls += 1
      signal.addEventListener('abort', () => {
        upstreamAborted = true
      })
      return new Promise<string>((resolve) => {
        resolveWork = resolve
      })
    }

    const c1 = new AbortController()
    const c2 = new AbortController()

    const p1 = map.run('k1', factory, c1.signal)
    const p2 = map.run('k1', factory, c2.signal)

    expect(factoryCalls).toBe(1)

    c1.abort()
    await expect(p1).rejects.toSatisfy(isAbortError)
    expect(upstreamAborted).toBe(false)

    resolveWork('ok')
    await expect(p2).resolves.toBe('ok')
    expect(upstreamAborted).toBe(true)
  })

  it('aborts upstream immediately when the sole subscriber aborts and lets a new subscriber start fresh', async () => {
    const map = new CancellableInFlightMap<string>()
    let calls = 0
    let firstAborted = false

    const c1 = new AbortController()
    const p1 = map.run(
      'k2',
      (signal) => {
        calls += 1
        return new Promise<string>((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            firstAborted = true
            // Delay rejection to verify synchronous cache eviction before settlement
            setTimeout(() => reject(new DOMException('Aborted', 'AbortError')), 15)
          })
        })
      },
      c1.signal,
    )

    c1.abort()
    expect(firstAborted).toBe(true)

    const p2 = map.run('k2', async () => {
      calls += 1
      return 'fresh'
    })

    await expect(p1).rejects.toSatisfy(isAbortError)
    await expect(p2).resolves.toBe('fresh')
    expect(calls).toBe(2)
  })
})

describe('withClickhouseSlot', () => {
  it('caps concurrent ClickHouse tasks at 3 without microtask oversubscription', async () => {
    let active = 0
    let peak = 0
    const resolvers: Array<() => void> = []

    const launch = (id: number) =>
      withClickhouseSlot(async () => {
        active += 1
        peak = Math.max(peak, active)
        await new Promise<void>(resolve => resolvers.push(resolve))
        active -= 1
        return id
      })

    const tasks = [1, 2, 3, 4, 5, 6].map(id => launch(id))
    await Promise.resolve()
    expect(active).toBe(3)
    expect(peak).toBe(3)

    // Complete first task and synchronously enqueue another burst task before microtasks flush
    resolvers.shift()!()
    const extraTask = launch(7)
    await Promise.resolve()
    expect(peak).toBe(3)

    while (resolvers.length > 0) {
      resolvers.shift()!()
      await Promise.resolve()
    }

    const results = await Promise.all([...tasks, extraTask])
    expect(results).toEqual([1, 2, 3, 4, 5, 6, 7])
    expect(peak).toBe(3)
    expect(active).toBe(0)
  })

  it('rejects queued waiters on abort without leaking slots', async () => {
    const resolvers: Array<() => void> = []
    const blockers = [1, 2, 3].map(() =>
      withClickhouseSlot(() => new Promise<void>(resolve => resolvers.push(resolve))),
    )
    await Promise.resolve()

    const c = new AbortController()
    const queued = withClickhouseSlot(async () => 'never', c.signal)
    c.abort()
    await expect(queued).rejects.toSatisfy(isAbortError)

    for (const r of resolvers)
      r()
    await Promise.all(blockers)

    const after = await withClickhouseSlot(async () => 'ok')
    expect(after).toBe('ok')
  })
})
