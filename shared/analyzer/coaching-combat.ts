import type {
  CombatCoachingSection,
  MatchPlayer,
  NormalizedMatch,
  PerformanceCurvePoint,
  PlayerHeroMetricsBenchmarks,
  PlayerMetricPercentiles,
  ThreatProfile,
} from '../types/deadlock'
import {
  FALLOFF_MAX_WARN_PCT,
  FALLOFF_MIN_HITS,
  PARRY_MISS_WARN_COUNT,
} from '../constants/analysis-thresholds'
import { clamp } from '../utils/math'

function normalizeRatePct(val: number | null | undefined): number | null {
  if (typeof val !== 'number' || !Number.isFinite(val))
    return null
  return val <= 1
    ? val * 100
    : val
}

/**
 * Estimates a player's approximate percentile (5..95) against p10/p25/p50/p75/p90 anchors.
 */
export function estimateMetricPercentile(
  value: number | null,
  bench: PlayerMetricPercentiles | null | undefined,
  isRatePct = false,
): number | null {
  if (value === null || !bench)
    return null

  const anchors: Array<[number, number]> = []
  const pushAnchor = (pct: number, raw: number | null) => {
    const v = isRatePct
      ? normalizeRatePct(raw)
      : raw
    if (v !== null)
      anchors.push([pct, v])
  }
  pushAnchor(10, bench.p10)
  pushAnchor(25, bench.p25)
  pushAnchor(50, bench.p50)
  pushAnchor(75, bench.p75)
  pushAnchor(90, bench.p90)

  if (anchors.length < 3)
    return null

  if (value <= anchors[0]![1])
    return 5
  if (value >= anchors.at(-1)![1])
    return 95

  for (let i = 0; i < anchors.length - 1; i++) {
    const [pLo, vLo] = anchors[i]!
    const [pHi, vHi] = anchors[i + 1]!
    if (value >= vLo && value <= vHi) {
      if (vHi === vLo)
        return Math.round((pLo + pHi) / 2)
      const t = (value - vLo) / (vHi - vLo)
      return Math.round(pLo + (pHi - pLo) * t)
    }
  }
  return 50
}

function computeTeamCombatTotals(match: NormalizedMatch, team: 0 | 1): {
  teamKills: number
  teamDamage: number
  teamBossDamage: number
} {
  let teamKills = 0
  let teamDamage = 0
  let teamBossDamage = 0
  for (const p of match.players) {
    if (p.team !== team)
      continue
    teamKills += p.kills
    teamDamage += p.totals.playerDamage
    teamBossDamage += p.totals.bossDamage ?? 0
  }
  return { teamKills, teamDamage, teamBossDamage }
}

function summarizeMidBossEvents(match: NormalizedMatch, team: 0 | 1): {
  allyKills: number
  enemyKills: number
  stolenByEnemy: number
} {
  let allyKills = 0
  let enemyKills = 0
  let stolenByEnemy = 0
  for (const mb of match.midBoss ?? []) {
    if (mb.teamKilled === team) {
      allyKills += 1
      if (mb.teamClaimed !== null && mb.teamClaimed !== team)
        stolenByEnemy += 1
    }
    else {
      enemyKills += 1
    }
  }
  return { allyKills, enemyKills, stolenByEnemy }
}

function computeGunFalloff(
  player: MatchPlayer,
  threatProfile: ThreatProfile,
): { maxFalloffPct: number | null, applicable: boolean } {
  const isGunArchetype = threatProfile.outgoingDamage.dominantType === 'bullet'
    || threatProfile.context.playerArchetype === 'weapon'
  const no = player.customStats?.falloffNo ?? 0
  const partial = player.customStats?.falloffPartial ?? 0
  const max = player.customStats?.falloffMax ?? 0
  const total = no + partial + max
  if (!isGunArchetype || total < FALLOFF_MIN_HITS)
    return { maxFalloffPct: null, applicable: false }

  return {
    maxFalloffPct: Math.round((max / total) * 100),
    applicable: true,
  }
}

