import type { HeroRoleBenchmark, PlayerRecentMatchItem } from '../../shared/types/deadlock'
import { describe, expect, it } from 'vitest'
import {
  computePlayerRecentPerformance,
  selectRecentStandardMatches,
} from '../../shared/analyzer/player-performance'

function makeMatch(id: number, overrides: Partial<PlayerRecentMatchItem> = {}): PlayerRecentMatchItem {
  return {
    matchId: id,
    hero: {
      id: 1,
      name: 'Infernus',
      cardImage: '',
      smallImage: '',
      backgroundImage: '',
    },
    startTime: 1000 + id * 100,
    durationS: 1800,
    gameMode: 1,
    matchMode: 4,
    modeCategory: 'ranked',
    won: true,
    isScored: true,
    abandonedTimeS: null,
    kills: 10,
    deaths: 3,
    assists: 8,
    netWorth: 36000,
    lastHits: 120,
    denies: 10,
    brawlScoreTeam0: null,
    brawlScoreTeam1: null,
    playerTeam: 0,
    ...overrides,
  }
}

const BENCHMARKS: Record<number, HeroRoleBenchmark> = {
  1: {
    heroId: 1,
    matches: 500,
    avgDurationS: 1800,
    netWorthPerMin: { avg: 1000, std: 150 },
    playerDamagePerMin: { avg: 900, std: 180 },
    bossDamagePerMin: { avg: 250, std: 90 },
    deathsPerMin: { avg: 0.25, std: 0.08 },
    damagePerSoul: { avg: 0.9, std: 0.18 },
    mitigatedPerMin: null,
    teammateHealingPerMin: null,
    healPreventedPerMin: null,
  },
}

describe('player-performance (20-game rating model)', () => {
  it('prefers non-brawl matches for the 20-game window and falls back to brawl if none exist', () => {
    const mixed = [
      makeMatch(1, { gameMode: 4, modeCategory: 'brawl' }),
      makeMatch(2, { gameMode: 1, modeCategory: 'ranked' }),
      makeMatch(3, { gameMode: 1, modeCategory: 'normal' }),
    ]
    expect(selectRecentStandardMatches(mixed, 20).map(m => m.matchId)).toEqual([2, 3])

    const brawlOnly = [
      makeMatch(10, { gameMode: 4, modeCategory: 'brawl' }),
      makeMatch(11, { gameMode: 4, modeCategory: 'brawl' }),
    ]
    expect(selectRecentStandardMatches(brawlOnly, 20).map(m => m.matchId)).toEqual([10, 11])
  })

  it('produces high S/A grade when player outperforms rank hero benchmarks across 4 pillars', () => {
    const matches = Array.from({ length: 10 }, (_, idx) =>
      makeMatch(100 - idx, { won: idx < 7 }))

    const result = computePlayerRecentPerformance({
      recentMatches: matches,
      recentHeroStats: [
        {
          hero_id: 1,
          matches_played: 10,
          wins: 7,
          kills: 110,
          deaths: 25,
          assists: 90,
          networth_per_min: 1250,
          damage_per_min: 1250,
          damage_per_soul: 1.15,
          obj_damage_per_min: 420,
          deaths_per_min: 0.12,
          mvp_rank_counts: [4, 2, 1],
          mvp_rated_matches: 10,
        },
      ],
      heroBenchmarks: BENCHMARKS,
      benchmarkRankLabel: 'Archon I+',
    })

    expect(result).not.toBeNull()
    expect(result!.usedBenchmarks).toBe(true)
    expect(result!.score).toBeGreaterThanOrEqual(75)
    expect(['S+', 'S', 'S-', 'A+', 'A']).toContain(result!.grade)
    expect(result!.pillars).toHaveLength(4)
    expect(result!.streakKind).toBe('win')
    expect(result!.streakCount).toBe(7)
    expect(result!.mvpTop3RatePct).toBe(70)
    expect(result!.benchmarkRankLabel).toBe('Archon I+')
  })

  it('produces low C/D/F grade when player underperforms rank hero benchmarks', () => {
    const matches = Array.from({ length: 8 }, (_, idx) =>
      makeMatch(200 - idx, {
        won: idx >= 6,
        kills: 2,
        deaths: 10,
        assists: 3,
        netWorth: 21000,
      }))

    const result = computePlayerRecentPerformance({
      recentMatches: matches,
      recentHeroStats: [
        {
          hero_id: 1,
          matches_played: 8,
          wins: 2,
          kills: 16,
          deaths: 80,
          assists: 24,
          networth_per_min: 720,
          damage_per_min: 520,
          damage_per_soul: 0.62,
          obj_damage_per_min: 80,
          deaths_per_min: 0.42,
        },
      ],
      heroBenchmarks: BENCHMARKS,
      benchmarkRankLabel: 'Archon I+',
    })

    expect(result).not.toBeNull()
    expect(result!.usedBenchmarks).toBe(true)
    expect(result!.score).toBeLessThanOrEqual(42)
    expect(['C', 'C-', 'D', 'F']).toContain(result!.grade)
    expect(result!.streakKind).toBe('loss')
    expect(result!.streakCount).toBe(6)
  })

  it('degrades cleanly to form-only summary when benchmarks or sample size are insufficient', () => {
    const matches = [
      makeMatch(1, { won: true }),
      makeMatch(2, { won: false }),
    ]
    const result = computePlayerRecentPerformance({
      recentMatches: matches,
      recentHeroStats: [],
      heroBenchmarks: null,
      benchmarkRankLabel: 'Archon I+',
    })

    expect(result).not.toBeNull()
    expect(result!.usedBenchmarks).toBe(false)
    expect(result!.score).toBeNull()
    expect(result!.grade).toBeNull()
    expect(result!.pillars).toEqual([])
    expect(result!.formDots).toHaveLength(2)
    expect(result!.winRatePct).toBe(50)
  })
})
