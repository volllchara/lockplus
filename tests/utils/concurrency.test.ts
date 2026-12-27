import { describe, expect, it } from 'vitest'
import { CancellableInFlightMap } from '../../server/utils/deadlock/concurrency'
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

  it('aborts upstream immediately when the sole subscriber aborts', async () => {
    const map = new CancellableInFlightMap<string>()
    let upstreamAborted = false

    const c1 = new AbortController()
    const p1 = map.run(
      'k2',
      signal =>
        new Promise<string>((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            upstreamAborted = true
            reject(new DOMException('Aborted', 'AbortError'))
          })
        }),
      c1.signal,
    )

    c1.abort()
    await expect(p1).rejects.toSatisfy(isAbortError)
    expect(upstreamAborted).toBe(true)
  })
})
