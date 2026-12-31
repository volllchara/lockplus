import { isValidMatchId } from '~~/shared/utils/search-query'

const COOKIE_KEY = 'lockplus-recent-matches'
const LEGACY_STORAGE_KEY = 'lockplus:recent-matches'
const MAX_RECENT = 5

function sanitizeIds(raw: unknown): string[] {
  if (!Array.isArray(raw))
    return []
  return raw
    .filter((id): id is string => typeof id === 'string' && isValidMatchId(id))
    .slice(0, MAX_RECENT)
}

export function useRecentMatches() {
  const cookie = useCookie<string[]>(COOKIE_KEY, {
    default: () => [],
    maxAge: 60 * 60 * 24 * 365,
    sameSite: 'lax',
    path: '/',
  })

  const recentMatches = computed(() => sanitizeIds(cookie.value))

  function record(matchId: string) {
    if (!isValidMatchId(matchId))
      return
    const current = sanitizeIds(cookie.value)
    cookie.value = [
      matchId,
      ...current.filter(id => id !== matchId),
    ].slice(0, MAX_RECENT)
  }

  onMounted(() => {
    if (!import.meta.client)
      return
    try {
      const legacyRaw = window.localStorage.getItem(LEGACY_STORAGE_KEY)
      if (!legacyRaw)
        return
      if (recentMatches.value.length === 0) {
        const migrated = sanitizeIds(JSON.parse(legacyRaw))
        if (migrated.length > 0)
          cookie.value = migrated
      }
      window.localStorage.removeItem(LEGACY_STORAGE_KEY)
    }
    catch {
      // ignore storage errors
    }
  })

  return {
    recentMatches,
    record,
  }
}
