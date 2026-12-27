export function isAbortError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null)
    return false
  const e = err as { code?: unknown, name?: unknown, cause?: { name?: unknown } }
  return (
    e.code === 'ERR_CANCELED'
    || e.name === 'CanceledError'
    || e.name === 'AbortError'
    || e.cause?.name === 'AbortError'
  )
}

export function createAbortError(): Error {
  const cancel = new Error('Aborted')
  cancel.name = 'AbortError'
  return cancel
}

export function raceWithAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal)
    return promise
  if (signal.aborted)
    return Promise.reject(createAbortError())

  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(createAbortError())
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort)
        resolve(value)
      },
      (err) => {
        signal.removeEventListener('abort', onAbort)
        reject(err)
      },
    )
  })
}
