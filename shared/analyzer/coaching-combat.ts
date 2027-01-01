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
import { formatSharedNumber, translateAnalyzer } from '../i18n'
import { clamp } from '../utils/math'

/**
 * Estimates a player's approximate percentile against p10/p25/p50/p75/p90 anchors.
 * Detects fraction `[0, 1]` vs percentage `[0, 100]` scale jointly across all anchors
 * so small tail values (e.g. `p10 = 0.8%`) never flip scale independently.
 */
export function estimateMetricPercentile(
  value: number | null,
  bench: PlayerMetricPercentiles | null | undefined,
  isRatePct = false,
): number | null {
  if (value === null || !Number.isFinite(value) || !bench)
    return null

  const rawPairs: Array<[number, number | null]> = [
    [10, bench.p10],
    [25, bench.p25],
    [50, bench.p50],
    [75, bench.p75],
    [90, bench.p90],
  ]
  const validPairs = rawPairs.filter(
    (entry): entry is [number, number] => typeof entry[1] === 'number' && Number.isFinite(entry[1]),
  )
  if (validPairs.length < 3)
    return null

  const maxAnchor = Math.max(...validPairs.map(([, v]) => v))
  const scaleFactor = isRatePct && maxAnchor <= 1
    ? 100
    : 1
  const anchors: Array<[number, number]> = validPairs.map(([pct, v]) => [pct, v * scaleFactor])

  const first = anchors[0]!
  const last = anchors.at(-1)!
  if (value <= first[1])
    return Math.max(1, first[0] - 5)
  if (value >= last[1])
    return Math.min(99, last[0] + 5)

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
  teamKills: number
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
    teamKills,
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

  // Guard split-pushers and low-kill team games: never penalize undefined 0/0 KP or sparse 5-kill games
  const isStrongObjectivePusher = !isBrawlMode && benchBossDamage !== null && bossDamage >= benchBossDamage * 1.15
  if (teamKills >= 8 && killParticipationPct < 38 && !isStrongObjectivePusher)
    score -= clamp((38 - killParticipationPct) * 0.45, 0, 10)
  else if (teamKills >= 5 && killParticipationPct >= 58)
    score += Math.min(6, (killParticipationPct - 55) * 0.25)

  score += scoreMechanicsDelta(params)
  return Math.round(clamp(score, 15, 100))
}

function formatCombatSummary(params: {
  score: number
  damageSharePct: number
  bossDamage: number
  benchBossDamage: number | null
  teamBossDamage: number
  killParticipationPct: number
  accuracyPercentile: number | null
  isBrawlMode: boolean
}): string {
  const {
    score,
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
    return translateAnalyzer('coaching.combatLowObj', {
      boss: formatSharedNumber(bossDamage),
      bench: formatSharedNumber(benchBossDamage),
      share: damageSharePct,
    })
  }

  if (score >= 68 && accuracyPercentile !== null && accuracyPercentile >= 75) {
    return translateAnalyzer('coaching.combatStrong', {
      share: damageSharePct,
      kp: killParticipationPct,
      topPct: 100 - accuracyPercentile,
    })
  }

  return translateAnalyzer('coaching.combatStandard', {
    share: damageSharePct,
    kp: killParticipationPct,
    objPart: !isBrawlMode
      ? translateAnalyzer('coaching.combatObjPart', {
          boss: formatSharedNumber(bossDamage),
        })
      : '',
  })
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
  const shotsTotal = (player.totals.shotsHit ?? 0) + (player.totals.shotsMissed ?? 0)
  const isGunOrHybrid = threatProfile.outgoingDamage.dominantType !== 'spirit'
    || threatProfile.context.playerArchetype === 'weapon'
  // Compare ClickHouse all-target `accuracy` against player's all-target shot accuracy (never hero-only HeroHitRate!)
  const accuracySamplePct = player.customStats?.allShotsAccuracyPct
    ?? (shotsTotal > 0
      ? Number((((player.totals.shotsHit ?? 0) / shotsTotal) * 100).toFixed(1))
      : null)
  const accuracyPercentile = isGunOrHybrid && (shotsTotal === 0 || shotsTotal >= 150)
    ? estimateMetricPercentile(accuracySamplePct, metricsBenchmarks?.accuracy, true)
    : null
  const critPercentile = isGunOrHybrid && ((player.totals.heroBulletsHit ?? 0) === 0 || (player.totals.heroBulletsHit ?? 0) >= 30)
    ? estimateMetricPercentile(headshotRatePct, metricsBenchmarks?.critShotRate, true)
    : null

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
    teamKills,
    killParticipationPct,
    accuracyPercentile,
    maxFalloffPct,
    falloffApplicable,
    parrySuccess,
    parryMiss,
    isBrawlMode,
  })

  const summary = formatCombatSummary({
    score,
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
