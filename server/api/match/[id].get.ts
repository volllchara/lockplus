import type { MatchRosterResponse } from '~~/shared/types/deadlock'
import { createError, getRouterParam } from 'h3'
import { fetchDeadlockCatalog } from '~~/server/utils/deadlock/catalog'
import { fetchNormalizedMatch } from '~~/server/utils/deadlock/match'
import { toHeroSummary } from '~~/server/utils/dto'
import { buildRankFilterOptions, resolveBadgeInfo } from '~~/shared/analyzer/ranks'
import { createFallbackHero } from '~~/shared/utils/hero-fallback'

export default defineEventHandler(async (event): Promise<MatchRosterResponse> => {
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({ statusCode: 400, message: 'Не указан Match ID.' })
  }

  const [match, catalog] = await Promise.all([
    fetchNormalizedMatch(id),
    fetchDeadlockCatalog(),
  ])

  const matchRank = match.averageBadge
    ? resolveBadgeInfo(match.averageBadge, catalog.ranks)
    : null

  return {
    matchId: match.matchId,
    durationS: match.durationS,
    startTime: match.startTime,
    winningTeam: match.winningTeam,
    gameMode: match.gameMode,
    matchMode: match.matchMode,
    matchRank,
    rankOptions: buildRankFilterOptions(catalog.ranks),
    players: match.players.map(p => ({
      accountId: p.accountId,
      personaName: p.personaName,
      avatarUrl: p.avatarUrl,
      team: p.team,
      kills: p.kills,
      deaths: p.deaths,
      assists: p.assists,
      netWorth: p.netWorth,
      lastHits: p.lastHits,
      itemCount: p.items.filter(i => i.soldTimeS === 0 && catalog.items[i.itemId]?.shopable).length,
      hero: toHeroSummary(catalog.heroes[p.heroId] ?? createFallbackHero(p.heroId)),
    })),
  }
})
