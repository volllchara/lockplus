import type {
  HeroBenchmarkMetric,
  HeroRoleBenchmark,
  PlayerFormMatchDot,
  PlayerPerformancePillarKey,
  PlayerPerformancePillarScore,
  PlayerRecentMatchItem,
  PlayerRecentPerformance,
} from '../types/deadlock'
import {
  HERO_BENCHMARK_FALLBACK_CV,
  RATING_SCORE_BASE,
  RATING_SCORE_SPREAD,
} from '../constants/analysis-thresholds'
import { clamp } from '../utils/math'
import { mapScoreToGrade } from './match-ratings'

export interface RawRecentHeroPerformanceStat {
  hero_id: number
  matches_played: number
  wins: number
  kills: number
  deaths: number
  assists: number
  networth_per_min: number
  damage_per_min: number
  damage_per_soul: number
  obj_damage_per_min: number
  deaths_per_min: number
  mvp_rank_counts?: number[]
  mvp_rated_matches?: number
}

const RECENT_WINDOW_SIZE = 20
const MIN_CALIBRATED_MATCHES = 3
const MIN_MVP_RATED_MATCHES = 5

const PILLAR_WEIGHTS: Record<PlayerPerformancePillarKey, number> = {
  economy: 0.25,
  combat: 0.35,
  objectives: 0.15,
  survival: 0.25,
}

const PILLAR_LABELS: Record<PlayerPerformancePillarKey, string> = {
  economy: 'Экономика',
  combat: 'Бой',
  objectives: 'Объективы',
  survival: 'Выживаемость',
}

const MIN_BENCH_SCALES = {
  netWorthPerMin: 150,
  damagePerMin: 120,
  damagePerSoul: 0.16,
  bossDamagePerMin: 60,
  deathsPerMin: 0.08,
} as const

function computeBenchZ(
  value: number,
  bench: HeroBenchmarkMetric | null | undefined,
  minScale: number,
  fallbackCv: number,
  invert = false,
): number | null {
  if (!bench || !Number.isFinite(bench.avg) || bench.avg <= 0)
    return null
  const rawScale = bench.std !== null && Number.isFinite(bench.std) && bench.std > 0
    ? bench.std
    : bench.avg * fallbackCv
  const scale = Math.max(minScale, rawScale)
  const z = (value - bench.avg) / scale
  return clamp(invert
    ? -z
    : z, -2.8, 2.8)
}

function zToPillarScore(z: number): number {
  return Math.round(clamp(RATING_SCORE_BASE + RATING_SCORE_SPREAD * z, 1, 99))
}

function computeStreak(matches: readonly PlayerRecentMatchItem[]): {
  streakKind: 'win' | 'loss' | null
  streakCount: number
} {
  if (matches.length === 0)
    return { streakKind: null, streakCount: 0 }
  const firstWon = matches[0]!.won
  let count = 0
  for (const m of matches) {
    if (m.won !== firstWon)
      break
    count += 1
  }
  return {
    streakKind: firstWon ? 'win' : 'loss',
    streakCount: count,
  }
}

function accumulateHeroBenchPillars(
  row: RawRecentHeroPerformanceStat,
  bench: HeroRoleBenchmark,
  pillarSum: Record<PlayerPerformancePillarKey, number>,
  pillarWeight: Record<PlayerPerformancePillarKey, number>,
): void {
  const w = row.matches_played
  const add = (key: PlayerPerformancePillarKey, z: number | null) => {
    if (z === null)
      return
    pillarSum[key] += z * w
    pillarWeight[key] += w
  }

  add(
    'economy',
    computeBenchZ(
      row.networth_per_min,
      bench.netWorthPerMin,
      MIN_BENCH_SCALES.netWorthPerMin,
      HERO_BENCHMARK_FALLBACK_CV.netWorthPerMin,
    ),
  )

  const dmgZ = computeBenchZ(
    row.damage_per_min,
    bench.playerDamagePerMin,
    MIN_BENCH_SCALES.damagePerMin,
    HERO_BENCHMARK_FALLBACK_CV.playerDamagePerMin,
  )
  const dpsZ = computeBenchZ(
    row.damage_per_soul,
    bench.damagePerSoul,
    MIN_BENCH_SCALES.damagePerSoul,
    HERO_BENCHMARK_FALLBACK_CV.damagePerSoul,
  )
  const combatZ = dmgZ !== null && dpsZ !== null
    ? (0.55 * dmgZ + 0.45 * dpsZ)
    : (dmgZ ?? dpsZ)
  add('combat', combatZ)

  add(
    'objectives',
    computeBenchZ(
      row.obj_damage_per_min,
      bench.bossDamagePerMin,
      MIN_BENCH_SCALES.bossDamagePerMin,
      HERO_BENCHMARK_FALLBACK_CV.bossDamagePerMin,
    ),
  )

  add(
    'survival',
    computeBenchZ(
      row.deaths_per_min,
      bench.deathsPerMin,
      MIN_BENCH_SCALES.deathsPerMin,
      HERO_BENCHMARK_FALLBACK_CV.deathsPerMin,
      true,
    ),
  )
}

