import type {
  CatalogHero,
  HeroRoleBenchmark,
  ItemStatEntry,
  MatchBuildAnalysis,
  MatchOverviewInteractions,
  MatchOverviewSummary,
  MatchRosterResponse,
} from '~~/shared/types/deadlock'
import { computeEffectiveLaneMap } from '~~/shared/analyzer/coaching-laning'
import { isStandardShopItem } from '~~/shared/analyzer/item-eligibility'
import { buildMatchOverviewInteractions } from '~~/shared/analyzer/match-interactions'
import { buildMatchOverview } from '~~/shared/analyzer/match-overview'
import {
  buildRankFilterOptions,
  computeMedianBadge,
  computeRankRange,
  DEFAULT_FALLBACK_MIN_BADGE,
  quantizeBadgeToTier,
  resolveBadgeInfo,
} from '~~/shared/analyzer/ranks'
import { analyzeMatchBuild } from '~~/shared/analyzer/recommend-build'
import { OVERVIEW_BENCHMARK_TIMEOUT_MS } from '~~/shared/constants/analysis-thresholds'
import { isAbortError } from '~~/shared/utils/abort'
import { createFallbackHero } from '~~/shared/utils/hero-fallback'
import {
  fetchHeroRoleBenchmarks,
  fetchPlayerHeroBaseline,
  fetchRankFilteredHeroAnalytics,
} from './analytics'
import { DeadlockClientError, parsePositiveSafeInt } from './api'
import { BoundedTtlCache } from './cache'
import { fetchDeadlockCatalog } from './catalog'
import { CancellableInFlightMap } from './concurrency'
import { fetchNormalizedMatch } from './match'

const OVERVIEW_CACHE_TTL_MS = 10 * 60 * 1000
const REPLAY_CACHE_TTL_MS = 10 * 60 * 1000
const ANALYSIS_CACHE_TTL_MS = 10 * 60 * 1000
const PARTIAL_ANALYSIS_TTL_MS = 90 * 1000

const overviewCache = new BoundedTtlCache<MatchOverviewSummary>(32)
const replayCache = new BoundedTtlCache<MatchOverviewInteractions>(24)
const analysisCache = new BoundedTtlCache<MatchBuildAnalysis>(48)
const inFlightAnalyses = new CancellableInFlightMap<MatchBuildAnalysis>()

function buildPopularItemsFallback(
  hero: CatalogHero | undefined,
  itemsById: Record<number, import('~~/shared/types/deadlock').CatalogItem>,
  maxAllowedTier: number,
): ItemStatEntry[] {
  if (!hero?.popularItems)
    return []
  const byId = new Map<number, { pickPct: number, winratePct: number, avgBuyTimeS: number }>()
  const buckets: Array<[typeof hero.popularItems.early, number]> = [
    [hero.popularItems.early, 420],
    [hero.popularItems.mid, 960],
    [hero.popularItems.late, 1620],
  ]

  for (const [list, buyTimeS] of buckets) {
    for (const entry of list) {
      if (!isStandardShopItem(itemsById[entry.itemId], maxAllowedTier))
        continue
      const prev = byId.get(entry.itemId)
      if (!prev || entry.pickPct > prev.pickPct) {
        byId.set(entry.itemId, {
          pickPct: entry.pickPct,
          winratePct: entry.winratePct,
          avgBuyTimeS: buyTimeS,
        })
      }
    }
  }

  const syntheticTotal = 1000
  return Array.from(byId.entries()).map(([itemId, info]) => {
    const matches = Math.max(10, Math.round((info.pickPct / 100) * syntheticTotal))
    const wins = Math.round(matches * (info.winratePct / 100))
    return {
      itemId,
      wins,
      losses: Math.max(0, matches - wins),
      matches,
      sold: 0,
      avgBuyTimeS: info.avgBuyTimeS,
      avgSellTimeS: 0,
    }
  })
}

async function fetchBenchmarksWithSoftBudget(params: {
  requestedMinBadge: number
  gameMode: number
  latestBigPatchTs?: number | null
  signal?: AbortSignal
}): Promise<Record<number, HeroRoleBenchmark> | null> {
  let timer: ReturnType<typeof setTimeout> | null = null
  let settledByTimeout = false

  const timeoutPromise = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      settledByTimeout = true
      resolve(null)
    }, OVERVIEW_BENCHMARK_TIMEOUT_MS)
  })

  try {
    // Allow background warm-up to finish even if soft timeout wins, unless caller aborted
    const benchPromise = fetchHeroRoleBenchmarks(params).catch((err: unknown) => {
      if (isAbortError(err) && !settledByTimeout)
        throw err
      return null
    })
    return await Promise.race([benchPromise, timeoutPromise])
  }
  finally {
    if (timer)
      clearTimeout(timer)
  }
}

