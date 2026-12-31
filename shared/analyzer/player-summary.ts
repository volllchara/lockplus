import type {
  CatalogHero,
  PlayerMatchModeFilter,
  PlayerOverviewStats,
  PlayerRankProgressInfo,
  PlayerRecentMatchItem,
  PlayerTopHero,
} from '../types/deadlock'
import { createFallbackHero } from '../utils/hero-fallback'

export interface RawPlayerHeroStat {
  hero_id: number
  matches_played: number
  wins: number
  kills: number
  deaths: number
  assists: number
  last_played: number
}

export interface RawPlayerMatchHistoryEntry {
  match_id: number
  hero_id: number
  start_time: number
  match_duration_s: number
  game_mode: number
  match_mode: number
  match_result: number
  player_team: number
  player_match_outcome: number
  player_kills: number
  player_deaths: number
  player_assists: number
  net_worth: number
  last_hits: number
  denies: number
  abandoned_time_s?: number | null
  brawl_score_team0?: number | null
  brawl_score_team1?: number | null
}

function toHeroSummary(heroId: number, heroes: Record<number, CatalogHero>) {
  const hero = heroes[heroId] ?? createFallbackHero(heroId)
  return {
    id: hero.id,
    name: hero.name,
    cardImage: hero.cardImage,
    smallImage: hero.smallImage,
    backgroundImage: hero.backgroundImage,
    accentColor: hero.accentColor ?? null,
  }
}

export function classifyPlayerMatchMode(
  gameMode: number,
  matchMode: number,
): Exclude<PlayerMatchModeFilter, 'all'> {
  if (gameMode === 4)
    return 'brawl'
  if (matchMode === 4 || matchMode === 8)
    return 'ranked'
  return 'normal'
}

function resolveMatchOutcome(
  outcome: number,
  matchResult: number,
  playerTeam: 0 | 1,
): { won: boolean, isScored: boolean } {
  const isScored = outcome === 1 || outcome === 2 || outcome === 3 || outcome === 4
  if (outcome === 1)
    return { won: true, isScored }
  if (isScored)
    return { won: false, isScored }
  return { won: matchResult === playerTeam, isScored: false }
}

function normalizeMatchEntry(
  entry: RawPlayerMatchHistoryEntry,
  heroes: Record<number, CatalogHero>,
): PlayerRecentMatchItem {
  const playerTeam: 0 | 1 = entry.player_team === 1
    ? 1
    : 0
  const { won, isScored } = resolveMatchOutcome(entry.player_match_outcome, entry.match_result, playerTeam)

  return {
    matchId: entry.match_id,
    hero: toHeroSummary(entry.hero_id, heroes),
    startTime: entry.start_time ?? 0,
    durationS: entry.match_duration_s ?? 0,
    gameMode: entry.game_mode ?? 1,
    matchMode: entry.match_mode ?? 1,
    modeCategory: classifyPlayerMatchMode(entry.game_mode ?? 1, entry.match_mode ?? 1),
    won,
    isScored,
    abandonedTimeS: typeof entry.abandoned_time_s === 'number' && entry.abandoned_time_s > 0
      ? entry.abandoned_time_s
      : null,
    kills: entry.player_kills ?? 0,
    deaths: entry.player_deaths ?? 0,
    assists: entry.player_assists ?? 0,
    netWorth: entry.net_worth ?? 0,
    lastHits: entry.last_hits ?? 0,
    denies: entry.denies ?? 0,
    brawlScoreTeam0: typeof entry.brawl_score_team0 === 'number'
      ? entry.brawl_score_team0
      : null,
    brawlScoreTeam1: typeof entry.brawl_score_team1 === 'number'
      ? entry.brawl_score_team1
      : null,
    playerTeam,
  }
}

export function normalizePlayerMatchHistory(
  entries: readonly RawPlayerMatchHistoryEntry[],
  heroes: Record<number, CatalogHero>,
): PlayerRecentMatchItem[] {
  const seen = new Set<number>()
  const normalized: PlayerRecentMatchItem[] = []

  for (const entry of entries) {
    if (!Number.isInteger(entry.match_id) || entry.match_id <= 0 || seen.has(entry.match_id))
      continue
    seen.add(entry.match_id)
    normalized.push(normalizeMatchEntry(entry, heroes))
  }

  return normalized.sort((a, b) => (b.startTime - a.startTime) || (b.matchId - a.matchId))
}

export function buildPlayerOverviewStats(
  heroStats: readonly RawPlayerHeroStat[],
  recentMatches: readonly PlayerRecentMatchItem[],
): PlayerOverviewStats {
  let totalMatches = 0
  let wins = 0
  let kills = 0
  let deaths = 0
  let assists = 0

  for (const h of heroStats) {
    if (h.matches_played <= 0)
      continue
    totalMatches += h.matches_played
    wins += Math.min(h.matches_played, Math.max(0, h.wins))
    kills += Math.max(0, h.kills)
    deaths += Math.max(0, h.deaths)
    assists += Math.max(0, h.assists)
  }

  if (totalMatches === 0 && recentMatches.length > 0) {
    for (const m of recentMatches) {
      totalMatches += 1
      if (m.won)
        wins += 1
      kills += m.kills
      deaths += m.deaths
      assists += m.assists
    }
  }

  const losses = Math.max(0, totalMatches - wins)
  const denom = Math.max(1, totalMatches)
  const avgKills = Number((kills / denom).toFixed(1))
  const avgDeaths = Number((deaths / denom).toFixed(1))
  const avgAssists = Number((assists / denom).toFixed(1))
  const kdaRatio = Number(((kills + assists) / Math.max(1, deaths)).toFixed(2))
  const winRatePct = totalMatches > 0
    ? Number(((wins / totalMatches) * 100).toFixed(1))
    : 0

  return {
    totalMatches,
    wins,
    losses,
    winRatePct,
    avgKills,
    avgDeaths,
    avgAssists,
    kdaRatio,
  }
}

