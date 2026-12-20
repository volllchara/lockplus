import { createError, getRouterParam } from 'h3'
import { DEFAULT_HERO_COST_BONUSES } from '~~/shared/analyzer/investments'
import { resolveBadgeInfo } from '~~/shared/analyzer/ranks'
import type { CatalogHero, ResolvedBadgeInfo } from '~~/shared/types/deadlock'
import { fetchDeadlockCatalog, fetchNormalizedMatch } from '~~/server/utils/deadlock-client'

export interface MatchRosterPlayer {
  accountId: number
  personaName: string
  avatarUrl: string | null
  team: 0 | 1
  kills: number
  deaths: number
  assists: number
  netWorth: number
  lastHits: number
  itemCount: number
  hero: CatalogHero
}

export interface MatchRosterResponse {
  matchId: number
  isDemo: boolean
  durationS: number
  startTime: number
  winningTeam: 0 | 1
  gameMode: number
  matchRank: ResolvedBadgeInfo | null
  players: MatchRosterPlayer[]
}

function fallbackHero(heroId: number): CatalogHero {
  return {
    id: heroId,
    className: `hero_${heroId}`,
    name: `Hero #${heroId}`,
    heroType: null,
    cardImage: '',
    smallImage: '',
    verticalImage: '',
    backgroundImage: '',
    nameSvg: null,
    accentColor: null,
    costBonuses: DEFAULT_HERO_COST_BONUSES,
  }
}

export default defineEventHandler(async (event): Promise<MatchRosterResponse> => {
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'Не указан Match ID.' })
  }

  const [match, catalog] = await Promise.all([
    fetchNormalizedMatch(id),
    fetchDeadlockCatalog(),
  ])

  const matchRank = match.averageBadge ? resolveBadgeInfo(match.averageBadge, catalog.ranks) : null

  return {
    matchId: match.matchId,
    isDemo: match.isDemo,
    durationS: match.durationS,
    startTime: match.startTime,
    winningTeam: match.winningTeam,
    gameMode: match.gameMode,
    matchRank,
    players: match.players.map((p) => ({
      accountId: p.accountId,
      personaName: p.personaName,
      avatarUrl: p.avatarUrl,
      team: p.team,
      kills: p.kills,
      deaths: p.deaths,
      assists: p.assists,
      netWorth: p.netWorth,
      lastHits: p.lastHits,
      itemCount: p.items.filter((i) => i.soldTimeS === 0 && catalog.items[i.itemId]?.shopable).length,
      hero: catalog.heroes[p.heroId] ?? fallbackHero(p.heroId),
    })),
  }
})
