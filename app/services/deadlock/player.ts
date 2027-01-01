import type {
  HeroStats,
  MateStats,
  PlayerMatchHistoryEntry,
  RankResponse,
  SteamProfile,
} from 'deadlock_api_client'
import type {
  DeadlockCatalog,
  HeroRoleBenchmark,
  PlayerProfileSummary,
  PlayerRecentMatchItem,
  PlayerRecentPerformance,
  PlayerSearchResult,
  PlayerTeammateSummary,
} from '~~/shared/types/deadlock'
import {
  computePlayerRecentPerformance,
  selectRecentStandardMatches,
} from '~~/shared/analyzer/player-performance'
import {
  buildPlayerOverviewStats,
  buildPlayerRankProgress,
  buildPlayerTopHeroes,
  extractAvailableMatchModes,
  normalizePlayerMatchHistory,
} from '~~/shared/analyzer/player-summary'
import {
  DEFAULT_FALLBACK_MIN_BADGE,
  quantizeBadgeToTier,
  resolveBadgeInfo,
} from '~~/shared/analyzer/ranks'
import { isAbortError } from '~~/shared/utils/abort'
import {
  extractDirectAccountId,
  parsePlayerSearchQuery,
  sanitizeHttpsImageUrl,
  sanitizeSteamProfileUrl,
} from '~~/shared/utils/search-query'
import { quantizeMinTimestampDays } from '~~/shared/utils/time'
import { translate } from '~/utils/i18n'
import { fetchHeroRoleBenchmarks } from './analytics'
import { DeadlockClientError, getApiClients, parsePositiveSafeInt, runApiCall } from './api'
import { BoundedTtlCache } from './cache'
import { fetchDeadlockCatalog } from './catalog'
import { CancellableInFlightMap, withClickhouseSlot } from './concurrency'

const SEARCH_TTL_MS = 3 * 60 * 1000
const PROFILE_TTL_MS = 5 * 60 * 1000
const PARTIAL_PROFILE_TTL_MS = 90 * 1000
const DEFAULT_SEARCH_LIMIT = 8
const TEAMMATES_WINDOW_DAYS = 90
const TEAMMATES_LIMIT = 6

function getPlayerNotFoundMessage(): string {
  return translate('api.playerNotFound')
}

const searchCache = new BoundedTtlCache<PlayerSearchResult[]>(64)
const profileCache = new BoundedTtlCache<PlayerProfileSummary>(24)

const inFlightSearch = new CancellableInFlightMap<PlayerSearchResult[]>()
const inFlightProfiles = new CancellableInFlightMap<PlayerProfileSummary>()

function mapSteamProfileToSearchResult(profile: SteamProfile): PlayerSearchResult {
  return {
    accountId: profile.account_id,
    personaName: profile.personaname?.trim() || translate('playerFallback', { id: profile.account_id }),
    avatarUrl: sanitizeHttpsImageUrl(profile.avatarmedium || profile.avatar),
    countryCode: profile.countrycode?.trim() || null,
    profileUrl: sanitizeSteamProfileUrl(profile.profileurl),
    matchesPlayedLast30d: Math.max(0, profile.matches_played_last_30d ?? 0),
  }
}

async function fetchSteamByIdsSafe(
  accountIds: number[],
  signal?: AbortSignal,
): Promise<{ profiles: SteamProfile[], failed: boolean }> {
  if (accountIds.length === 0)
    return { profiles: [], failed: false }
  try {
    const clients = getApiClients()
    const profiles = await runApiCall(() => clients.steam.steam({ accountIds }, { signal }), {
      notFoundMessage: getPlayerNotFoundMessage(),
    })
    return { profiles, failed: false }
  }
  catch (err: unknown) {
    if (isAbortError(err))
      throw err
    return { profiles: [], failed: true }
  }
}

async function fetchSteamSearchWithFallback(
  query: string,
  limit: number,
  signal?: AbortSignal,
): Promise<SteamProfile[]> {
  const clients = getApiClients()
  const active = await runApiCall(() =>
    clients.steam.steamSearch(
      {
        searchQuery: query,
        limit,
        minMatchesPlayedLast30d: 5,
      },
      { signal },
    ),
  )
  if (active.length > 0)
    return active

  return runApiCall(() =>
    clients.steam.steamSearch(
      {
        searchQuery: query,
        limit,
        minMatchesPlayedLast30d: 0,
      },
      { signal },
    ),
  )
}

function deduplicateProfiles(primary: SteamProfile[], secondary: SteamProfile[], limit: number): SteamProfile[] {
  const seen = new Set<number>()
  const merged: SteamProfile[] = []
  for (const list of [primary, secondary]) {
    for (const p of list) {
      if (!Number.isInteger(p.account_id) || p.account_id <= 0 || seen.has(p.account_id))
        continue
      seen.add(p.account_id)
      merged.push(p)
      if (merged.length >= limit)
        return merged
    }
  }
  return merged
}