export async function loadMatchRosterAndOverview(
  rawId: string,
  signal?: AbortSignal,
): Promise<MatchRosterResponse> {
  const [match, catalog] = await Promise.all([
    fetchNormalizedMatch(rawId, signal),
    fetchDeadlockCatalog(),
  ])

  const playerEffectiveBadges = match.players.map(p => p.rankBadge ?? p.currentRankBadge ?? null)
  const fallbackLobbyBadge = match.averageBadge === null
    ? computeMedianBadge(playerEffectiveBadges)
    : null
  const displayMatchBadge = match.averageBadge ?? fallbackLobbyBadge
  const matchRank = displayMatchBadge
    ? resolveBadgeInfo(displayMatchBadge, catalog.ranks)
    : null
  const matchRankSource = match.averageBadge !== null
    ? 'match' as const
    : fallbackLobbyBadge !== null
      ? 'current' as const
      : null

  const teamRanks: [
    ReturnType<typeof resolveBadgeInfo> | null,
    ReturnType<typeof resolveBadgeInfo> | null,
  ] = [
    match.teamAverageBadges?.[0]
      ? resolveBadgeInfo(match.teamAverageBadges[0], catalog.ranks)
      : null,
    match.teamAverageBadges?.[1]
      ? resolveBadgeInfo(match.teamAverageBadges[1], catalog.ranks)
      : null,
  ]

  const rawRankRange = computeRankRange(playerEffectiveBadges)
  const rankRange = rawRankRange
    ? {
        min: resolveBadgeInfo(rawRankRange.minBadge, catalog.ranks),
        max: resolveBadgeInfo(rawRankRange.maxBadge, catalog.ranks),
      }
    : null

  const heroBenchmarks = await fetchBenchmarksWithSoftBudget({
    requestedMinBadge: match.averageBadge ?? DEFAULT_FALLBACK_MIN_BADGE,
    gameMode: match.gameMode,
    latestBigPatchTs: catalog.latestBigPatchTs,
    signal,
  })

  const hasBenchmarks = heroBenchmarks !== null && Object.keys(heroBenchmarks).length > 0
  const overviewKey = `${match.matchId}:${hasBenchmarks ? 'bench' : 'local'}`
  let overview = overviewCache.get(overviewKey)
  if (!overview) {
    overview = buildMatchOverview({
      match,
      catalog,
      heroBenchmarks,
    })
    overviewCache.set(overviewKey, overview, OVERVIEW_CACHE_TTL_MS)
  }

  return {
    matchId: match.matchId,
    durationS: match.durationS,
    startTime: match.startTime,
    winningTeam: match.winningTeam,
    gameMode: match.gameMode,
    matchMode: match.matchMode,
    matchRank,
    matchRankSource,
    teamRanks,
    rankRange,
    rankOptions: buildRankFilterOptions(catalog.ranks),
    players: match.players.map((p) => {
      const hero = catalog.heroes[p.heroId] ?? createFallbackHero(p.heroId)
      const effectiveBadge = p.rankBadge ?? p.currentRankBadge ?? null
      const rankSource = p.rankBadge !== null
        ? 'match' as const
        : p.currentRankBadge
          ? 'current' as const
          : null
      return {
        accountId: p.accountId,
        personaName: p.personaName,
        avatarUrl: p.avatarUrl,
        team: p.team,
        kills: p.kills,
        deaths: p.deaths,
        assists: p.assists,
        netWorth: p.netWorth,
        lastHits: p.lastHits,
        itemCount: new Set(
          p.items
            .filter(i => i.soldTimeS === 0 && isStandardShopItem(catalog.items[i.itemId], match.gameMode === 4
              ? 5
              : 4))
            .map(i => i.itemId),
        ).size,
        rank: effectiveBadge
          ? resolveBadgeInfo(effectiveBadge, catalog.ranks)
          : null,
        rankSource,
        hero: {
          id: hero.id,
          name: hero.name,
          cardImage: hero.cardImage,
          smallImage: hero.smallImage,
          backgroundImage: hero.backgroundImage,
          accentColor: hero.accentColor ?? null,
        },
      }
    }),
    overview,
  }
}

export async function loadMatchReplay(
  rawId: string,
  signal?: AbortSignal,
): Promise<MatchOverviewInteractions> {
  const numericId = parsePositiveSafeInt(
    rawId,
    'Некорректный Match ID. Введите числовой идентификатор матча (например, 157818363).',
  )
  const cacheKey = String(numericId)
  const cached = replayCache.get(cacheKey)
  if (cached)
    return cached

  const [match, catalog] = await Promise.all([
    fetchNormalizedMatch(cacheKey, signal),
    fetchDeadlockCatalog(),
  ])

  const replay = buildMatchOverviewInteractions({ match, catalog })
  replayCache.set(cacheKey, replay, REPLAY_CACHE_TTL_MS)
  return replay
}