function scoreMechanicsDelta(params: {
  accuracyPercentile: number | null
  maxFalloffPct: number | null
  falloffApplicable: boolean
  parrySuccess: number
  parryMiss: number
}): number {
  const { accuracyPercentile, maxFalloffPct, falloffApplicable, parrySuccess, parryMiss } = params
  let delta = 0
  if (accuracyPercentile !== null)
    delta += clamp((accuracyPercentile - 50) * 0.16, -8, 8)
  if (falloffApplicable && maxFalloffPct !== null && maxFalloffPct >= FALLOFF_MAX_WARN_PCT)
    delta -= clamp((maxFalloffPct - FALLOFF_MAX_WARN_PCT) * 0.35, 0, 7)
  const parryTotal = parrySuccess + parryMiss
  if (parryMiss >= PARRY_MISS_WARN_COUNT && parryTotal > 0 && parrySuccess / parryTotal < 0.35)
    delta -= 4
  return delta
}

function computeCombatScore(params: {
  playerDamage: number
  benchPlayerDamage: number | null
  bossDamage: number
  benchBossDamage: number | null
  teamBossDamage: number
  killParticipationPct: number
  accuracyPercentile: number | null
  maxFalloffPct: number | null
  falloffApplicable: boolean
  parrySuccess: number
  parryMiss: number
  isBrawlMode: boolean
}): number {
  const {
    playerDamage,
    benchPlayerDamage,
    bossDamage,
    benchBossDamage,
    teamBossDamage,
    killParticipationPct,
    isBrawlMode,
  } = params

  let score = 68
  if (benchPlayerDamage !== null && benchPlayerDamage > 1000) {
    const dmgRatio = (playerDamage - benchPlayerDamage) / benchPlayerDamage
    score += clamp(dmgRatio * 24, -18, 18)
  }

  // Only penalize low objective damage when the team actually had objective windows (guards against stomp losses)
  if (!isBrawlMode && benchBossDamage !== null && benchBossDamage >= 2500) {
    const bossRatio = (bossDamage - benchBossDamage) / benchBossDamage
    if (bossRatio >= 0)
      score += clamp(bossRatio * 14, 0, 12)
    else if (teamBossDamage >= 12000)
      score += clamp(bossRatio * 14, -12, 0)
  }

  // Guard split-pushers: never penalize low KP if objective damage is strong
  const isStrongObjectivePusher = !isBrawlMode && benchBossDamage !== null && bossDamage >= benchBossDamage * 1.15
  if (killParticipationPct < 38 && !isStrongObjectivePusher)
    score -= clamp((38 - killParticipationPct) * 0.45, 0, 10)
  else if (killParticipationPct >= 58)
    score += Math.min(6, (killParticipationPct - 55) * 0.25)

  score += scoreMechanicsDelta(params)
  return Math.round(clamp(score, 15, 100))
}

function formatCombatSummary(params: {
  damageSharePct: number
  bossDamage: number
  benchBossDamage: number | null
  teamBossDamage: number
  killParticipationPct: number
  accuracyPercentile: number | null
  isBrawlMode: boolean
}): string {
  const {
    damageSharePct,
    bossDamage,
    benchBossDamage,
    teamBossDamage,
    killParticipationPct,
    accuracyPercentile,
    isBrawlMode,
  } = params

  if (
    !isBrawlMode
    && benchBossDamage !== null
    && benchBossDamage >= 3000
    && teamBossDamage >= 12000
    && bossDamage < benchBossDamage * 0.55
  ) {
    return `Низкое давление на объекты (${bossDamage.toLocaleString('ru-RU')} против нормы ${benchBossDamage.toLocaleString('ru-RU')}), при ${damageSharePct}% командного урона по героям.`
  }

  if (accuracyPercentile !== null && accuracyPercentile >= 75) {
    return `Сильная боевая реализация: ${damageSharePct}% урона команды, ${killParticipationPct}% участия в киллах, точность в топ-${100 - accuracyPercentile}% ранга.`
  }

  return `Боевой вклад: ${damageSharePct}% урона команды, ${killParticipationPct}% участия в киллах${!isBrawlMode
    ? `, ${bossDamage.toLocaleString('ru-RU')} урона по объективам`
    : ''}.`
}