function extractMvpTop3(row: RawRecentHeroPerformanceStat): { rated: number, top3: number } {
  if (typeof row.mvp_rated_matches !== 'number' || row.mvp_rated_matches <= 0 || !Array.isArray(row.mvp_rank_counts))
    return { rated: 0, top3: 0 }
  const top3 = (row.mvp_rank_counts[0] ?? 0) + (row.mvp_rank_counts[1] ?? 0) + (row.mvp_rank_counts[2] ?? 0)
  return {
    rated: row.mvp_rated_matches,
    top3: Math.max(0, top3),
  }
}

function aggregateRecentHeroStats(
  recentHeroStats: readonly RawRecentHeroPerformanceStat[],
  heroBenchmarks: Record<number, HeroRoleBenchmark> | null,
) {
  let totalMatches = 0
  let totalDamageWeighted = 0
  let totalObjWeighted = 0
  let mvpTop3Count = 0
  let mvpRatedMatches = 0

  const pillarSum: Record<PlayerPerformancePillarKey, number> = {
    economy: 0,
    combat: 0,
    objectives: 0,
    survival: 0,
  }
  const pillarWeight: Record<PlayerPerformancePillarKey, number> = {
    economy: 0,
    combat: 0,
    objectives: 0,
    survival: 0,
  }

  for (const row of recentHeroStats) {
    if (!Number.isFinite(row.matches_played) || row.matches_played <= 0)
      continue
    const w = row.matches_played
    totalMatches += w
    if (Number.isFinite(row.damage_per_min) && row.damage_per_min >= 0)
      totalDamageWeighted += row.damage_per_min * w
    if (Number.isFinite(row.obj_damage_per_min) && row.obj_damage_per_min >= 0)
      totalObjWeighted += row.obj_damage_per_min * w

    const mvp = extractMvpTop3(row)
    mvpRatedMatches += mvp.rated
    mvpTop3Count += mvp.top3

    const bench = heroBenchmarks?.[row.hero_id]
    if (bench)
      accumulateHeroBenchPillars(row, bench, pillarSum, pillarWeight)
  }

  return {
    totalMatches,
    avgDamagePerMin: totalMatches > 0
      ? Math.round(totalDamageWeighted / totalMatches)
      : null,
    avgObjDamagePerMin: totalMatches > 0
      ? Math.round(totalObjWeighted / totalMatches)
      : null,
    mvpTop3RatePct: mvpRatedMatches >= MIN_MVP_RATED_MATCHES
      ? Number(((mvpTop3Count / mvpRatedMatches) * 100).toFixed(1))
      : null,
    mvpRatedMatches,
    pillarSum,
    pillarWeight,
  }
}

function buildCalibratedPillars(
  pillarSum: Record<PlayerPerformancePillarKey, number>,
  pillarWeight: Record<PlayerPerformancePillarKey, number>,
): PlayerPerformancePillarScore[] {
  const keys: PlayerPerformancePillarKey[] = [
    'economy',
    'combat',
    'objectives',
    'survival',
  ]
  const pillars: PlayerPerformancePillarScore[] = []
  for (const key of keys) {
    if (pillarWeight[key] <= 0)
      continue
    const z = pillarSum[key] / pillarWeight[key]
    pillars.push({
      key,
      label: PILLAR_LABELS[key],
      score: zToPillarScore(z),
      zScore: Number(z.toFixed(2)),
    })
  }
  return pillars
}

export function selectRecentStandardMatches(
  recentMatches: readonly PlayerRecentMatchItem[],
  limit = RECENT_WINDOW_SIZE,
): PlayerRecentMatchItem[] {
  const standard = recentMatches.filter(m => m.modeCategory !== 'brawl')
  return (standard.length > 0
    ? standard
    : recentMatches).slice(0, limit)
}

