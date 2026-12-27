import type { MatchBuildAnalysis } from '~~/shared/types/deadlock'
import { isAbortError } from '~~/shared/utils/abort'
import { loadMatchBuildAnalysis } from '~/services/deadlock/orchestrator'
import { extractApiError } from '~/utils/formatters'

const FETCH_DEBOUNCE_MS = 150

export function useMatchAnalysis(params: {
  matchId: ComputedRef<string>
  accountId: ComputedRef<number | null>
  minBadge: ComputedRef<number | null>
  enabled?: ComputedRef<boolean>
}) {
  const { matchId, accountId, minBadge, enabled } = params

  const analysis = shallowRef<MatchBuildAnalysis | null>(null)
  const loading = ref(false)
  const error = ref<string | null>(null)

  let activeAbortController: AbortController | null = null
  let debounceTimer: ReturnType<typeof setTimeout> | null = null
  let requestSeq = 0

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
    const seq = ++requestSeq
    const controller = new AbortController()
    activeAbortController = controller
    loading.value = true
    error.value = null

    try {
      const result = await loadMatchBuildAnalysis(
        {
          matchId: id,
          accountId: player,
          minBadge: badge,
        },
        controller.signal,
      )

      if (seq !== requestSeq)
        return
      analysis.value = result
      loading.value = false
    }
    catch (err: unknown) {
      if (seq !== requestSeq || isAbortError(err))
        return
      if (analysis.value?.player.accountId !== player)
        analysis.value = null
      error.value = extractApiError(err, 'Не удалось выполнить разбор матча.')
      loading.value = false
    }
    finally {
      if (activeAbortController === controller)
        activeAbortController = null
    }
  }

  function retry() {
    if (!matchId.value || !accountId.value)
      return
    if (enabled && !enabled.value)
      return
    cancelPending()
    void fetchNow(matchId.value, accountId.value, minBadge.value)
  }

  let hasRunInitial = false

  watch(
    [
      matchId,
      accountId,
      minBadge,
      () => (enabled ? enabled.value : true),
    ],
    ([id, player, badge, isEnabled]) => {
      cancelPending()
      if (!id || !player || !isEnabled) {
        analysis.value = null
        error.value = null
        loading.value = false
        return
      }

      loading.value = true
      error.value = null

      if (!hasRunInitial) {
        hasRunInitial = true
        void fetchNow(id, player, badge)
        return
      }

      debounceTimer = setTimeout(() => {
        debounceTimer = null
        void fetchNow(id, player, badge)
      }, FETCH_DEBOUNCE_MS)
    },
    { immediate: true },
  )

  onBeforeUnmount(cancelPending)

  return {
    analysis,
    loading,
    error,
    retry,
  }
}
