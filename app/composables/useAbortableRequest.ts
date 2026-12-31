import { isAbortError } from '~~/shared/utils/abort'
import { extractApiError, isRetryableApiError } from '~/utils/formatters'

export interface AbortableRequestRunOptions<T> {
  debounceMs?: number
  fallbackError: string
  clearDataOnError?: boolean
  onSuccess?: (result: T) => void
  onError?: (err: unknown) => void
}

/**
 * Shared abortable async state machine with monotonic sequence guard, optional debounce,
 * error extraction, retryability detection, and automatic unmount cleanup.
 */
export function useAbortableRequest<T>() {
  const data = shallowRef<T | null>(null)
  const loading = ref(false)
  const error = ref<string | null>(null)
  const retryable = ref(true)

  let activeController: AbortController | null = null
  let debounceTimer: ReturnType<typeof setTimeout> | null = null
  let resolveDebounced: ((val: T | null) => void) | null = null
  let requestSeq = 0

  function cancel() {
    requestSeq += 1
    if (debounceTimer) {
      clearTimeout(debounceTimer)
      debounceTimer = null
    }
    if (resolveDebounced) {
      const resolve = resolveDebounced
      resolveDebounced = null
      resolve(null)
    }
    if (activeController) {
      activeController.abort()
      activeController = null
    }
  }

  function reset() {
    cancel()
    data.value = null
    loading.value = false
    error.value = null
    retryable.value = true
  }

  async function executeNow(
    fetcher: (signal: AbortSignal) => Promise<T>,
    opts: AbortableRequestRunOptions<T>,
    seq: number,
  ): Promise<T | null> {
    const controller = new AbortController()
    activeController = controller

    try {
      const result = await fetcher(controller.signal)
      if (seq !== requestSeq)
        return null
      data.value = result
      loading.value = false
      opts.onSuccess?.(result)
      return result
    }
    catch (err: unknown) {
      if (seq !== requestSeq || isAbortError(err))
        return null
      if (opts.clearDataOnError)
        data.value = null
      error.value = extractApiError(err, opts.fallbackError)
      retryable.value = isRetryableApiError(err)
      loading.value = false
      opts.onError?.(err)
      return null
    }
    finally {
      if (activeController === controller)
        activeController = null
    }
  }

  function run(
    fetcher: (signal: AbortSignal) => Promise<T>,
    opts: AbortableRequestRunOptions<T>,
  ): Promise<T | null> {
    cancel()
    const seq = requestSeq
    loading.value = true
    error.value = null
    retryable.value = true

    if (opts.debounceMs && opts.debounceMs > 0) {
      return new Promise((resolve) => {
        resolveDebounced = resolve
        debounceTimer = setTimeout(() => {
          debounceTimer = null
          resolveDebounced = null
          void executeNow(fetcher, opts, seq).then(resolve)
        }, opts.debounceMs)
      })
    }

    return executeNow(fetcher, opts, seq)
  }

  onBeforeUnmount(cancel)

  return {
    data,
    loading,
    error,
    retryable,
    run,
    reset,
  }
}