export async function loadMatchBuildAnalysis(
  params: {
    matchId: string
    accountId: number
    minBadge: number | null
  },
  signal?: AbortSignal,
): Promise<MatchBuildAnalysis> {
  const numericMatchId = parsePositiveSafeInt(
    params.matchId,
    'Некорректный Match ID. Введите числовой идентификатор матча (например, 157818363).',
  )
  const targetAccountId = parsePositiveSafeInt(
    params.accountId,
    'Выберите игрока для анализа билда.',
  )
  const explicitBadge = params.minBadge !== null
    && Number.isInteger(params.minBadge)
    && params.minBadge >= 11
    && params.minBadge <= 116
    ? params.minBadge
    : null
  const badgePart = explicitBadge
    ? String(quantizeBadgeToTier(explicitBadge))
    : 'auto'
  const cacheKey = `${numericMatchId}:${targetAccountId}:${badgePart}`

  const cached = analysisCache.get(cacheKey)
  if (cached)
    return cached

  return inFlightAnalyses.run(
    cacheKey,
    async (upstreamSignal): Promise<MatchBuildAnalysis> => {
      const [match, catalog] = await Promise.all([
        fetchNormalizedMatch(String(numericMatchId), upstreamSignal),
        fetchDeadlockCatalog(),
      ])

      const targetPlayer = match.players.find(p => p.accountId === targetAccountId)
      if (!targetPlayer) {
        throw new DeadlockClientError(404, 'Выбранный игрок не найден в этом матче.')
      }

      const enemies = match.players.filter(p => p.team !== targetPlayer.team)
      const enemyHeroIds = enemies.map(p => p.heroId)
      const effectiveLaneByAccount = computeEffectiveLaneMap(match)
      const targetLane = effectiveLaneByAccount.get(targetPlayer.accountId) ?? targetPlayer.assignedLane
      const laneEnemyHeroIds = targetLane > 0
        ? enemies
            .filter(p => (effectiveLaneByAccount.get(p.accountId) ?? p.assignedLane) === targetLane)
            .map(p => p.heroId)
        : []
      const laneAllyHeroIds = targetLane > 0
        ? match.players
            .filter(p => p.team === targetPlayer.team && (effectiveLaneByAccount.get(p.accountId) ?? p.assignedLane) === targetLane)
            .map(p => p.heroId)
        : []

      const [analytics, playerBaseline] = await Promise.all([
        fetchRankFilteredHeroAnalytics({
          heroId: targetPlayer.heroId,
          requestedMinBadge: explicitBadge ?? match.averageBadge ?? DEFAULT_FALLBACK_MIN_BADGE,
          enemyHeroIds,
          laneEnemyHeroIds,
          laneAllyHeroIds,
          gameMode: match.gameMode,
          latestBigPatchTs: catalog.latestBigPatchTs,
          signal: upstreamSignal,
        }),
        fetchPlayerHeroBaseline({
          accountId: targetPlayer.accountId,
          heroId: targetPlayer.heroId,
          gameMode: match.gameMode,
          signal: upstreamSignal,
        }),
      ])

      const usedPopularFallback = analytics.baselineStats.length === 0
      const maxAllowedTier = match.gameMode === 4
        ? 5
        : 4
      const baselineItemStats = usedPopularFallback
        ? buildPopularItemsFallback(catalog.heroes[targetPlayer.heroId], catalog.items, maxAllowedTier)
        : analytics.baselineStats

      const result = analyzeMatchBuild({
        match,
        targetAccountId,
        catalog,
        baselineItemStats,
        matchupItemStats: analytics.matchupStats,
        enemyBucketStats: analytics.enemyBucketStats,
        laneItemStats: analytics.laneStats,
        flowData: analytics.flowData,
        pairStats: analytics.pairStats,
        wpaStats: analytics.wpaStats,
        stateWpaStats: analytics.stateWpaStats,
        performanceCurve: analytics.performanceCurve,
        abilityMaxFirstStats: analytics.abilityMaxFirstStats,
        abilityOrderTree: analytics.abilityOrderTree,
        imbuedAbilityStats: analytics.imbuedAbilityStats,
        buffAnalytics: analytics.buffAnalytics,
        metricsBenchmarks: analytics.metricsBenchmarks,
        laneMatchupBenchmark: analytics.laneMatchupBenchmark,
        heroCounterStats: analytics.heroCounterStats,
        playerBaseline,
        minBadgeUsed: analytics.effectiveMinBadge,
        rankTierExpanded: analytics.rankTierExpanded,
        timeWindowExpanded: analytics.timeWindowExpanded,
      })

      const ttlMs = usedPopularFallback || analytics.hadPartialFailure
        ? PARTIAL_ANALYSIS_TTL_MS
        : ANALYSIS_CACHE_TTL_MS
      analysisCache.set(cacheKey, result, ttlMs)
      return result
    },
    signal,
  )
}