async function resolveSearchCandidateProfiles(
  parsed: Exclude<ReturnType<typeof parsePlayerSearchQuery>, { kind: 'empty' }>,
  signal?: AbortSignal,
): Promise<{ profiles: SteamProfile[], failed: boolean }> {
  if (parsed.kind === 'direct_account')
    return fetchSteamByIdsSafe([parsed.accountId], signal)

  if (parsed.kind === 'numeric_candidate') {
    let searchError: unknown = null
    const [directResult, searchedProfiles] = await Promise.all([
      fetchSteamByIdsSafe([parsed.accountId], signal),
      fetchSteamSearchWithFallback(parsed.raw, DEFAULT_SEARCH_LIMIT, signal).catch((err: unknown) => {
        if (isAbortError(err))
          throw err
        searchError = err
        return [] as SteamProfile[]
      }),
    ])
    if (directResult.failed && searchError)
      throw searchError
    return {
      profiles: deduplicateProfiles(directResult.profiles, searchedProfiles, DEFAULT_SEARCH_LIMIT),
      failed: directResult.failed || Boolean(searchError),
    }
  }

  const profiles = await fetchSteamSearchWithFallback(parsed.query, DEFAULT_SEARCH_LIMIT, signal)
  return { profiles, failed: false }
}

export async function searchPlayers(
  rawQuery: string,
  options?: { limit?: number, signal?: AbortSignal },
): Promise<PlayerSearchResult[]> {
  const limit = Math.max(1, Math.min(DEFAULT_SEARCH_LIMIT, options?.limit ?? DEFAULT_SEARCH_LIMIT))
  const parsed = parsePlayerSearchQuery(rawQuery)
  if (parsed.kind === 'empty')
    return []
  if (parsed.kind === 'text' && parsed.query.length < 2)
    return []

  const cacheKey = parsed.kind === 'direct_account'
    ? `id:${parsed.accountId}`
    : parsed.kind === 'numeric_candidate'
      ? `num:${parsed.accountId}`
      : `q:${parsed.query.toLowerCase()}`

  const cached = searchCache.get(cacheKey)
  if (cached)
    return cached.slice(0, limit)

  const allResults = await inFlightSearch.run(
    cacheKey,
    async (upstreamSignal): Promise<PlayerSearchResult[]> => {
      const { profiles, failed } = await resolveSearchCandidateProfiles(parsed, upstreamSignal)

      if (profiles.length === 0) {
        if (parsed.kind === 'direct_account') {
          const fallback: PlayerSearchResult = {
            accountId: parsed.accountId,
            personaName: translate('playerFallback', { id: parsed.accountId }),
            avatarUrl: null,
            countryCode: null,
            profileUrl: null,
            matchesPlayedLast30d: 0,
          }
          if (!failed)
            searchCache.set(cacheKey, [fallback], SEARCH_TTL_MS)
          return [fallback]
        }
        if (!failed)
          searchCache.set(cacheKey, [], 60_000)
        return []
      }

      const results = profiles.map(mapSteamProfileToSearchResult)
      if (!failed)
        searchCache.set(cacheKey, results, SEARCH_TTL_MS)
      return results
    },
    options?.signal,
  )

  return allResults.slice(0, limit)
}