export function buildCombatSection(params: {
  match: NormalizedMatch
  player: MatchPlayer
  threatProfile: ThreatProfile
  endBench: PerformanceCurvePoint | null
  metricsBenchmarks?: PlayerHeroMetricsBenchmarks | null
  isBrawlMode: boolean
}): { section: CombatCoachingSection, score: number } {
  const { match, player, threatProfile, endBench, metricsBenchmarks, isBrawlMode } = params
  const { teamKills, teamDamage, teamBossDamage } = computeTeamCombatTotals(match, player.team)
  const playerDamage = Math.round(player.totals.playerDamage)
  const bossDamage = Math.round(player.totals.bossDamage ?? 0)
  const benchPlayerDamage = endBench && endBench.playerDamageAvg > 0
    ? Math.round(endBench.playerDamageAvg)
    : null
  const benchBossDamage = !isBrawlMode && endBench && endBench.bossDamageAvg > 0
    ? Math.round(endBench.bossDamageAvg)
    : null

  const damageSharePct = teamDamage > 0
    ? Math.round((playerDamage / teamDamage) * 100)
    : 0
  const bossDamageSharePct = teamBossDamage > 0
    ? Math.round((bossDamage / teamBossDamage) * 100)
    : 0
  const damagePerSoul = player.netWorth > 0
    ? Number((playerDamage / player.netWorth).toFixed(2))
    : 0
  const killParticipationPct = teamKills > 0
    ? Math.min(100, Math.round(((player.kills + player.assists) / teamKills) * 100))
    : 0

  const heroHitRatePct = player.customStats?.heroHitRatePct ?? null
  const headshotRatePct = player.customStats?.headshotRatePct ?? null
  const accuracyPercentile = estimateMetricPercentile(heroHitRatePct, metricsBenchmarks?.accuracy, true)
  const critPercentile = estimateMetricPercentile(headshotRatePct, metricsBenchmarks?.critShotRate, true)

  const { maxFalloffPct, applicable: falloffApplicable } = computeGunFalloff(player, threatProfile)
  const parrySuccess = player.customStats?.parrySuccess ?? 0
  const parryMiss = player.customStats?.parryMiss ?? 0
  const mb = summarizeMidBossEvents(match, player.team)

  const score = computeCombatScore({
    playerDamage,
    benchPlayerDamage,
    bossDamage,
    benchBossDamage,
    teamBossDamage,
    killParticipationPct,
    accuracyPercentile,
    maxFalloffPct,
    falloffApplicable,
    parrySuccess,
    parryMiss,
    isBrawlMode,
  })

  const summary = formatCombatSummary({
    damageSharePct,
    bossDamage,
    benchBossDamage,
    teamBossDamage,
    killParticipationPct,
    accuracyPercentile,
    isBrawlMode,
  })

  return {
    section: {
      playerDamage,
      benchPlayerDamage,
      damageSharePct,
      damagePerSoul,
      bossDamage,
      benchBossDamage,
      bossDamageSharePct,
      teamBossDamage: Math.round(teamBossDamage),
      killParticipationPct,
      kills: player.kills,
      assists: player.assists,
      playerHealing: Math.round(player.totals.playerHealing),
      teammateHealing: Math.round(player.totals.teammateHealing),
      heroHitRatePct,
      accuracyPercentile,
      headshotRatePct,
      critPercentile,
      maxFalloffPct,
      falloffApplicable,
      parrySuccess,
      parryMiss,
      midBossKillsAlly: mb.allyKills,
      midBossKillsEnemy: mb.enemyKills,
      midBossStolenByEnemy: mb.stolenByEnemy,
      summary,
    },
    score,
  }
}
