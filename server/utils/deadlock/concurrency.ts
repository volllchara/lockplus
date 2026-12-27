import { createAbortError, raceWithAbort } from '../../../shared/utils/abort'

/**
 * Concurrency semaphore to avoid triggering Deadlock API ClickHouse load shedding.
 */
const MAX_CONCURRENT_CLICKHOUSE = 3
let activeClickhouseCount = 0
const clickhouseWaitQueue: Array<() => void> = []

export async function withClickhouseSlot<T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  if (signal?.aborted) {
    throw createAbortError()
  }

  if (activeClickhouseCount >= MAX_CONCURRENT_CLICKHOUSE) {
    await new Promise<void>((resolve, reject) => {
      let release: () => void = () => {}
      const onAbort = () => {
        const idx = clickhouseWaitQueue.indexOf(release)
        if (idx >= 0)
          clickhouseWaitQueue.splice(idx, 1)
        reject(createAbortError())
      }
      release = () => {
        signal?.removeEventListener('abort', onAbort)
        resolve()
      }
      signal?.addEventListener('abort', onAbort, { once: true })
      clickhouseWaitQueue.push(release)
    })
  }

  activeClickhouseCount += 1
  try {
    return await task()
  }
  finally {
    activeClickhouseCount -= 1
    const next = clickhouseWaitQueue.shift()
    if (next)
      next()
  }
}

interface InFlightEntry<T> {
  promise: Promise<T>
  controller: AbortController
  subscribers: number
}

/**
 * Deduplicates concurrent identical async operations with subscriber refcounting:
 * the shared upstream `AbortController` is aborted only when ALL subscribers disconnect/abort.
 */
export class CancellableInFlightMap<T> {
  private readonly entries = new Map<string, InFlightEntry<T>>()

  async run(
    key: string,
    factory: (upstreamSignal: AbortSignal) => Promise<T>,
    subscriberSignal?: AbortSignal,
  ): Promise<T> {
    if (subscriberSignal?.aborted) {
      throw createAbortError()
    }

    let flight = this.entries.get(key)
    if (!flight) {
      const controller = new AbortController()
      const entry: InFlightEntry<T> = {
        controller,
        subscribers: 0,
        promise: factory(controller.signal).finally(() => {
          if (this.entries.get(key) === entry)
            this.entries.delete(key)
        }),
      }
      this.entries.set(key, entry)
      flight = entry
    }

    flight.subscribers += 1
    let detached = false
    const detach = () => {
      if (detached)
        return
      detached = true
      flight.subscribers -= 1
      if (flight.subscribers <= 0) {
        flight.controller.abort()
      }
    }

    subscriberSignal?.addEventListener('abort', detach, { once: true })
    try {
      return await raceWithAbort(flight.promise, subscriberSignal)
    }
    finally {
      subscriberSignal?.removeEventListener('abort', detach)
      detach()
    }
  }
}