async function fetchRecentTeammatesSafe(
  accountId: number,
  signal?: AbortSignal,
): Promise<{ teammates: PlayerTeammateSummary[], windowDays: number | null, failed: boolean }> {
  try {
    const clients = getApiClients()
    const minUnixTimestamp = quantizeMinTimestampDays(TEAMMATES_WINDOW_DAYS)
    let isRecentWindow = true
    let rawMates = await withClickhouseSlot(
      () => runApiCall(() =>
        clients.players.mateStats(
          {
            accountId,
            minUnixTimestamp,
            minMatchesPlayed: 2,
          },
          { signal },
        ),
      ),
      signal,
    )

    if (rawMates.length === 0) {
      isRecentWindow = false
      rawMates = await withClickhouseSlot(
        () => runApiCall(() =>
          clients.players.mateStats(
            {
              accountId,
              minMatchesPlayed: 2,
            },
            { signal },
          ),
        ),
        signal,
      )
    }

    const topMates = rawMates
      .filter((m: MateStats) => m.mate_id > 0 && m.mate_id !== accountId && m.matches_played >= 2)
      .sort((a, b) => (b.matches_played - a.matches_played) || (b.wins - a.wins))
      .slice(0, TEAMMATES_LIMIT)

    if (topMates.length === 0)
      return { teammates: [], windowDays: null, failed: false }

    const { profiles: mateProfiles, failed: steamFailed } = await fetchSteamByIdsSafe(
      topMates.map(m => m.mate_id),
      signal,
    )
    const profileById = new Map(mateProfiles.map(p => [p.account_id, p]))

    const teammates: PlayerTeammateSummary[] = topMates.map((m) => {
      const profile = profileById.get(m.mate_id)
      const matchesPlayed = Math.max(1, m.matches_played)
      const wins = Math.min(matchesPlayed, Math.max(0, m.wins))
      const losses = Math.max(0, matchesPlayed - wins)
      return {
        accountId: m.mate_id,
        personaName: profile?.personaname?.trim() || translate('playerFallback', { id: m.mate_id }),
        avatarUrl: sanitizeHttpsImageUrl(profile?.avatarmedium || profile?.avatar),
        matchesPlayed,
        wins,
        losses,
        winRatePct: Number(((wins / matchesPlayed) * 100).toFixed(1)),
        isRecentWindow,
      }
    })

    return {
      teammates,
      windowDays: isRecentWindow
        ? TEAMMATES_WINDOW_DAYS
        : null,
      failed: steamFailed,
    }
  }
  catch (err: unknown) {
    if (isAbortError(err))
      throw err
    return { teammates: [], windowDays: null, failed: true }
  }
}

async function fetchRecentPerformanceSafe(params: {
  accountId: number
  recentMatches: readonly PlayerRecentMatchItem[]
  rankBadge: number | null
  catalog: DeadlockCatalog
  signal?: AbortSignal
}): Promise<{ performance: PlayerRecentPerformance | null, failed: boolean }> {
  const { accountId, recentMatches, rankBadge, catalog, signal } = params
  const windowMatches = selectRecentStandardMatches(recentMatches, 20)
  if (windowMatches.length === 0)
    return { performance: null, failed: false }

  const standardMatches = windowMatches.filter(m => m.modeCategory !== 'brawl')
  if (standardMatches.length === 0) {
    return {
      performance: computePlayerRecentPerformance({
        recentMatches,
        recentHeroStats: [],
        heroBenchmarks: null,
        benchmarkRankLabel: null,
      }),
      failed: false,
    }
  }

  const minMatchId = standardMatches.reduce(
    (min, m) => Math.min(min, m.matchId),
    standardMatches[0]!.matchId,
  )
  const targetBadge = quantizeBadgeToTier(rankBadge ?? DEFAULT_FALLBACK_MIN_BADGE)
  const rankInfo = resolveBadgeInfo(targetBadge, catalog.ranks)
  const benchmarkRankLabel = `${rankInfo.tierName} I+`

  const clients = getApiClients()
  let failed = false
  const [recentHeroStats, heroBenchmarks] = await Promise.all([
    withClickhouseSlot(
      () => runApiCall(() =>
        clients.players.playerHeroStats(
          {
            accountIds: [accountId],
            minMatchId,
            gameMode: 'normal',
          },
          { signal },
        ),
      ),
      signal,
    ).catch((err: unknown) => {
      if (isAbortError(err))
        throw err
      failed = true
      return [] as HeroStats[]
    }),
    fetchHeroRoleBenchmarks({
      requestedMinBadge: targetBadge,
      gameMode: 1,
      latestBigPatchTs: catalog.latestBigPatchTs,
      signal,
    }).catch((err: unknown) => {
      if (isAbortError(err))
        throw err
      failed = true
      return null as Record<number, HeroRoleBenchmark> | null
    }),
  ])

  return {
    performance: computePlayerRecentPerformance({
      recentMatches,
      recentHeroStats,
      heroBenchmarks,
      benchmarkRankLabel,
    }),
    failed,
  }
}

function parseAccountIdParam(rawAccountId: string | number): number {
  const asString = String(rawAccountId ?? '').trim()
  const direct = extractDirectAccountId(asString)
  if (direct !== null)
    return direct
  return parsePositiveSafeInt(
    asString,
    translate('api.invalidPlayerId'),
  )
}

