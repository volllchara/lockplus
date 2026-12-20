import { createError, getQuery, getRouterParam } from 'h3'
import { DEFAULT_FALLBACK_MIN_BADGE } from '~~/shared/analyzer/ranks'
import { analyzeMatchBuild } from '~~/shared/analyzer/recommend-build'
import {
  fetchDeadlockCatalog,
  fetchNormalizedMatch,
  fetchRankFilteredHeroAnalytics,
} from '~~/server/utils/deadlock-client'
import { createDemoFallbackItemStats } from '~~/server/utils/demo-match'

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  const query = getQuery(event)
  const playerParam = query.player
  const minBadgeParam = query.minBadge

  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'Не указан Match ID.' })
  }

  const targetAccountId = Number(playerParam)
  if (!Number.isInteger(targetAccountId) || targetAccountId <= 0) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Выберите игрока для анализа билда.',
    })
  }

  const [match, catalog] = await Promise.all([
    fetchNormalizedMatch(id),
    fetchDeadlockCatalog(),
  ])

  const targetPlayer = match.players.find((p) => p.accountId === targetAccountId)
  if (!targetPlayer) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Выбранный игрок не найден в этом матче.',
    })
  }

  const enemyHeroIds = match.players
    .filter((p) => p.team !== targetPlayer.team)
    .map((p) => p.heroId)

  const parsedMinBadge = Number(minBadgeParam)
  const requestedMinBadge =
    Number.isInteger(parsedMinBadge) && parsedMinBadge >= 11 && parsedMinBadge <= 116
      ? parsedMinBadge
      : match.averageBadge ?? DEFAULT_FALLBACK_MIN_BADGE

  const analytics = await fetchRankFilteredHeroAnalytics(
    targetPlayer.heroId,
    requestedMinBadge,
    enemyHeroIds,
  )

  const baselineItemStats =
    analytics.baselineStats.length > 0
      ? analytics.baselineStats
      : match.isDemo
        ? createDemoFallbackItemStats()
        : []

  const matchupItemStats =
    analytics.matchupStats.length > 0
      ? analytics.matchupStats
      : match.isDemo
        ? baselineItemStats
        : []

  return analyzeMatchBuild({
    match,
    targetAccountId,
    catalog,
    baselineItemStats,
    matchupItemStats,
    flowData: analytics.flowData,
    pairStats: analytics.pairStats,
    minBadgeUsed: analytics.effectiveMinBadge,
  })
})