function deriveHeroStatsFromHistory(
  recentMatches: readonly PlayerRecentMatchItem[],
): RawPlayerHeroStat[] {
  const byHero = new Map<number, RawPlayerHeroStat>()
  for (const m of recentMatches) {
    const prev = byHero.get(m.hero.id)
    if (!prev) {
      byHero.set(m.hero.id, {
        hero_id: m.hero.id,
        matches_played: 1,
        wins: m.won ? 1 : 0,
        kills: m.kills,
        deaths: m.deaths,
        assists: m.assists,
        last_played: m.startTime,
      })
      continue
    }
    prev.matches_played += 1
    if (m.won)
      prev.wins += 1
    prev.kills += m.kills
    prev.deaths += m.deaths
    prev.assists += m.assists
    prev.last_played = Math.max(prev.last_played, m.startTime)
  }
  return Array.from(byHero.values())
}

export function buildPlayerTopHeroes(
  heroStats: readonly RawPlayerHeroStat[],
  recentMatches: readonly PlayerRecentMatchItem[],
  heroes: Record<number, CatalogHero>,
  limit = 5,
): PlayerTopHero[] {
  const activeStats = heroStats.filter(h => h.matches_played > 0)
  const rows = activeStats.length > 0
    ? activeStats
    : deriveHeroStatsFromHistory(recentMatches)

  return [...rows]
    .sort((a, b) => (b.matches_played - a.matches_played) || (b.wins - a.wins) || (b.last_played - a.last_played))
    .slice(0, limit)
    .map((h) => {
      const matches = Math.max(1, h.matches_played)
      const wins = Math.min(matches, Math.max(0, h.wins))
      const losses = Math.max(0, matches - wins)
      return {
        hero: toHeroSummary(h.hero_id, heroes),
        matches,
        wins,
        losses,
        winRatePct: Number(((wins / matches) * 100).toFixed(1)),
        avgKills: Number((h.kills / matches).toFixed(1)),
        avgDeaths: Number((h.deaths / matches).toFixed(1)),
        avgAssists: Number((h.assists / matches).toFixed(1)),
        kdaRatio: Number(((h.kills + h.assists) / Math.max(1, h.deaths)).toFixed(2)),
        lastPlayed: h.last_played,
      }
    })
}

export interface RawRankResponseLike {
  badge?: number | null
  last_match?: {
    match_id?: number | null
    start_time?: number | null
    player_rank_initial_calibration_games?: number | null
    player_rank_initial_demotion_protection_games?: number | null
    player_rank_consumed_demotion_protection?: boolean | null
  } | null
}

/**
 * Derives post-match rank progress from `/v1/players/{id}/rank`.
 * Note: Valve reports `player_rank_initial_*` counts as of the START of `last_match`,
 * so finishing the last placement match yields `badge >= 11` with `0` calibration games left.
 */
export function buildPlayerRankProgress(
  rankResponse: RawRankResponseLike | null | undefined,
): PlayerRankProgressInfo | null {
  const last = rankResponse?.last_match
  if (!last)
    return null

  const hasRankBadge = typeof rankResponse?.badge === 'number' && rankResponse.badge >= 11
  const consumed = Boolean(last.player_rank_consumed_demotion_protection)

  let calibrationGamesRemaining: number | null = null
  if (!hasRankBadge
    && typeof last.player_rank_initial_calibration_games === 'number'
    && last.player_rank_initial_calibration_games > 1) {
    calibrationGamesRemaining = last.player_rank_initial_calibration_games - 1
  }

  let demotionProtectionGames: number | null = null
  if (hasRankBadge
    && typeof last.player_rank_initial_demotion_protection_games === 'number'
    && last.player_rank_initial_demotion_protection_games > 0) {
    const remaining = last.player_rank_initial_demotion_protection_games - (consumed ? 1 : 0)
    if (remaining > 0)
      demotionProtectionGames = remaining
  }

  return {
    calibrationGamesRemaining,
    demotionProtectionGames,
    lastMatchId: typeof last.match_id === 'number' && last.match_id > 0
      ? last.match_id
      : null,
    lastMatchTimeS: typeof last.start_time === 'number' && last.start_time > 0
      ? last.start_time
      : null,
    consumedDemotionProtection: consumed,
  }
}

export function extractAvailableMatchModes(
  matches: readonly PlayerRecentMatchItem[],
): Array<Exclude<PlayerMatchModeFilter, 'all'>> {
  const order: Array<Exclude<PlayerMatchModeFilter, 'all'>> = ['ranked', 'normal', 'brawl']
  const present = new Set(matches.map(m => m.modeCategory))
  return order.filter(mode => present.has(mode))
}
