import type { H3Event } from 'h3'
import type { CatalogHero, ItemStatEntry, MatchBuildAnalysis } from '~~/shared/types/deadlock'
import { createError, getQuery, getRouterParam } from 'h3'
import { BoundedTtlCache } from '~~/server/utils/cache'
import { fetchPlayerHeroBaseline, fetchRankFilteredHeroAnalytics } from '~~/server/utils/deadlock/analytics'
import { fetchDeadlockCatalog } from '~~/server/utils/deadlock/catalog'
import { CancellableInFlightMap } from '~~/server/utils/deadlock/concurrency'
import { fetchNormalizedMatch } from '~~/server/utils/deadlock/match'
import { projectMatchBuildAnalysis } from '~~/server/utils/dto'
import { createLogger } from '~~/server/utils/logger'
import { DEFAULT_FALLBACK_MIN_BADGE, quantizeBadgeToTier } from '~~/shared/analyzer/ranks'
import { analyzeMatchBuild } from '~~/shared/analyzer/recommend-build'
import { isAbortError } from '~~/shared/utils/abort'

const ANALYSIS_CACHE_TTL_MS = 10 * 60 * 1000
const MAX_CACHED_ANALYSES = 48
const analysisCache = new BoundedTtlCache<MatchBuildAnalysis>(MAX_CACHED_ANALYSES)
const inFlightAnalyses = new CancellableInFlightMap<MatchBuildAnalysis>()
const log = createLogger('api:analyze')

/**
 * Free fallback from Valve's `Hero.popular_items` (already bundled inside `listHeroes()`)
 * if ClickHouse analytics are temporarily unavailable (`503`/`429`).
 */
function buildPopularItemsFallback(hero: CatalogHero | undefined): ItemStatEntry[] {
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
  return [
    ...byId.entries(),
  ].map(([itemId, info]) => {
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

function parseAnalyzeRequest(event: H3Event): {
  rawMatchId: string
  numericMatchId: number
  targetAccountId: number
  explicitBadge: number | null
  cacheKey: string
} {
  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, message: 'Не указан Match ID.' })

  const numericMatchId = Number(id)
  if (!Number.isInteger(numericMatchId) || numericMatchId <= 0) {
    throw createError({
      statusCode: 400,
      message: 'Некорректный Match ID. Введите числовой идентификатор матча (например, 157818363).',
    })
  }

  const query = getQuery(event)
  const targetAccountId = Number(query.player)
  if (!Number.isInteger(targetAccountId) || targetAccountId <= 0) {
    throw createError({
      statusCode: 400,
      message: 'Выберите игрока для анализа билда.',
    })
  }

  const parsedMinBadge = Number(query.minBadge)
  const explicitBadge = Number.isInteger(parsedMinBadge) && parsedMinBadge >= 11 && parsedMinBadge <= 116
    ? parsedMinBadge
    : null
  const badgePart = explicitBadge
    ? String(quantizeBadgeToTier(explicitBadge))
    : 'auto'

  return {
    rawMatchId: id,
    numericMatchId,
    targetAccountId,
    explicitBadge,
    cacheKey: `${numericMatchId}:${targetAccountId}:${badgePart}`,
  }
}

async function computeMatchAnalysis(params: {
  rawMatchId: string
  targetAccountId: number
  explicitBadge: number | null
  cacheKey: string
  signal?: AbortSignal
}): Promise<MatchBuildAnalysis> {
  const startedAt = Date.now()
  const { rawMatchId, targetAccountId, explicitBadge, cacheKey, signal } = params
  const [match, catalog] = await Promise.all([
    fetchNormalizedMatch(rawMatchId, signal),
    fetchDeadlockCatalog(),
  ])

  const targetPlayer = match.players.find(p => p.accountId === targetAccountId)
  if (!targetPlayer) {
    throw createError({
      statusCode: 404,
      message: 'Выбранный игрок не найден в этом матче.',
    })
  }

  const enemies = match.players.filter(p => p.team !== targetPlayer.team)
  const enemyHeroIds = enemies.map(p => p.heroId)
  const laneEnemyHeroIds = targetPlayer.assignedLane > 0
    ? enemies
        .filter(p => p.assignedLane === targetPlayer.assignedLane)
        .map(p => p.heroId)
    : []
  const laneAllyHeroIds = targetPlayer.assignedLane > 0
    ? match.players
        .filter(p => p.team === targetPlayer.team && p.assignedLane === targetPlayer.assignedLane)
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
      signal,
    }),
    fetchPlayerHeroBaseline({
      accountId: targetPlayer.accountId,
      heroId: targetPlayer.heroId,
      gameMode: match.gameMode,
      signal,
    }),
  ])

  const usedPopularFallback = analytics.baselineStats.length === 0
  const baselineItemStats = usedPopularFallback
    ? buildPopularItemsFallback(catalog.heroes[targetPlayer.heroId])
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
    playerBaseline,
    minBadgeUsed: analytics.effectiveMinBadge,
    rankTierExpanded: analytics.rankTierExpanded,
    timeWindowExpanded: analytics.timeWindowExpanded,
  })

  const projected = projectMatchBuildAnalysis(result)
  analysisCache.set(cacheKey, projected, ANALYSIS_CACHE_TTL_MS)
  log.info('Match build analysis computed', {
    matchId: match.matchId,
    heroId: targetPlayer.heroId,
    durationMs: Math.max(0, Date.now() - startedAt),
    usedPopularFallback,
    rankTierExpanded: analytics.rankTierExpanded,
    timeWindowExpanded: analytics.timeWindowExpanded,
  })
  return projected
}

export default defineEventHandler(async (event) => {
  const req = parseAnalyzeRequest(event)
  const cached = analysisCache.get(req.cacheKey)
  if (cached) {
    log.debug('Match build analysis cache hit', { matchId: req.numericMatchId, cacheKey: req.cacheKey })
    return cached
  }

  const clientController = new AbortController()
  const onClose = () => {
    if (!event.node.res.writableEnded)
      clientController.abort()
  }
  event.node.req.on('close', onClose)

  try {
    return await inFlightAnalyses.run(
      req.cacheKey,
      upstreamSignal => computeMatchAnalysis({ ...req, signal: upstreamSignal }),
      clientController.signal,
    )
  }
  catch (err: unknown) {
    if (isAbortError(err)) {
      log.debug('Match build analysis aborted by client', { matchId: req.numericMatchId })
      throw createError({ statusCode: 499, statusMessage: 'Client Closed Request' })
    }
    throw err
  }
  finally {
    event.node.req.off('close', onClose)
  }
})
