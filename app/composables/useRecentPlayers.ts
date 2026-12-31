import { sanitizeHttpsImageUrl } from '~~/shared/utils/search-query'

export interface RecentPlayerEntry {
  accountId: number
  personaName: string
  avatarUrl: string | null
}

const COOKIE_KEY = 'lockplus-recent-players'
const MAX_RECENT_PLAYERS = 5
const MAX_NAME_LEN = 32

function sanitizeEntry(raw: unknown): RecentPlayerEntry | null {
  if (!raw || typeof raw !== 'object')
    return null
  const rec = raw as Record<string, unknown>
  const accountId = Number(rec.accountId)
  if (!Number.isSafeInteger(accountId) || accountId <= 0)
    return null

  const rawName = typeof rec.personaName === 'string'
    ? rec.personaName.trim()
    : ''
  const personaName = (rawName || `Игрок #${accountId}`).slice(0, MAX_NAME_LEN)
  const avatarUrl = sanitizeHttpsImageUrl(
    typeof rec.avatarUrl === 'string'
      ? rec.avatarUrl
      : null,
  )

  return {
    accountId,
    personaName,
    avatarUrl,
  }
}

function sanitizePlayers(raw: unknown): RecentPlayerEntry[] {
  if (!Array.isArray(raw))
    return []
  const seen = new Set<number>()
  const result: RecentPlayerEntry[] = []
  for (const item of raw) {
    const clean = sanitizeEntry(item)
    if (!clean || seen.has(clean.accountId))
      continue
    seen.add(clean.accountId)
    result.push(clean)
    if (result.length >= MAX_RECENT_PLAYERS)
      break
  }
  return result
}

export function useRecentPlayers() {
  const cookie = useCookie<RecentPlayerEntry[]>(COOKIE_KEY, {
    default: () => [],
    maxAge: 60 * 60 * 24 * 365,
    sameSite: 'lax',
    path: '/',
  })

  const recentPlayers = computed(() => sanitizePlayers(cookie.value))

  function record(entry: {
    accountId: number
    personaName?: string | null
    avatarUrl?: string | null
  }) {
    const clean = sanitizeEntry({
      accountId: entry.accountId,
      personaName: entry.personaName,
      avatarUrl: entry.avatarUrl,
    })
    if (!clean)
      return

    const current = sanitizePlayers(cookie.value)
    const prev = current.find(p => p.accountId === clean.accountId)
    const merged: RecentPlayerEntry = {
      accountId: clean.accountId,
      personaName: entry.personaName?.trim()
        ? clean.personaName
        : (prev?.personaName ?? clean.personaName),
      avatarUrl: clean.avatarUrl ?? prev?.avatarUrl ?? null,
    }

    cookie.value = [
      merged,
      ...current.filter(p => p.accountId !== clean.accountId),
    ].slice(0, MAX_RECENT_PLAYERS)
  }

  function remove(accountId: number) {
    cookie.value = sanitizePlayers(cookie.value).filter(p => p.accountId !== accountId)
  }

  function clear() {
    cookie.value = []
  }

  return {
    recentPlayers,
    record,
    remove,
    clear,
  }
}
