const STEAM_ID64_BASE = 76561197960265728n
const MAX_ACCOUNT_ID = 0xFFFFFFFFn
const MATCH_ID_RE = /^\d{5,14}$/
const STEAM_ID64_RE = /^7656119\d{10}$/
const STEAM_PROFILE_URL_RE = /^(?:https?:\/\/)?(?:www\.)?steamcommunity\.com\/profiles\/(7656119\d{10})(?:\/.*)?$/i
const STEAM_ID3_BRACKET_RE = /^\[?U:1:(\d{1,10})\]?$/i
const ACCOUNT_ID_RE = /^\d{1,10}$/
const SAFE_STEAM_PROFILE_URL_RE = /^https:\/\/steamcommunity\.com\/(?:profiles|id)\/[\w.-]+\/?$/

export type ParsedPlayerQuery
  = | { kind: 'empty' }
    | { kind: 'direct_account', accountId: number, raw: string }
    | { kind: 'numeric_candidate', accountId: number, raw: string }
    | { kind: 'text', query: string }

export function isValidMatchId(raw: string): boolean {
  return MATCH_ID_RE.test(raw.trim())
}

export function steamId64ToAccountId(raw: string): number | null {
  const cleaned = raw.trim()
  if (!STEAM_ID64_RE.test(cleaned))
    return null

  try {
    const steam64 = BigInt(cleaned)
    const accountId = steam64 - STEAM_ID64_BASE
    if (accountId <= 0n || accountId > MAX_ACCOUNT_ID)
      return null
    return Number(accountId)
  }
  catch {
    return null
  }
}

export function extractDirectAccountId(raw: string): number | null {
  const cleaned = raw.trim()
  if (!cleaned)
    return null

  const urlMatch = cleaned.match(STEAM_PROFILE_URL_RE)
  if (urlMatch?.[1])
    return steamId64ToAccountId(urlMatch[1])

  const bracketMatch = cleaned.match(STEAM_ID3_BRACKET_RE)
  if (bracketMatch?.[1]) {
    const parsed = Number(bracketMatch[1])
    return Number.isSafeInteger(parsed) && parsed > 0 && parsed <= Number(MAX_ACCOUNT_ID)
      ? parsed
      : null
  }

  return steamId64ToAccountId(cleaned)
}

export function parsePlayerSearchQuery(raw: string): ParsedPlayerQuery {
  const cleaned = raw.trim()
  if (!cleaned)
    return { kind: 'empty' }

  const directId = extractDirectAccountId(cleaned)
  if (directId !== null)
    return { kind: 'direct_account', accountId: directId, raw: cleaned }

  if (ACCOUNT_ID_RE.test(cleaned)) {
    const parsed = Number(cleaned)
    if (Number.isSafeInteger(parsed) && parsed > 0 && parsed <= Number(MAX_ACCOUNT_ID))
      return { kind: 'numeric_candidate', accountId: parsed, raw: cleaned }
  }

  return { kind: 'text', query: cleaned }
}

export function sanitizeSteamProfileUrl(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string')
    return null
  const trimmed = raw.trim()
  if (!SAFE_STEAM_PROFILE_URL_RE.test(trimmed))
    return null
  return trimmed
}

export function sanitizeHttpsImageUrl(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string')
    return null
  const trimmed = raw.trim()
  if (!trimmed.startsWith('https://'))
    return null
  return trimmed
}
