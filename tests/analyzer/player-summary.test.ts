import type { CatalogHero } from '../../shared/types/deadlock'
import { describe, expect, it } from 'vitest'
import {
  buildPlayerOverviewStats,
  buildPlayerRankProgress,
  buildPlayerTopHeroes,
  classifyPlayerMatchMode,
  extractAvailableMatchModes,
  normalizePlayerMatchHistory,
} from '../../shared/analyzer/player-summary'

const MOCK_HEROES: Record<number, CatalogHero> = {
  1: {
    id: 1,
    className: 'hero_inferno',
    name: 'Infernus',
    heroType: 'marksman',
    cardImage: '/game-assets/heroes/hero_inferno-card.webp',
    smallImage: '/game-assets/heroes/hero_inferno-small.webp',
    verticalImage: '',
    backgroundImage: '',
    nameSvg: null,
    accentColor: '#d9871e',
    costBonuses: { weapon: [], vitality: [], spirit: [] },
  },
  6: {
    id: 6,
    className: 'hero_atlas',
    name: 'Abrams',
    heroType: 'brawler',
    cardImage: '/game-assets/heroes/hero_atlas-card.webp',
    smallImage: '/game-assets/heroes/hero_atlas-small.webp',
    verticalImage: '',
    backgroundImage: '',
    nameSvg: null,
    accentColor: '#537fd6',
    costBonuses: { weapon: [], vitality: [], spirit: [] },
  },
}

describe('player-summary helpers', () => {
  it('classifies match modes into ranked, normal, and brawl', () => {
    expect(classifyPlayerMatchMode(4, 1)).toBe('brawl')
    expect(classifyPlayerMatchMode(1, 4)).toBe('ranked')
    expect(classifyPlayerMatchMode(1, 8)).toBe('ranked')
    expect(classifyPlayerMatchMode(1, 1)).toBe('normal')
  })

  it('normalizes, deduplicates, and sorts player match history newest-first', () => {
    const matches = normalizePlayerMatchHistory(
      [
        {
          match_id: 1001,
          hero_id: 1,
          start_time: 1000,
          match_duration_s: 1800,
          game_mode: 1,
          match_mode: 4,
          match_result: 0,
          player_team: 0,
          player_match_outcome: 1,
          player_kills: 10,
          player_deaths: 3,
          player_assists: 8,
          net_worth: 35000,
          last_hits: 140,
          denies: 12,
        },
        {
          match_id: 1001, // duplicate should be ignored
          hero_id: 1,
          start_time: 1000,
          match_duration_s: 1800,
          game_mode: 1,
          match_mode: 4,
          match_result: 0,
          player_team: 0,
          player_match_outcome: 1,
          player_kills: 10,
          player_deaths: 3,
          player_assists: 8,
          net_worth: 35000,
          last_hits: 140,
          denies: 12,
        },
        {
          match_id: 1002,
          hero_id: 6,
          start_time: 2000,
          match_duration_s: 900,
          game_mode: 4,
          match_mode: 1,
          match_result: 1,
          player_team: 0,
          player_match_outcome: 2,
          player_kills: 4,
          player_deaths: 6,
          player_assists: 5,
          net_worth: 18000,
          last_hits: 40,
          denies: 2,
        },
      ],
      MOCK_HEROES,
    )

    expect(matches).toHaveLength(2)
    expect(matches[0]!.matchId).toBe(1002)
    expect(matches[0]!.modeCategory).toBe('brawl')
    expect(matches[0]!.won).toBe(false)
    expect(matches[1]!.matchId).toBe(1001)
    expect(matches[1]!.won).toBe(true)
    expect(extractAvailableMatchModes(matches)).toEqual(['ranked', 'brawl'])
  })

  it('aggregates overview stats and top heroes from heroStats with history fallback', () => {
    const heroStats = [
      {
        hero_id: 1,
        matches_played: 20,
        wins: 12,
        kills: 180,
        deaths: 80,
        assists: 140,
        last_played: 3000,
      },
      {
        hero_id: 6,
        matches_played: 10,
        wins: 4,
        kills: 50,
        deaths: 60,
        assists: 100,
        last_played: 2000,
      },
    ]
    const stats = buildPlayerOverviewStats(heroStats, [])
    expect(stats.totalMatches).toBe(30)
    expect(stats.wins).toBe(16)
    expect(stats.losses).toBe(14)
    expect(stats.winRatePct).toBe(53.3)
    expect(stats.avgKills).toBe(7.7)
    expect(stats.kdaRatio).toBe(3.36)

    const top = buildPlayerTopHeroes(heroStats, [], MOCK_HEROES, 5)
    expect(top).toHaveLength(2)
    expect(top[0]!.hero.name).toBe('Infernus')
    expect(top[0]!.winRatePct).toBe(60)
    expect(top[1]!.hero.name).toBe('Abrams')

    // Fallback when heroStats is empty
    const recent = normalizePlayerMatchHistory(
      [
        {
          match_id: 2001,
          hero_id: 6,
          start_time: 5000,
          match_duration_s: 1600,
          game_mode: 1,
          match_mode: 1,
          match_result: 0,
          player_team: 0,
          player_match_outcome: 1,
          player_kills: 8,
          player_deaths: 4,
          player_assists: 12,
          net_worth: 28000,
          last_hits: 90,
          denies: 5,
        },
      ],
      MOCK_HEROES,
    )
    const fallbackStats = buildPlayerOverviewStats([], recent)
    expect(fallbackStats.totalMatches).toBe(1)
    expect(fallbackStats.winRatePct).toBe(100)
    expect(buildPlayerTopHeroes([], recent, MOCK_HEROES, 5)[0]!.hero.name).toBe('Abrams')
  })

  it('clears calibrationGamesRemaining once a rank badge is earned and decrements initial counts post-match', () => {
    // Player entered final placement game (initial = 1) and received a rank (badge = 73)
    const finishedCalibration = buildPlayerRankProgress({
      badge: 73,
      last_match: {
        match_id: 9001,
        start_time: 1000,
        player_rank_initial_calibration_games: 1,
        player_rank_initial_demotion_protection_games: 2,
        player_rank_consumed_demotion_protection: true,
      },
    })
    expect(finishedCalibration?.calibrationGamesRemaining).toBeNull()
    expect(finishedCalibration?.demotionProtectionGames).toBe(1)

    // Unranked player entered match with 3 placement games remaining -> 2 left after match
    const stillCalibrating = buildPlayerRankProgress({
      badge: 0,
      last_match: {
        match_id: 9002,
        start_time: 2000,
        player_rank_initial_calibration_games: 3,
        player_rank_initial_demotion_protection_games: 2,
        player_rank_consumed_demotion_protection: false,
      },
    })
    expect(stillCalibrating?.calibrationGamesRemaining).toBe(2)
    expect(stillCalibrating?.demotionProtectionGames).toBeNull()
  })
})
