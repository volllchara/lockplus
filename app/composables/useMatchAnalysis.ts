import type { MatchBuildAnalysis } from '~~/shared/types/deadlock'
import { isAbortError } from '~~/shared/utils/abort'
import { extractApiError } from '~/utils/formatters'

const MAX_CLIENT_CACHE_ENTRIES = 24
const FETCH_DEBOUNCE_MS = 180

function setBoundedEntry<V>(map: Map<string, V>, key: string, value: V): void {
  if (map.has(key))
    map.delete(key)
  while (map.size >= MAX_CLIENT_CACHE_ENTRIES) {
    const oldest = map.keys().next().value
    if (oldest === undefined)
      break
    map.delete(oldest)
  }
  map.set(key, value)
}

export function useMatchAnalysis(params: {
  matchId: ComputedRef<string>
  accountId: ComputedRef<number | null>
  minBadge: ComputedRef<number | null>
  suppressInitialError?: ComputedRef<boolean>
}) {
  const { matchId, accountId, minBadge, suppressInitialError } = params
  const nuxtApp = useNuxtApp()

  const analysis = ref<MatchBuildAnalysis | null>(null)
  const loading = ref(false)
  const error = ref<string | null>(null)

  const cache = new Map<string, MatchBuildAnalysis>()
  let activeAbortController: AbortController | null = null
  let debounceTimer: ReturnType<typeof setTimeout> | null = null
  let requestSeq = 0

  function makeCacheKey(id: string, player: number, badge: number | null): string {
    return `${id}:${player}:${badge ?? 'auto'}`
  }

  function cancelPending() {
    if (debounceTimer) {
      clearTimeout(debounceTimer)
      debounceTimer = null
    }
    if (activeAbortController) {
      activeAbortController.abort()
      activeAbortController = null
    }
  }

  async function fetchNow(id: string, player: number, badge: number | null) {
    const cacheKey = makeCacheKey(id, player, badge)
    const cached = cache.get(cacheKey)
    if (cached) {
      // Refresh LRU recency
      setBoundedEntry(cache, cacheKey, cached)
      analysis.value = cached
      error.value = null
      loading.value = false
      return
    }

    const seq = ++requestSeq
    const controller = new AbortController()
    activeAbortController = controller
    loading.value = true
    error.value = null

    try {
      const query: Record<string, string | number> = { player }
      if (badge)
        query.minBadge = badge

      const result = await $fetch<MatchBuildAnalysis>(
        `/api/match/${encodeURIComponent(id)}/analyze`,
        {
          query,
          signal: controller.signal,
        },
      )

      if (seq !== requestSeq)
        return
      setBoundedEntry(cache, cacheKey, result)
      analysis.value = result
      loading.value = false
    }
    catch (err: unknown) {
      if (seq !== requestSeq || isAbortError(err))
        return
      error.value = extractApiError(err, 'Не удалось выполнить разбор матча.')
      loading.value = false
    }
    finally {
      if (activeAbortController === controller)
        activeAbortController = null
    }
  }

  const shouldLoadSsr = Boolean(
    (import.meta.server || nuxtApp.isHydrating)
    && matchId.value
    && accountId.value,
  )

  const initialKey = `analysis-ssr-${matchId.value}-${accountId.value ?? 'none'}-${minBadge.value ?? 'auto'}`
  const initialPromise = shouldLoadSsr
    ? useAsyncData<MatchBuildAnalysis | null>(initialKey, async () => {
        if (!matchId.value || !accountId.value)
          return null
        const query: Record<string, string | number> = { player: accountId.value }
        if (minBadge.value)
          query.minBadge = minBadge.value
        return await $fetch<MatchBuildAnalysis>(
          `/api/match/${encodeURIComponent(matchId.value)}/analyze`,
          { query },
        )
      })
    : Promise.resolve(null)

  async function hydrateInitial() {
    const initialResult = await initialPromise
    if (!initialResult)
      return

    if (initialResult.data.value && accountId.value) {
      const cacheKey = makeCacheKey(matchId.value, accountId.value, minBadge.value)
      setBoundedEntry(cache, cacheKey, initialResult.data.value)
      analysis.value = initialResult.data.value
    }
    else if (initialResult.error.value && !suppressInitialError?.value) {
      error.value = extractApiError(initialResult.error.value, 'Не удалось выполнить разбор матча.')
    }
  }

  function retry() {
    if (!matchId.value || !accountId.value)
      return
    cancelPending()
    void fetchNow(matchId.value, accountId.value, minBadge.value)
  }

  watch(
    [matchId, accountId, minBadge],
    ([id, player, badge]) => {
      cancelPending()
      if (!id || !player) {
        analysis.value = null
        error.value = null
        loading.value = false
        return
      }

      const cacheKey = makeCacheKey(id, player, badge)
      const cached = cache.get(cacheKey)
      if (cached) {
        setBoundedEntry(cache, cacheKey, cached)
        analysis.value = cached
        error.value = null
        loading.value = false
        return
      }

      loading.value = true
      error.value = null
      debounceTimer = setTimeout(() => {
        debounceTimer = null
        void fetchNow(id, player, badge)
      }, FETCH_DEBOUNCE_MS)
    },
  )

  onMounted(() => {
    if (matchId.value && accountId.value && !analysis.value && !error.value) {
      void fetchNow(matchId.value, accountId.value, minBadge.value)
    }
  })

  onBeforeUnmount(cancelPending)

  return {
    analysis,
    loading,
    error,
    hydrateInitial,
    retry,
  }
}