export async function loadPlayerProfile(
  rawAccountId: string | number,
  signal?: AbortSignal,
): Promise<PlayerProfileSummary> {
  const accountId = parseAccountIdParam(rawAccountId)
  const cacheKey = String(accountId)

  const cached = profileCache.get(cacheKey)
  if (cached)
    return cached

  return inFlightProfiles.run(
    cacheKey,
    async (upstreamSignal): Promise<PlayerProfileSummary> => {
      const clients = getApiClients()
      let hadPartialFailure = false
      let fatalError: unknown = null

      const captureOptional = <T>(fallback: T, recordError = false) => (err: unknown): T => {
        if (isAbortError(err))
          throw err
        hadPartialFailure = true
        if (recordError && !fatalError)
          fatalError = err
        return fallback
      }

      const catalogPromise = fetchDeadlockCatalog()
      const steamPromise = runApiCall(() => clients.steam.steam({
        accountIds: [accountId],
      }, { signal: upstreamSignal }), {
        notFoundMessage: getPlayerNotFoundMessage(),
      }).catch(captureOptional([] as SteamProfile[], true))
      const rankPromise = runApiCall(() => clients.players.rank({ accountId }, { signal: upstreamSignal }), {
        notFoundMessage: getPlayerNotFoundMessage(),
      }).catch(captureOptional(null as RankResponse | null))
      const matchHistoryPromise = withClickhouseSlot(
        () => runApiCall(
          () => clients.players.matchHistory({ accountId }, { signal: upstreamSignal }),
          {
            notFoundMessage: getPlayerNotFoundMessage(),
          },
        ),
        upstreamSignal,
      ).catch(captureOptional([] as PlayerMatchHistoryEntry[], true))
      const heroStatsPromise = withClickhouseSlot(
        () => runApiCall(
          () => clients.players.playerHeroStats({
            accountIds: [accountId],
          }, { signal: upstreamSignal }),
          {
            notFoundMessage: getPlayerNotFoundMessage(),
          },
        ),
        upstreamSignal,
      ).catch(captureOptional([] as HeroStats[]))
      const matesPromise = fetchRecentTeammatesSafe(accountId, upstreamSignal)

      // Start 20-game performance fetch as soon as catalog, rank, and match history settle
      // without waiting for slower teammates or all-time hero stats queries.
      const [catalog, rankResponse, rawMatchHistory] = await Promise.all([
        catalogPromise,
        rankPromise,
        matchHistoryPromise,
      ])

      const recentMatches = normalizePlayerMatchHistory(rawMatchHistory, catalog.heroes)
      const hasRankBadge = typeof rankResponse?.badge === 'number' && rankResponse.badge >= 11

      const performancePromise = fetchRecentPerformanceSafe({
        accountId,
        recentMatches,
        rankBadge: hasRankBadge
          ? rankResponse!.badge
          : null,
        catalog,
        signal: upstreamSignal,
      })

      const [steamProfiles, rawHeroStats, matesResult, perfResult] = await Promise.all([
        steamPromise,
        heroStatsPromise,
        matesPromise,
        performancePromise,
      ])

      if (matesResult.failed || perfResult.failed)
        hadPartialFailure = true

      const profile = steamProfiles.find(p => p.account_id === accountId) ?? steamProfiles[0] ?? null
      const hasAnyData = Boolean(
        profile
        || (rankResponse && (rankResponse.badge > 0 || rankResponse.last_match))
        || rawMatchHistory.length > 0
        || rawHeroStats.length > 0,
      )

      if (!hasAnyData) {
        if (fatalError instanceof DeadlockClientError && fatalError.statusCode !== 404)
          throw fatalError
        throw new DeadlockClientError(404, getPlayerNotFoundMessage())
      }

      const stats = buildPlayerOverviewStats(rawHeroStats, recentMatches)
      const topHeroes = buildPlayerTopHeroes(rawHeroStats, recentMatches, catalog.heroes, 5)
      const availableModes = extractAvailableMatchModes(recentMatches)

      const rank = hasRankBadge
        ? resolveBadgeInfo(rankResponse!.badge, catalog.ranks)
        : resolveBadgeInfo(0, catalog.ranks)

      const summary: PlayerProfileSummary = {
        accountId,
        personaName: profile?.personaname?.trim() || translate('playerFallback', { id: accountId }),
        avatarUrl: sanitizeHttpsImageUrl(profile?.avatarfull || profile?.avatarmedium || profile?.avatar),
        profileUrl: sanitizeSteamProfileUrl(profile?.profileurl),
        countryCode: profile?.countrycode?.trim() || null,
        matchesPlayedLast30d: typeof profile?.matches_played_last_30d === 'number'
          ? profile.matches_played_last_30d
          : null,
        rank,
        rankIsUnranked: !hasRankBadge,
        rankProgress: buildPlayerRankProgress(rankResponse),
        stats,
        topHeroes,
        recentMatches,
        availableModes,
        teammates: matesResult.teammates,
        teammatesWindowDays: matesResult.windowDays,
        recentPerformance: perfResult.performance,
        hadPartialFailure,
      }

      profileCache.set(
        cacheKey,
        summary,
        hadPartialFailure
          ? PARTIAL_PROFILE_TTL_MS
          : PROFILE_TTL_MS,
      )
      return summary
    },
    signal,
  )
}
