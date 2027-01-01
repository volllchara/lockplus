import type { MatchBuildAnalysis } from '~~/shared/types/deadlock'
import { loadMatchBuildAnalysis } from '~/services/deadlock/orchestrator'
import { translate } from '~/utils/i18n'

const FETCH_DEBOUNCE_MS = 150

export function useMatchAnalysis(params: {
  matchId: ComputedRef<string>
  accountId: ComputedRef<number | null>
  minBadge: ComputedRef<number | null>
  enabled?: ComputedRef<boolean>
}) {
  const { matchId, accountId, minBadge, enabled } = params
  const req = useAbortableRequest<MatchBuildAnalysis>()

  function triggerFetch(id: string, player: number, badge: number | null, debounceMs?: number) {
    void req.run(
      signal => loadMatchBuildAnalysis({ matchId: id, accountId: player, minBadge: badge }, signal),
      {
        debounceMs,
        fallbackError: translate('http.analysisFallback'),
        onError: () => {
          if (req.data.value?.player.accountId !== player)
            req.data.value = null
        },
      },
    )
  }

  function retry() {
    if (!matchId.value || !accountId.value)
      return
    if (enabled && !enabled.value)
      return
    triggerFetch(matchId.value, accountId.value, minBadge.value)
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
      if (!id || !player || !isEnabled) {
        req.reset()
        return
      }

      if (!hasRunInitial) {
        hasRunInitial = true
        triggerFetch(id, player, badge)
        return
      }

      triggerFetch(id, player, badge, FETCH_DEBOUNCE_MS)
    },
    { immediate: true },
  )

  return {
    analysis: req.data,
    loading: req.loading,
    error: req.error,
    retryable: req.retryable,
    retry,
  }
}
