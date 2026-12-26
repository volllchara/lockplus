import type { CatalogHero, ItemStatEntry, MatchBuildAnalysis } from '~~/shared/types/deadlock'
import { createError, getQuery, getRouterParam } from 'h3'
import {
  fetchDeadlockCatalog,
  fetchNormalizedMatch,
  fetchRankFilteredHeroAnalytics,
  isAbortError,
  quantizeBadgeToTier,
} from '~~/server/utils/deadlock-client'
import { DEFAULT_FALLBACK_MIN_BADGE } from '~~/shared/analyzer/ranks'
import { analyzeMatchBuild } from '~~/shared/analyzer/recommend-build'

const ANALYSIS_CACHE_TTL_MS = 10 * 60 * 1000
const MAX_CACHED_ANALYSES = 48
const analysisCache = new Map<string, { data: MatchBuildAnalysis, expiresAt: number }>()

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

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  const query = getQuery(event)
  const playerParam = query.player
  const minBadgeParam = query.minBadge

  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'Не указан Match ID.' })
  }

  const numericMatchId = Number(id)
  if (!Number.isInteger(numericMatchId) || numericMatchId <= 0) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Некорректный Match ID. Введите числовой идентификатор матча (например, 157818363).',
    })
  }

  const targetAccountId = Number(playerParam)
  if (!Number.isInteger(targetAccountId) || targetAccountId <= 0) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Выберите игрока для анализа билда.',
    })
  }

  const parsedMinBadge = Number(minBadgeParam)
  const explicitBadge
    = Number.isInteger(parsedMinBadge) && parsedMinBadge >= 11 && parsedMinBadge <= 116
      ? parsedMinBadge
      : null

  // Fast-path cache check before abort listener / upstream work
  const preKey = `${numericMatchId}:${targetAccountId}:${explicitBadge
    ? quantizeBadgeToTier(explicitBadge)
    : 'auto'}`
  const preCached = analysisCache.get(preKey)
  if (preCached && preCached.expiresAt > Date.now()) {
    return preCached.data
  }

  // Propagate client disconnect to upstream Deadlock API calls via AbortController
  const controller = new AbortController()
  const onClose = () => {
    if (!event.node.res.writableEnded) {
      controller.abort()
    }
  }
  event.node.req.on('close', onClose)

  try {
    const [match, catalog] = await Promise.all([
      fetchNormalizedMatch(id, controller.signal),
      fetchDeadlockCatalog(),
    ])

    const targetPlayer = match.players.find(p => p.accountId === targetAccountId)
    if (!targetPlayer) {
      throw createError({
        statusCode: 404,
        statusMessage: 'Выбранный игрок не найден в этом матче.',
      })
    }

    const enemies = match.players.filter(p => p.team !== targetPlayer.team)
    const enemyHeroIds = enemies.map(p => p.heroId)
    const laneEnemyHeroIds
      = targetPlayer.assignedLane > 0
        ? enemies
            .filter(p => p.assignedLane === targetPlayer.assignedLane)
            .map(p => p.heroId)
        : []

    const requestedMinBadge = explicitBadge ?? match.averageBadge ?? DEFAULT_FALLBACK_MIN_BADGE

    const analytics = await fetchRankFilteredHeroAnalytics({
      heroId: targetPlayer.heroId,
      requestedMinBadge,
      enemyHeroIds,
      laneEnemyHeroIds,
      gameMode: match.gameMode,
      latestBigPatchTs: catalog.latestBigPatchTs,
      signal: controller.signal,
    })

    const baselineItemStats
      = analytics.baselineStats.length > 0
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
    })

    if (analysisCache.size >= MAX_CACHED_ANALYSES) {
      const oldest = analysisCache.keys().next().value
      if (oldest)
        analysisCache.delete(oldest)
    }
    analysisCache.set(preKey, {
      data: result,
      expiresAt: Date.now() + ANALYSIS_CACHE_TTL_MS,
    })

    return result
  }
  catch (err: unknown) {
    if (isAbortError(err)) {
      throw createError({ statusCode: 499, statusMessage: 'Client Closed Request' })
    }
    throw err
  }
  finally {
    event.node.req.off('close', onClose)
  }
})