function computeCompositePerformanceScore(
  pillars: readonly PlayerPerformancePillarScore[],
  wins: number,
  sampleMatches: number,
  mvpTop3RatePct: number | null,
): number {
  let weightedZ = 0
  let totalWeight = 0
  for (const p of pillars) {
    const w = PILLAR_WEIGHTS[p.key]
    weightedZ += p.zScore * w
    totalWeight += w
  }
  const baseZ = totalWeight > 0
    ? weightedZ / totalWeight
    : 0
  // Empirical-Bayes smoothed winrate nudge (+-0.35z max) + Valve Top-3 MVP bonus (expected ~25%)
  const smoothedWr = (wins + 5) / (sampleMatches + 10)
  const wrNudge = clamp((smoothedWr - 0.5) * 2.2, -0.35, 0.35)
  const mvpNudge = mvpTop3RatePct !== null
    ? clamp(((mvpTop3RatePct / 100) - 0.25) * 1.1, -0.2, 0.3)
    : 0
  // Normalize composite variance across correlated pillars
  const compositeZ = baseZ * 1.18 + wrNudge + mvpNudge
  return Math.round(clamp(RATING_SCORE_BASE + RATING_SCORE_SPREAD * compositeZ, 1, 99))
}

export function computePlayerRecentPerformance(params: {
  recentMatches: readonly PlayerRecentMatchItem[]
  recentHeroStats: readonly RawRecentHeroPerformanceStat[]
  heroBenchmarks: Record<number, HeroRoleBenchmark> | null
  benchmarkRankLabel: string | null
}): PlayerRecentPerformance | null {
  const windowMatches = selectRecentStandardMatches(params.recentMatches, RECENT_WINDOW_SIZE)
  if (windowMatches.length === 0)
    return null

  const sampleMatches = windowMatches.length
  let wins = 0
  let kills = 0
  let deaths = 0
  let assists = 0
  let soulsPerMinSum = 0
  let validDurCount = 0

  for (const m of windowMatches) {
    if (m.won)
      wins += 1
    kills += m.kills
    deaths += m.deaths
    assists += m.assists
    if (m.durationS >= 60) {
      soulsPerMinSum += (m.netWorth / (m.durationS / 60))
      validDurCount += 1
    }
  }

  const losses = sampleMatches - wins
  const winRatePct = Number(((wins / sampleMatches) * 100).toFixed(1))
  const { streakKind, streakCount } = computeStreak(windowMatches)
  const formDots: PlayerFormMatchDot[] = windowMatches.map(m => ({
    matchId: m.matchId,
    heroName: m.hero.name,
    won: m.won,
    kills: m.kills,
    deaths: m.deaths,
    assists: m.assists,
    startTime: m.startTime,
  }))

  const agg = aggregateRecentHeroStats(params.recentHeroStats, params.heroBenchmarks)
  const pillars = buildCalibratedPillars(agg.pillarSum, agg.pillarWeight)

  const canGrade = sampleMatches >= MIN_CALIBRATED_MATCHES
    && agg.totalMatches >= MIN_CALIBRATED_MATCHES
    && pillars.length >= 2

  const score = canGrade
    ? computeCompositePerformanceScore(pillars, wins, sampleMatches, agg.mvpTop3RatePct)
    : null

  return {
    sampleMatches,
    wins,
    losses,
    winRatePct,
    streakKind,
    streakCount,
    avgKills: Number((kills / sampleMatches).toFixed(1)),
    avgDeaths: Number((deaths / sampleMatches).toFixed(1)),
    avgAssists: Number((assists / sampleMatches).toFixed(1)),
    kdaRatio: Number(((kills + assists) / Math.max(1, deaths)).toFixed(2)),
    avgSoulsPerMin: validDurCount > 0
      ? Math.round(soulsPerMinSum / validDurCount)
      : 0,
    avgDamagePerMin: agg.avgDamagePerMin,
    avgObjDamagePerMin: agg.avgObjDamagePerMin,
    mvpTop3RatePct: agg.mvpTop3RatePct,
    mvpRatedMatches: agg.mvpRatedMatches,
    score,
    grade: score !== null
      ? mapScoreToGrade(score)
      : null,
    pillars,
    benchmarkRankLabel: canGrade
      ? params.benchmarkRankLabel
      : null,
    usedBenchmarks: canGrade,
    formDots,
  }
}
