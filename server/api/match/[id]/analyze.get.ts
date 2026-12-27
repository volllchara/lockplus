import type { H3Event } from 'h3'
import type { CatalogHero, ItemStatEntry, MatchBuildAnalysis } from '~~/shared/types/deadlock'
import { createError, getQuery, getRouterParam } from 'h3'
import { BoundedTtlCache } from '~~/server/utils/cache'
import {
  fetchDeadlockCatalog,
  fetchNormalizedMatch,
  fetchRankFilteredHeroAnalytics,
  isAbortError,
  quantizeBadgeToTier,
  raceWithAbort,
} from '~~/server/utils/deadlock-client'
import { DEFAULT_FALLBACK_MIN_BADGE } from '~~/shared/analyzer/ranks'
import { analyzeMatchBuild } from '~~/shared/analyzer/recommend-build'

const ANALYSIS_CACHE_TTL_MS = 10 * 60 * 1000
const MAX_CACHED_ANALYSES = 48
const analysisCache = new BoundedTtlCache<MatchBuildAnalysis>(MAX_CACHED_ANALYSES)

interface InFlightAnalysis {
  promise: Promise<MatchBuildAnalysis>
  controller: AbortController
  subscribers: number
}

const inFlightAnalyses = new Map<string, InFlightAnalysis>()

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

  const analytics = await fetchRankFilteredHeroAnalytics({
    heroId: targetPlayer.heroId,
    requestedMinBadge: explicitBadge ?? match.averageBadge ?? DEFAULT_FALLBACK_MIN_BADGE,
    enemyHeroIds,
    laneEnemyHeroIds,
    gameMode: match.gameMode,
    latestBigPatchTs: catalog.latestBigPatchTs,
    signal,
  })

  const baselineItemStats = analytics.baselineStats.length > 0
    ? analytics.baselineStats
    : buildPopularItemsFallback(catalog.heroes[targetPlayer.heroId])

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
    minBadgeUsed: analytics.effectiveMinBadge,
    rankTierExpanded: analytics.rankTierExpanded,
    timeWindowExpanded: analytics.timeWindowExpanded,
  })

  analysisCache.set(cacheKey, result, ANALYSIS_CACHE_TTL_MS)
  return result
}

export default defineEventHandler(async (event) => {
  const req = parseAnalyzeRequest(event)
  const cached = analysisCache.get(req.cacheKey)
  if (cached)
    return cached

  let flight = inFlightAnalyses.get(req.cacheKey)
  if (!flight) {
    const upstreamController = new AbortController()
    const entry: InFlightAnalysis = {
      controller: upstreamController,
      subscribers: 0,
      promise: computeMatchAnalysis({ ...req, signal: upstreamController.signal }).finally(() => {
        if (inFlightAnalyses.get(req.cacheKey) === entry)
          inFlightAnalyses.delete(req.cacheKey)
      }),
    }
    inFlightAnalyses.set(req.cacheKey, entry)
    flight = entry
  }

  flight.subscribers += 1
  let detached = false
  const detachSubscriber = () => {
    if (detached)
      return
    detached = true
    flight.subscribers -= 1
    if (flight.subscribers <= 0) {
      flight.controller.abort()
    }
  }

  const clientController = new AbortController()
  const onClose = () => {
    if (!event.node.res.writableEnded) {
      clientController.abort()
      detachSubscriber()
    }
  }
  event.node.req.on('close', onClose)

  try {
    return await raceWithAbort(flight.promise, clientController.signal)
  }
  catch (err: unknown) {
    if (isAbortError(err))
      throw createError({ statusCode: 499, statusMessage: 'Client Closed Request' })
    throw err
  }
  finally {
    event.node.req.off('close', onClose)
    detachSubscriber()
  }
})
