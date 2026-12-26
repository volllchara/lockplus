const STORAGE_KEY = 'lockplus:recent-matches'
const MAX_RECENT = 5

export function useRecentMatches() {
  const recentMatches = ref<string[]>([])

  function load() {
    if (!import.meta.client)
      return
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY)
      if (!raw)
        return
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) {
        recentMatches.value = parsed
          .filter((id): id is string => typeof id === 'string' && /^\d{5,14}$/.test(id))
          .slice(0, MAX_RECENT)
      }
    }
    catch {
      // ignore storage errors
    }
  }

  function record(matchId: string) {
    if (!import.meta.client || !/^\d{5,14}$/.test(matchId))
      return
    const next = [
      matchId,
      ...recentMatches.value.filter(id => id !== matchId),
    ].slice(0, MAX_RECENT)
    recentMatches.value = next
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    }
    catch {
      // ignore storage errors
    }
  }

  onMounted(load)

  return {
    recentMatches,
    record,
  }
}
