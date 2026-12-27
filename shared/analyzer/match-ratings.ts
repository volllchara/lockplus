import type {
  DeadlockCatalog,
  HeroBenchmarkMetric,
  HeroRoleBenchmark,
  MatchPlayer,
  NormalizedMatch,
  PlayerPerformanceMetrics,
  PlayerPerformanceRating,
  PlayerRatingFactor,
  PlayerRatingGrade,
  PlayerRatingPillarKey,
  PlayerRoleProfile,
  PlayerVerdictTag,
} from '../types/deadlock'
import {
  ABANDON_FINAL_BUFFER_S,
  BURST_DEATH_TTK_S,
  DEFAULT_MAP_RADIUS,
  HARD_CC_NAMES,
  HERO_BENCHMARK_FALLBACK_CV,
  HERO_BENCHMARK_MIN_MATCHES,
  LANE_PHASE_CUTOFF_S,
  MID_PHASE_CUTOFF_S,
  MVP_MIN_SCORE,
  PRE_OBJECTIVE_DEATH_WINDOW_S,
  RATING_GRADE_THRESHOLDS,
  RATING_INTER_PILLAR_CORR,
  RATING_ROLE_WEIGHTS,
  RATING_SCORE_BASE,
  RATING_SCORE_SPREAD,
  RUINER_DEAD_TIME_SHARE_PCT,
  RUINER_DEAD_TIME_TEAM_MULT,
  RUINER_DEATH_LOSS_MIN,
  RUINER_DEATH_LOSS_TEAM_MULT,
  RUINER_ECONOMY_TEAM_RATIO,
  RUINER_FEED_MIN_DEATHS,
  RUINER_LANE_DIFF_THRESHOLD,
  RUINER_LANE_EARLY_DEATHS,
  RUINER_LOW_BOSS_SHARE_PCT,
  RUINER_LOW_DAMAGE_SHARE_PCT,
  RUINER_LOW_KP_PCT,
  RUINER_MAX_SCORE,
  RUINER_MAX_TEAM_DELTA,
  RUINER_MIN_TRIGGERS,
  RUINER_OUTLIER_MAX_SCORE,
  RUINER_OUTLIER_TEAM_DELTA,
  RUINER_UNSPENT_EXCESS,
  SAFE_TO_LEAVE_GRACE_S,
  SVP_MIN_SCORE,
  SVP_MIN_TEAM_DELTA,
} from '../constants/analysis-thresholds'
import { clamp, computeMedian, computeRobustZ } from '../utils/math'
import { formatCountRu } from '../utils/pluralize'
import { formatDurationShort } from '../utils/time'
import {
  classifyDeathZone,
  computeItemChurn,
  computeLobbyUnspentMedians,
  overlapsEnemyMidBossKill,
} from './coaching'
import {
  detectEffectiveLane,
  interpolateSnapshotAtTime,
  resolveGuardianOutcome,
} from './coaching-laning'
import {
  buildOffMetaFlair,
  computePlayerOutgoingDamageMap,
  detectOffMetaBuild,
} from './off-meta'

const MIN_SCALES = {
  soulsPerMin: 150,
  permanentBuffsPerMin: 0.12,
  unspentExcess: 350,
  churnLost: 900,
  playerDamagePerMin: 120,
  damagePerSoul: 0.16,
  killParticipationPct: 12,
  hardCcPerMin: 1.5,
  supportHealPerMin: 35,
  mitigatedPerMin: 70,
  healPreventedPerMin: 20,
  bossDamagePerMin: 60,
  bossDamageSharePct: 8,
  deadTimeSharePct: 3.5,
  deathsPerMin: 0.08,
  lateDeaths: 1,
  preObjDeaths: 1,
  burstDeaths: 1,
  goldDeathLossPerMin: 18,
  laneDiff: 650,
  earlyDeaths: 1,
  denies: 2,
} as const

interface RawPlayerExtracted {
  player: MatchPlayer
  roleProfile: PlayerRoleProfile
  metrics: PlayerPerformanceMetrics
  permanentBuffsPerMin: number
  lobbyAvgUnspentSouls: number | null
  unspentExcess: number
  supportHealPerMin: number
  mitigatedPerMin: number
  healPreventedPerMin: number
  bossDamagePerMin: number
  deathsPerMin: number
  goldDeathLossPerMin: number
  utilityCompositePerMin: number
  teamBossDamage: number
  abandonMatchTimeS: number | null
}

function formatTimeMMSS(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds))
  const m = Math.floor(safe / 60)
  const s = safe % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

export function mapScoreToGrade(score: number): PlayerRatingGrade {
  for (const row of RATING_GRADE_THRESHOLDS) {
    if (score >= row.minScore)
      return row.grade
  }
  return 'F'
}

function sumDealerHardCcMs(
  sources: NormalizedMatch['damageMatrix'][number]['sources'],
  dealerTeam: 0 | 1,
  teamBySlot: Map<number, 0 | 1>,
): number {
  let totalMs = 0
  for (const src of sources) {
    if (src.statType !== 6 || !HARD_CC_NAMES[src.sourceName])
      continue
    for (const target of src.targets) {
      const targetTeam = teamBySlot.get(target.targetSlot)
      if (targetTeam !== undefined && targetTeam !== dealerTeam)
        totalMs += target.finalValue
    }
  }
  return totalMs
}

/**
 * Computes Hard CC seconds dealt by each player slot to enemy slots from `damageMatrix` (`stat_type 6`).
 */
export function computePlayerHardCcSecondsMap(match: NormalizedMatch): Map<number, number> {
  const teamBySlot = new Map<number, 0 | 1>()
  for (const p of match.players)
    teamBySlot.set(p.playerSlot, p.team)

  const ccMsBySlot = new Map<number, number>()
  for (const dealer of match.damageMatrix) {
    const dealerTeam = teamBySlot.get(dealer.dealerSlot)
    if (dealerTeam === undefined)
      continue
    const totalMs = sumDealerHardCcMs(dealer.sources, dealerTeam, teamBySlot)
    if (totalMs > 0)
      ccMsBySlot.set(dealer.dealerSlot, (ccMsBySlot.get(dealer.dealerSlot) ?? 0) + totalMs)
  }

  const secondsBySlot = new Map<number, number>()
  for (const [slot, ms] of ccMsBySlot)
    secondsBySlot.set(slot, Number((ms / 1000).toFixed(1)))
  return secondsBySlot
}

function computeBuildShares(
  player: MatchPlayer,
  catalog: DeadlockCatalog,
): { investTotal: number, vitalityShare: number, weaponShare: number } {
  const invest = { weapon: 0, vitality: 0, spirit: 0 }
  for (const entry of player.items) {
    if (entry.soldTimeS !== 0)
      continue
    const item = catalog.items[entry.itemId]
    if (item?.shopable)
      invest[item.slotType] += item.cost
  }
  const investTotal = invest.weapon + invest.vitality + invest.spirit
  return {
    investTotal,
    vitalityShare: investTotal > 0
      ? invest.vitality / investTotal
      : 0,
    weaponShare: investTotal > 0
      ? invest.weapon / investTotal
      : 0,
  }
}

/**
 * Deterministically infers a hero's role profile from `CatalogHero` + build soul investments
 * (never from poor match combat stats, preventing failing carries from self-reclassifying).
 */
export function resolvePlayerRoleProfile(
  player: MatchPlayer,
  catalog: DeadlockCatalog,
): PlayerRoleProfile {
  const hero = catalog.heroes[player.heroId]
  const kit = hero?.kit
  const heroType = hero?.heroType ?? null
  const { investTotal, vitalityShare, weaponShare } = computeBuildShares(player, catalog)

  if (investTotal >= 4800 && weaponShare >= 0.46)
    return 'carry'
  if (heroType === 'healer')
    return 'support'
  if (heroType === 'brawler' || (kit && kit.baseMaxHealth >= 700 && kit.hasHardCcKit))
    return 'frontline'
  const isCarryArchetype = heroType === 'marksman' || heroType === 'assassin'
  if (vitalityShare >= 0.60 || (vitalityShare >= 0.48 && !isCarryArchetype))
    return 'frontline'
  if (isCarryArchetype)
    return 'carry'
  if (kit?.hasHardCcKit && (hero?.tags?.some(t => /support|healer|disabler/i.test(t)) ?? false))
    return 'support'
  return 'balanced'
}

function overlapsAllyObjectiveLoss(
  deathTimeS: number,
  deathDurationS: number,
  match: NormalizedMatch,
  playerTeam: 0 | 1,
): boolean {
  if (overlapsEnemyMidBossKill(deathTimeS, deathDurationS, match, playerTeam))
    return true

  const respawnTimeS = deathTimeS + Math.max(15, deathDurationS)
  return (match.objectives ?? []).some(
    obj =>
      obj.team === playerTeam
      && (obj.kind === 'walker' || obj.kind === 'shrine')
      && obj.destroyedTimeS > 0
      && deathTimeS <= obj.destroyedTimeS
      && respawnTimeS >= obj.destroyedTimeS
      && obj.destroyedTimeS - deathTimeS <= PRE_OBJECTIVE_DEATH_WINDOW_S,
  )
}

function extractDeathMetrics(
  match: NormalizedMatch,
  player: MatchPlayer,
  catalog: DeadlockCatalog,
  isBrawlMode: boolean,
): {
  deadTimeS: number
  deadTimeSharePct: number
  earlyDeaths: number
  lateDeaths: number
  deathsBeforeEnemyObjective: number
  burstDeathsEnemyHalf: number
} {
  const deaths = player.deathDetails ?? []
  const mapRadius = catalog.map?.radius ?? DEFAULT_MAP_RADIUS
  let deadTimeS = 0
  let earlyDeaths = 0
  let lateDeaths = 0
  let deathsBeforeEnemyObjective = 0
  let burstDeathsEnemyHalf = 0

  for (const d of deaths) {
    deadTimeS += d.deathDurationS
    if (d.gameTimeS <= LANE_PHASE_CUTOFF_S)
      earlyDeaths += 1
    if (d.gameTimeS > MID_PHASE_CUTOFF_S)
      lateDeaths += 1
    if (!isBrawlMode && overlapsAllyObjectiveLoss(d.gameTimeS, d.deathDurationS, match, player.team))
      deathsBeforeEnemyObjective += 1
    if (d.timeToKillS > 0 && d.timeToKillS <= BURST_DEATH_TTK_S && d.deathPos) {
      const yNorm = clamp(1 - (d.deathPos.y + mapRadius) / (2 * mapRadius), 0.04, 0.96)
      if (classifyDeathZone(yNorm, player.team, catalog.map?.teamCoreYNorm) === 'enemy_side')
        burstDeathsEnemyHalf += 1
    }
  }

  const deadTimeSharePct = match.durationS > 0
    ? Number(((deadTimeS / match.durationS) * 100).toFixed(1))
    : 0

  return {
    deadTimeS: Math.round(deadTimeS),
    deadTimeSharePct,
    earlyDeaths,
    lateDeaths,
    deathsBeforeEnemyObjective,
    burstDeathsEnemyHalf,
  }
}

function extractLaneMetricsForPlayer(
  match: NormalizedMatch,
  player: MatchPlayer,
  catalog: DeadlockCatalog,
  canScoreLaning: boolean,
  effectiveLaneByAccount: Map<number, number>,
): {
  laneName: string | null
  laneDiffAt9m: number | null
  deniesAt9m: number | null
  guardianOutcome: 'destroyed_first' | 'lost_first' | 'intact' | null
} {
  if (!canScoreLaning) {
    return {
      laneName: null,
      laneDiffAt9m: null,
      deniesAt9m: null,
      guardianOutcome: null,
    }
  }

  const effectiveLane = effectiveLaneByAccount.get(player.accountId) ?? player.assignedLane
  const laneName = catalog.lanes?.[effectiveLane]?.name
    ?? (effectiveLane > 0
      ? `Линия #${effectiveLane}`
      : null)

  const snap9m = interpolateSnapshotAtTime(player.statSnapshots, LANE_PHASE_CUTOFF_S)
  const enemyValues = effectiveLane > 0
    ? match.players
        .filter((p) => {
          if (p.team === player.team)
            return false
          const enemyLane = effectiveLaneByAccount.get(p.accountId) ?? p.assignedLane
          return enemyLane === effectiveLane
        })
        .map(e => interpolateSnapshotAtTime(e.statSnapshots, LANE_PHASE_CUTOFF_S)?.netWorth)
        .filter((v): v is number => typeof v === 'number' && v > 0)
    : []

  const laneDiffAt9m = snap9m && enemyValues.length > 0
    ? Math.round(snap9m.netWorth - computeMedian(enemyValues))
    : null
  const { outcome: guardianOutcome } = resolveGuardianOutcome(match, player.team, effectiveLane)

  return {
    laneName,
    laneDiffAt9m,
    deniesAt9m: snap9m?.denies ?? null,
    guardianOutcome: guardianOutcome ?? null,
  }
}

function extractAllPlayerMetrics(
  match: NormalizedMatch,
  catalog: DeadlockCatalog,
  isBrawlMode: boolean,
  canScoreLaning: boolean,
): RawPlayerExtracted[] {
  const durationMin = Math.max(1, match.durationS / 60)
  const hardCcBySlot = computePlayerHardCcSecondsMap(match)
  const effectiveLaneByAccount = new Map<number, number>()
  if (canScoreLaning) {
    for (const p of match.players) {
      const { effectiveLane } = detectEffectiveLane(match, p)
      effectiveLaneByAccount.set(
        p.accountId,
        effectiveLane > 0
          ? effectiveLane
          : p.assignedLane,
      )
    }
  }

  const teamTotals: Record<0 | 1, { kills: number, damage: number, bossDamage: number }> = {
    0: { kills: 0, damage: 0, bossDamage: 0 },
    1: { kills: 0, damage: 0, bossDamage: 0 },
  }
  for (const p of match.players) {
    teamTotals[p.team].kills += p.kills
    teamTotals[p.team].damage += p.totals.playerDamage
    teamTotals[p.team].bossDamage += p.totals.bossDamage ?? 0
  }

  return match.players.map((player) => {
    const teamSum = teamTotals[player.team]
    const lastSnap = player.statSnapshots?.at(-1)
    const { lobbyAvgUnspentSouls } = computeLobbyUnspentMedians(match, player.accountId, durationMin)
    const { lostSouls: itemChurnLostSouls } = computeItemChurn(player, catalog, match.durationS)
    const deathStats = extractDeathMetrics(match, player, catalog, isBrawlMode)
    const laneStats = extractLaneMetricsForPlayer(match, player, catalog, canScoreLaning, effectiveLaneByAccount)

    const soulsPerMin = Math.round(player.netWorth / durationMin)
    const playerDamage = Math.round(player.totals.playerDamage)
    const playerDamagePerMin = Math.round(playerDamage / durationMin)
    const damageSharePct = teamSum.damage > 0
      ? Number(((playerDamage / teamSum.damage) * 100).toFixed(1))
      : 0
    const damagePerSoul = player.netWorth > 0
      ? Number((playerDamage / player.netWorth).toFixed(2))
      : 0
    const killParticipationPct = teamSum.kills > 0
      ? Math.min(100, Math.round(((player.kills + player.assists) / teamSum.kills) * 100))
      : 0

    const bossDamage = Math.round(player.totals.bossDamage ?? 0)
    const bossDamagePerMin = bossDamage / durationMin
    const bossDamageSharePct = teamSum.bossDamage > 0
      ? Number(((bossDamage / teamSum.bossDamage) * 100).toFixed(1))
      : 0

    const hardCcSeconds = hardCcBySlot.get(player.playerSlot) ?? 0
    const hardCcPerMin = Number((hardCcSeconds / durationMin).toFixed(2))
    const teammateHealing = Math.round(player.totals.teammateHealing)
    const playerBarriering = Math.round(player.totals.playerBarriering ?? 0)
    const damageMitigated = Math.round(player.totals.damageMitigated + (player.totals.damageAbsorbed ?? 0))
    const healPrevented = Math.round(player.totals.healPrevented)
    const supportHealPerMin = (teammateHealing + playerBarriering) / durationMin
    const mitigatedPerMin = damageMitigated / durationMin
    const healPreventedPerMin = healPrevented / durationMin

    const permanentBuffsCount = (player.buffs ?? [])
      .filter(b => b.isPermanent)
      .reduce((sum, b) => sum + b.count, 0)
    const rawUnspent = player.customStats?.unspentGoldMinutes ?? 0
    const avgUnspentSouls = rawUnspent > 0
      ? Math.round(rawUnspent / durationMin)
      : null
    const durationFloor = clamp(Math.round(1350 + durationMin * 25), 1600, 2500)
    const unspentBaseline = Math.max(durationFloor, lobbyAvgUnspentSouls ?? durationFloor)
    const unspentExcess = avgUnspentSouls !== null
      ? Math.max(0, avgUnspentSouls - unspentBaseline)
      : 0

    const goldDeathLoss = Math.round(lastSnap?.goldDeathLoss ?? 0)
    const abandonMatchTimeS = typeof player.abandonMatchTimeS === 'number' && player.abandonMatchTimeS > 0
      ? player.abandonMatchTimeS
      : null

    return {
      player,
      roleProfile: resolvePlayerRoleProfile(player, catalog),
      metrics: {
        soulsPerMin,
        playerDamage,
        playerDamagePerMin,
        damageSharePct,
        damagePerSoul,
        killParticipationPct,
        bossDamage,
        bossDamageSharePct,
        hardCcSeconds,
        hardCcPerMin,
        teammateHealing,
        playerBarriering,
        damageMitigated,
        healPrevented,
        deadTimeS: deathStats.deadTimeS,
        deadTimeSharePct: deathStats.deadTimeSharePct,
        lateDeaths: deathStats.lateDeaths,
        deathsBeforeEnemyObjective: deathStats.deathsBeforeEnemyObjective,
        burstDeathsEnemyHalf: deathStats.burstDeathsEnemyHalf,
        goldDeathLoss,
        laneName: laneStats.laneName,
        laneDiffAt9m: laneStats.laneDiffAt9m,
        earlyDeaths: deathStats.earlyDeaths,
        deniesAt9m: laneStats.deniesAt9m,
        guardianOutcome: laneStats.guardianOutcome,
        permanentBuffsCount,
        avgUnspentSouls,
        itemChurnLostSouls,
      },
      permanentBuffsPerMin: permanentBuffsCount / durationMin,
      lobbyAvgUnspentSouls,
      unspentExcess,
      supportHealPerMin,
      mitigatedPerMin,
      healPreventedPerMin,
      bossDamagePerMin,
      deathsPerMin: player.deaths / durationMin,
      goldDeathLossPerMin: goldDeathLoss / durationMin,
      utilityCompositePerMin: hardCcPerMin * 30 + supportHealPerMin + mitigatedPerMin * 0.35 + healPreventedPerMin,
      teamBossDamage: teamSum.bossDamage,
      abandonMatchTimeS,
    }
  })
}

function computeBlendedZ(params: {
  value: number
  lobbyValues: number[]
  teamValues: number[]
  minScale: number
  benchmark?: HeroBenchmarkMetric | null
  benchmarkMatches?: number
  fallbackCv?: number
  teamDebias?: boolean
  invert?: boolean
}): number {
  const {
    value,
    lobbyValues,
    teamValues,
    minScale,
    benchmark,
    benchmarkMatches = 0,
    fallbackCv = 0.35,
    teamDebias = false,
    invert = false,
  } = params
  const sign = invert
    ? -1
    : 1
  const zLobby = sign * computeRobustZ(value, lobbyValues, minScale)
  const zLocal = teamDebias && teamValues.length >= 3
    ? 0.55 * zLobby + 0.45 * (sign * computeRobustZ(value, teamValues, minScale))
    : zLobby

  if (benchmark && benchmarkMatches >= HERO_BENCHMARK_MIN_MATCHES && Number.isFinite(benchmark.avg)) {
    const rawStd = benchmark.std !== null && benchmark.std > 0
      ? benchmark.std
      : Math.abs(benchmark.avg) * fallbackCv
    const safeStd = Math.max(rawStd, minScale)
    const zHero = clamp((sign * (value - benchmark.avg)) / safeStd, -3, 3)
    return 0.60 * zHero + 0.40 * zLocal
  }
  return zLocal
}

function resolveActiveWeights(
  roleProfile: PlayerRoleProfile,
  canScoreLaning: boolean,
  isBrawlMode: boolean,
): Record<PlayerRatingPillarKey, number> {
  const base = { ...RATING_ROLE_WEIGHTS[roleProfile] }
  if (!canScoreLaning)
    base.laning = 0
  if (isBrawlMode)
    base.objectives = 0

  const sum = Object.values(base).reduce((s, w) => s + w, 0)
  if (sum <= 0)
    return base
  return {
    laning: base.laning / sum,
    economy: base.economy / sum,
    combat: base.combat / sum,
    utility: base.utility / sum,
    objectives: base.objectives / sum,
    survival: base.survival / sum,
  }
}

function computeCompositeScale(weights: Record<PlayerRatingPillarKey, number>): number {
  const vals = Object.values(weights).filter(w => w > 0)
  let variance = 0
  for (let i = 0; i < vals.length; i++) {
    variance += vals[i]! * vals[i]!
    for (let j = i + 1; j < vals.length; j++)
      variance += 2 * RATING_INTER_PILLAR_CORR * vals[i]! * vals[j]!
  }
  return Math.max(0.45, Math.sqrt(variance))
}

function computeLaningPillarZ(
  row: RawPlayerExtracted,
  allRows: RawPlayerExtracted[],
  canScoreLaning: boolean,
): number | null {
  if (!canScoreLaning || row.metrics.laneDiffAt9m === null)
    return null

  const laneDiffZ = clamp(row.metrics.laneDiffAt9m / 900, -2.6, 2.6)
  const earlyDeathsZ = computeRobustZ(
    row.metrics.earlyDeaths,
    allRows.map(r => r.metrics.earlyDeaths),
    MIN_SCALES.earlyDeaths,
  ) * -1
  const deniesZ = row.metrics.deniesAt9m !== null
    ? computeRobustZ(
        row.metrics.deniesAt9m,
        allRows.map(r => r.metrics.deniesAt9m ?? 0),
        MIN_SCALES.denies,
      )
    : 0
  const guardianBonus = row.metrics.guardianOutcome === 'destroyed_first'
    ? 0.45
    : row.metrics.guardianOutcome === 'lost_first'
      ? -0.45
      : 0

  return clamp(laneDiffZ * 0.52 + earlyDeathsZ * 0.28 + deniesZ * 0.12 + guardianBonus, -2.8, 2.8)
}

function computeEconomyPillarZ(
  row: RawPlayerExtracted,
  allRows: RawPlayerExtracted[],
  teamRows: RawPlayerExtracted[],
  bench: HeroRoleBenchmark | undefined,
  isBrawlMode: boolean,
): number {
  const nwZ = computeBlendedZ({
    value: row.metrics.soulsPerMin,
    lobbyValues: allRows.map(r => r.metrics.soulsPerMin),
    teamValues: teamRows.map(r => r.metrics.soulsPerMin),
    minScale: MIN_SCALES.soulsPerMin,
    benchmark: bench?.netWorthPerMin,
    benchmarkMatches: bench?.matches,
    fallbackCv: HERO_BENCHMARK_FALLBACK_CV.netWorthPerMin,
    teamDebias: true,
  })
  const buffsZ = !isBrawlMode
    ? computeRobustZ(
        row.permanentBuffsPerMin,
        allRows.map(r => r.permanentBuffsPerMin),
        MIN_SCALES.permanentBuffsPerMin,
      )
    : 0
  const unspentPenalty = row.unspentExcess > 300
    ? -clamp((row.unspentExcess - 300) / 900, 0, 1.1)
    : 0
  const churnPenalty = row.metrics.itemChurnLostSouls >= 2000
    ? -clamp((row.metrics.itemChurnLostSouls - 1500) / 2200, 0, 0.9)
    : 0

  return clamp(nwZ * 0.78 + buffsZ * 0.14 + unspentPenalty * 0.35 + churnPenalty * 0.3, -2.8, 2.8)
}

function computeCombatPillarZ(
  row: RawPlayerExtracted,
  allRows: RawPlayerExtracted[],
  teamRows: RawPlayerExtracted[],
  bench: HeroRoleBenchmark | undefined,
): number {
  const dmgZ = computeBlendedZ({
    value: row.metrics.playerDamagePerMin,
    lobbyValues: allRows.map(r => r.metrics.playerDamagePerMin),
    teamValues: teamRows.map(r => r.metrics.playerDamagePerMin),
    minScale: MIN_SCALES.playerDamagePerMin,
    benchmark: bench?.playerDamagePerMin,
    benchmarkMatches: bench?.matches,
    fallbackCv: HERO_BENCHMARK_FALLBACK_CV.playerDamagePerMin,
  })
  const dpsZ = computeBlendedZ({
    value: row.metrics.damagePerSoul,
    lobbyValues: allRows.map(r => r.metrics.damagePerSoul),
    teamValues: teamRows.map(r => r.metrics.damagePerSoul),
    minScale: MIN_SCALES.damagePerSoul,
    benchmark: bench?.damagePerSoul,
    benchmarkMatches: bench?.matches,
    fallbackCv: HERO_BENCHMARK_FALLBACK_CV.damagePerSoul,
  })
  const kpZ = computeRobustZ(
    row.metrics.killParticipationPct,
    allRows.map(r => r.metrics.killParticipationPct),
    MIN_SCALES.killParticipationPct,
  )
  return clamp(dmgZ * 0.50 + dpsZ * 0.25 + kpZ * 0.25, -2.8, 2.8)
}

function computeUtilityPillarZ(
  row: RawPlayerExtracted,
  allRows: RawPlayerExtracted[],
  teamRows: RawPlayerExtracted[],
  bench: HeroRoleBenchmark | undefined,
): number {
  const ccZ = computeRobustZ(
    row.metrics.hardCcPerMin,
    allRows.map(r => r.metrics.hardCcPerMin),
    MIN_SCALES.hardCcPerMin,
  )
  const healZ = computeBlendedZ({
    value: row.supportHealPerMin,
    lobbyValues: allRows.map(r => r.supportHealPerMin),
    teamValues: teamRows.map(r => r.supportHealPerMin),
    minScale: MIN_SCALES.supportHealPerMin,
    benchmark: bench?.teammateHealingPerMin,
    benchmarkMatches: bench?.matches,
    fallbackCv: HERO_BENCHMARK_FALLBACK_CV.teammateHealingPerMin,
  })
  const mitZ = computeBlendedZ({
    value: row.mitigatedPerMin,
    lobbyValues: allRows.map(r => r.mitigatedPerMin),
    teamValues: teamRows.map(r => r.mitigatedPerMin),
    minScale: MIN_SCALES.mitigatedPerMin,
    benchmark: bench?.mitigatedPerMin,
    benchmarkMatches: bench?.matches,
    fallbackCv: HERO_BENCHMARK_FALLBACK_CV.mitigatedPerMin,
  })
  const antiHealZ = computeBlendedZ({
    value: row.healPreventedPerMin,
    lobbyValues: allRows.map(r => r.healPreventedPerMin),
    teamValues: teamRows.map(r => r.healPreventedPerMin),
    minScale: MIN_SCALES.healPreventedPerMin,
    benchmark: bench?.healPreventedPerMin,
    benchmarkMatches: bench?.matches,
    fallbackCv: HERO_BENCHMARK_FALLBACK_CV.healPreventedPerMin,
  })

  return clamp(ccZ * 0.34 + healZ * 0.28 + mitZ * 0.24 + antiHealZ * 0.14, -2.8, 2.8)
}

function computeObjectivesPillarZ(
  row: RawPlayerExtracted,
  allRows: RawPlayerExtracted[],
  teamRows: RawPlayerExtracted[],
  bench: HeroRoleBenchmark | undefined,
  isBrawlMode: boolean,
): number | null {
  if (isBrawlMode)
    return null

  const bossPerMinZ = computeBlendedZ({
    value: row.bossDamagePerMin,
    lobbyValues: allRows.map(r => r.bossDamagePerMin),
    teamValues: teamRows.map(r => r.bossDamagePerMin),
    minScale: MIN_SCALES.bossDamagePerMin,
    benchmark: bench?.bossDamagePerMin,
    benchmarkMatches: bench?.matches,
    fallbackCv: HERO_BENCHMARK_FALLBACK_CV.bossDamagePerMin,
    teamDebias: true,
  })
  const bossShareZ = computeRobustZ(
    row.metrics.bossDamageSharePct,
    allRows.map(r => r.metrics.bossDamageSharePct),
    MIN_SCALES.bossDamageSharePct,
  )
  let raw = bossPerMinZ * 0.65 + bossShareZ * 0.35
  // Guard stomp losses where team had no push windows
  if (raw < 0 && row.teamBossDamage < 12000)
    raw *= 0.35
  return clamp(raw, -2.8, 2.8)
}

function computeSurvivalPillarZ(
  row: RawPlayerExtracted,
  allRows: RawPlayerExtracted[],
  teamRows: RawPlayerExtracted[],
  bench: HeroRoleBenchmark | undefined,
): number {
  const deadTimeZ = computeBlendedZ({
    value: row.metrics.deadTimeSharePct,
    lobbyValues: allRows.map(r => r.metrics.deadTimeSharePct),
    teamValues: teamRows.map(r => r.metrics.deadTimeSharePct),
    minScale: MIN_SCALES.deadTimeSharePct,
    teamDebias: true,
    invert: true,
  })
  const deathsRateZ = computeBlendedZ({
    value: row.deathsPerMin,
    lobbyValues: allRows.map(r => r.deathsPerMin),
    teamValues: teamRows.map(r => r.deathsPerMin),
    minScale: MIN_SCALES.deathsPerMin,
    benchmark: bench?.deathsPerMin,
    benchmarkMatches: bench?.matches,
    fallbackCv: HERO_BENCHMARK_FALLBACK_CV.deathsPerMin,
    teamDebias: true,
    invert: true,
  })
  const lateDeathsZ = -computeRobustZ(
    row.metrics.lateDeaths,
    allRows.map(r => r.metrics.lateDeaths),
    MIN_SCALES.lateDeaths,
  )
  const goldLossZ = -computeRobustZ(
    row.goldDeathLossPerMin,
    allRows.map(r => r.goldDeathLossPerMin),
    MIN_SCALES.goldDeathLossPerMin,
  )
  const preObjPenalty = -Math.min(1.4, row.metrics.deathsBeforeEnemyObjective * 0.65)
  const burstPenalty = row.metrics.burstDeathsEnemyHalf >= 2
    ? -Math.min(0.8, (row.metrics.burstDeathsEnemyHalf - 1) * 0.35)
    : 0

  return clamp(
    deadTimeZ * 0.42 + deathsRateZ * 0.24 + lateDeathsZ * 0.14 + goldLossZ * 0.12 + preObjPenalty * 0.45 + burstPenalty * 0.35,
    -2.8,
    2.8,
  )
}

function buildRatingFactors(
  row: RawPlayerExtracted,
  pillarZ: Record<PlayerRatingPillarKey, number | null>,
): PlayerRatingFactor[] {
  const candidates: PlayerRatingFactor[] = []
  const m = row.metrics

  const pushIfSignificant = (
    pillar: PlayerRatingPillarKey,
    z: number | null,
    posLabel: string,
    negLabel: string,
    detail: string,
  ) => {
    if (z === null || Math.abs(z) < 0.45)
      return
    candidates.push({
      pillar,
      label: z >= 0
        ? posLabel
        : negLabel,
      detail,
      direction: z >= 0
        ? 'positive'
        : 'negative',
      impact: Number(z.toFixed(2)),
    })
  }

  pushIfSignificant(
    'laning',
    pillarZ.laning,
    'Сильная линия к 9:00',
    'Провал линии к 9:00',
    m.laneDiffAt9m !== null
      ? `${m.laneDiffAt9m >= 0
        ? '+'
        : ''}${m.laneDiffAt9m.toLocaleString('ru-RU')} душ, ${formatCountRu(m.earlyDeaths, 'ранняя смерть', 'ранние смерти', 'ранних смертей')}`
      : `${formatCountRu(m.earlyDeaths, 'ранняя смерть', 'ранние смерти', 'ранних смертей')}`,
  )
  pushIfSignificant(
    'economy',
    pillarZ.economy,
    'Высокий темп фарма',
    'Отставание по экономике',
    `${m.soulsPerMin.toLocaleString('ru-RU')} душ/мин`,
  )
  pushIfSignificant(
    'combat',
    pillarZ.combat,
    'Высокий боевой импакт',
    'Низкий вклад в бои',
    `${m.damageSharePct}% урона команды, ${m.killParticipationPct}% KP`,
  )
  pushIfSignificant(
    'utility',
    pillarZ.utility,
    'Сильный контроль и фронтлайн',
    'Слабое утилити',
    m.hardCcSeconds >= 10
      ? `${m.hardCcSeconds} с Hard CC, ${m.teammateHealing.toLocaleString('ru-RU')} хила`
      : `${m.teammateHealing.toLocaleString('ru-RU')} хила, ${m.damageMitigated.toLocaleString('ru-RU')} снижено`,
  )
  pushIfSignificant(
    'objectives',
    pillarZ.objectives,
    'Давление на объекты',
    'Слабая игра по объектам',
    `${m.bossDamage.toLocaleString('ru-RU')} урона (${m.bossDamageSharePct}% команды)`,
  )
  pushIfSignificant(
    'survival',
    pillarZ.survival,
    'Высокая выживаемость',
    'Дорогие смерти и таверна',
    `${m.deadTimeSharePct}% матча в таверне (${formatDurationShort(m.deadTimeS)})`,
  )

  const positives = candidates
    .filter(c => c.direction === 'positive')
    .sort((a, b) => b.impact - a.impact)
    .slice(0, 3)
  const negatives = candidates
    .filter(c => c.direction === 'negative')
    .sort((a, b) => a.impact - b.impact)
    .slice(0, 3)

  return [
    ...positives,
    ...negatives,
  ]
}

interface AbandonClassification {
  earliestAbandonS: number | null
  kindByAccount: Map<number, 'leaver' | 'left_safe'>
}

function classifyAbandons(
  rows: RawPlayerExtracted[],
  durationS: number,
): AbandonClassification {
  let earliestAbandonS: number | null = null
  for (const row of rows) {
    const t = row.abandonMatchTimeS
    if (t !== null && durationS - t > ABANDON_FINAL_BUFFER_S && (earliestAbandonS === null || t < earliestAbandonS))
      earliestAbandonS = t
  }

  const kindByAccount = new Map<number, 'leaver' | 'left_safe'>()
  if (earliestAbandonS === null)
    return { earliestAbandonS, kindByAccount }

  for (const row of rows) {
    const t = row.abandonMatchTimeS
    if (t === null || durationS - t <= ABANDON_FINAL_BUFFER_S)
      continue
    const isPrimary = t <= earliestAbandonS + SAFE_TO_LEAVE_GRACE_S
    kindByAccount.set(row.player.accountId, isPrimary ? 'leaver' : 'left_safe')
  }
  return { earliestAbandonS, kindByAccount }
}

function detectEconomyRuinerReason(
  row: RawPlayerExtracted,
  teamRows: RawPlayerExtracted[],
  lobbyAvgUnspent: number | null,
): string | null {
  const m = row.metrics
  const teamMedianNw = computeMedian(teamRows.map(r => r.player.netWorth))
  if (teamMedianNw > 0 && row.player.netWorth < teamMedianNw * RUINER_ECONOMY_TEAM_RATIO) {
    const pctBehind = Math.round((1 - row.player.netWorth / teamMedianNw) * 100)
    return `якорь экономики (-${pctBehind}% душ от медианы команды)`
  }
  const teamMedianDeathLoss = computeMedian(teamRows.map(r => r.metrics.goldDeathLoss))
  if (m.goldDeathLoss >= RUINER_DEATH_LOSS_MIN && m.goldDeathLoss >= teamMedianDeathLoss * RUINER_DEATH_LOSS_TEAM_MULT)
    return `крупные потери душ на смертях (-${m.goldDeathLoss.toLocaleString('ru-RU')} душ)`
  if (m.avgUnspentSouls !== null && lobbyAvgUnspent !== null && m.avgUnspentSouls >= lobbyAvgUnspent + RUINER_UNSPENT_EXCESS)
    return `хронический недотрат душ (в среднем ${m.avgUnspentSouls.toLocaleString('ru-RU')} в кармане)`
  return null
}

function detectFeedOrTavernReason(
  row: RawPlayerExtracted,
  teamRows: RawPlayerExtracted[],
  isBrawlMode: boolean,
): string | null {
  const m = row.metrics
  const teamMedianDeadShare = computeMedian(teamRows.map(r => r.metrics.deadTimeSharePct))
  const tavernOverload = m.deadTimeSharePct >= RUINER_DEAD_TIME_SHARE_PCT
    && m.deadTimeSharePct >= teamMedianDeadShare * RUINER_DEAD_TIME_TEAM_MULT
  if (tavernOverload) {
    const mult = teamMedianDeadShare > 0
      ? (m.deadTimeSharePct / teamMedianDeadShare).toFixed(1)
      : '1.4'
    return `${m.deadTimeSharePct}% времени в таверне (${formatDurationShort(m.deadTimeS)}, x${mult} от команды)`
  }
  const p = row.player
  if (p.deaths >= RUINER_FEED_MIN_DEATHS && p.deaths >= p.kills + p.assists + 3)
    return `тяжелый фид (${p.kills}/${p.deaths}/${p.assists}, больше смертей чем участия в киллах)`
  if (!isBrawlMode && m.deathsBeforeEnemyObjective >= 2)
    return `${formatCountRu(m.deathsBeforeEnemyObjective, 'смерть', 'смерти', 'смертей')} перед потерей Mid-Boss или Walker/Shrine`
  return null
}

function evaluateRuinerTriggers(params: {
  row: RawPlayerExtracted
  teamRows: RawPlayerExtracted[]
  lobbyAvgUnspent: number | null
  isBrawlMode: boolean
  canScoreLaning: boolean
}): string[] {
  const { row, teamRows, lobbyAvgUnspent, isBrawlMode, canScoreLaning } = params
  const m = row.metrics
  const reasons: string[] = []

  const feedReason = detectFeedOrTavernReason(row, teamRows, isBrawlMode)
  if (feedReason)
    reasons.push(feedReason)

  if (
    canScoreLaning
    && (
      (m.laneDiffAt9m !== null && m.laneDiffAt9m <= RUINER_LANE_DIFF_THRESHOLD && m.earlyDeaths >= 1)
      || (m.earlyDeaths >= RUINER_LANE_EARLY_DEATHS && (m.laneDiffAt9m ?? 0) <= -500)
    )
  ) {
    const diffPart = m.laneDiffAt9m !== null
      ? `${m.laneDiffAt9m.toLocaleString('ru-RU')} душ, `
      : ''
    reasons.push(`провал линии к 9:00 (${diffPart}${formatCountRu(m.earlyDeaths, 'ранняя смерть', 'ранние смерти', 'ранних смертей')})`)
  }

  const teamMedianUtility = computeMedian(teamRows.map(r => r.utilityCompositePerMin))
  if (
    m.damageSharePct < RUINER_LOW_DAMAGE_SHARE_PCT
    && (m.killParticipationPct < RUINER_LOW_KP_PCT || isBrawlMode || m.bossDamageSharePct < RUINER_LOW_BOSS_SHARE_PCT)
    && row.utilityCompositePerMin <= teamMedianUtility
  ) {
    reasons.push(
      isBrawlMode
        ? `слабый вклад в бои (${m.damageSharePct}% урона команды, ${m.killParticipationPct}% KP)`
        : `слабый вклад в бои и карту (${m.damageSharePct}% урона по героям, ${m.killParticipationPct}% KP)`,
    )
  }

  const economyReason = detectEconomyRuinerReason(row, teamRows, lobbyAvgUnspent)
  if (economyReason)
    reasons.push(economyReason)

  return reasons
}

function assignMvpAndSvp(
  teamRatings: Record<0 | 1, PlayerPerformanceRating[]>,
  winningTeam: 0 | 1,
  abandons: AbandonClassification,
): { mvpAccountId: number | null, svpAccountId: number | null } {
  const winners = [...teamRatings[winningTeam]]
    .filter(r => abandons.kindByAccount.get(r.accountId) !== 'leaver')
    .sort((a, b) => b.score - a.score)
  let mvpAccountId: number | null = null
  if (winners[0] && winners[0].score >= MVP_MIN_SCORE) {
    mvpAccountId = winners[0].accountId
    winners[0].verdicts.push('mvp')
  }

  const losingTeam: 0 | 1 = winningTeam === 0
    ? 1
    : 0
  const losers = [...teamRatings[losingTeam]]
    .filter(r => abandons.kindByAccount.get(r.accountId) !== 'leaver')
    .sort((a, b) => b.score - a.score)
  let svpAccountId: number | null = null
  if (losers[0] && (losers[0].score >= SVP_MIN_SCORE || losers[0].teamMedianDelta >= SVP_MIN_TEAM_DELTA)) {
    svpAccountId = losers[0].accountId
    losers[0].verdicts.push('svp')
  }

  return { mvpAccountId, svpAccountId }
}

function evaluatePlayerRuinerVerdict(params: {
  rating: PlayerPerformanceRating
  row: RawPlayerExtracted
  sameTeamRows: RawPlayerExtracted[]
  match: NormalizedMatch
  abandonKind: 'leaver' | 'left_safe' | undefined
  isBrawlMode: boolean
  canScoreLaning: boolean
}): boolean {
  const { rating, row, sameTeamRows, match, abandonKind, isBrawlMode, canScoreLaning } = params
  if (abandonKind === 'leaver' && row.abandonMatchTimeS !== null) {
    rating.verdicts.push('leaver', 'ruiner')
    rating.isRuiner = true
    rating.ruinReasons = [`Ливнул на ${formatTimeMMSS(row.abandonMatchTimeS)} (команда играла в меньшинстве)`]
    return true
  }
  if (abandonKind === 'left_safe') {
    rating.verdicts.push('left_safe')
    return false
  }
  if (sameTeamRows.length < 3)
    return false

  const isStandardCandidate = rating.score <= RUINER_MAX_SCORE && rating.teamMedianDelta <= RUINER_MAX_TEAM_DELTA
  const isLosingOutlier = rating.team !== match.winningTeam
    && rating.score <= RUINER_OUTLIER_MAX_SCORE
    && rating.teamMedianDelta <= RUINER_OUTLIER_TEAM_DELTA
  if (!isStandardCandidate && !isLosingOutlier)
    return false

  const triggers = evaluateRuinerTriggers({
    row,
    teamRows: sameTeamRows,
    lobbyAvgUnspent: row.lobbyAvgUnspentSouls,
    isBrawlMode,
    canScoreLaning,
  })

  const minNeeded = isStandardCandidate
    ? RUINER_MIN_TRIGGERS
    : 1
  if (triggers.length < minNeeded)
    return false

  rating.verdicts.push('ruiner')
  rating.isRuiner = true
  rating.ruinReasons = triggers.slice(0, 4)
  return true
}

function assignMatchVerdicts(params: {
  ratings: PlayerPerformanceRating[]
  rowsByAccount: Map<number, RawPlayerExtracted>
  match: NormalizedMatch
  abandons: AbandonClassification
  isBrawlMode: boolean
  canScoreLaning: boolean
}): {
  mvpAccountId: number | null
  svpAccountId: number | null
  ruinerAccountIds: number[]
} {
  const { ratings, rowsByAccount, match, abandons, isBrawlMode, canScoreLaning } = params

  const teamRatings: Record<0 | 1, PlayerPerformanceRating[]> = {
    0: ratings.filter(r => r.team === 0),
    1: ratings.filter(r => r.team === 1),
  }
  const teamMedians: Record<0 | 1, number> = {
    0: computeMedian(teamRatings[0].map(r => r.score)),
    1: computeMedian(teamRatings[1].map(r => r.score)),
  }

  for (const r of ratings)
    r.teamMedianDelta = Math.round(r.score - teamMedians[r.team])

  const { mvpAccountId, svpAccountId } = assignMvpAndSvp(teamRatings, match.winningTeam, abandons)

  const ruinerAccountIds: number[] = []
  for (const r of ratings) {
    const row = rowsByAccount.get(r.accountId)
    if (!row)
      continue
    const sameTeamRows = teamRatings[r.team]
      .map(tr => rowsByAccount.get(tr.accountId))
      .filter((x): x is RawPlayerExtracted => Boolean(x))
    const isRuiner = evaluatePlayerRuinerVerdict({
      rating: r,
      row,
      sameTeamRows,
      match,
      abandonKind: abandons.kindByAccount.get(r.accountId),
      isBrawlMode,
      canScoreLaning,
    })
    if (isRuiner)
      ruinerAccountIds.push(r.accountId)
  }

  return { mvpAccountId, svpAccountId, ruinerAccountIds }
}

/**
 * Computes calibrated 6-pillar performance ratings (`S+ .. F`, `10..99`), `MVP`/`SVP`,
 * primary `"Ливер"` vs `"Вышел после лива"`, and mathematically verified `"Руинер"` verdicts.
 */
export function computeMatchPlayerRatings(params: {
  match: NormalizedMatch
  catalog: DeadlockCatalog
  heroBenchmarks?: Record<number, HeroRoleBenchmark> | null
}): {
  ratings: PlayerPerformanceRating[]
  mvpAccountId: number | null
  svpAccountId: number | null
  ruinerAccountIds: number[]
  usedHeroBenchmarks: boolean
} {
  const { match, catalog, heroBenchmarks } = params
  const isBrawlMode = match.gameMode === 4
  const canScoreLaning = !isBrawlMode && match.durationS >= LANE_PHASE_CUTOFF_S
  const allRows = extractAllPlayerMetrics(match, catalog, isBrawlMode, canScoreLaning)
  const rowsByTeam: Record<0 | 1, RawPlayerExtracted[]> = {
    0: allRows.filter(r => r.player.team === 0),
    1: allRows.filter(r => r.player.team === 1),
  }
  const rowsByAccount = new Map(allRows.map(r => [r.player.accountId, r]))
  const abandons = classifyAbandons(allRows, match.durationS)
  let usedHeroBenchmarks = false

  const ratings: PlayerPerformanceRating[] = allRows.map((row) => {
    const bench = heroBenchmarks?.[row.player.heroId]
    if (bench && bench.matches >= HERO_BENCHMARK_MIN_MATCHES)
      usedHeroBenchmarks = true

    const teamRows = rowsByTeam[row.player.team]
    const pillarZ: Record<PlayerRatingPillarKey, number | null> = {
      laning: computeLaningPillarZ(row, allRows, canScoreLaning),
      economy: computeEconomyPillarZ(row, allRows, teamRows, bench, isBrawlMode),
      combat: computeCombatPillarZ(row, allRows, teamRows, bench),
      utility: computeUtilityPillarZ(row, allRows, teamRows, bench),
      objectives: computeObjectivesPillarZ(row, allRows, teamRows, bench, isBrawlMode),
      survival: computeSurvivalPillarZ(row, allRows, teamRows, bench),
    }

    const activeCanLane = pillarZ.laning !== null
    const weights = resolveActiveWeights(row.roleProfile, activeCanLane, isBrawlMode)

    let zComposite = 0
    const pillars: Record<PlayerRatingPillarKey, number | null> = {
      laning: null,
      economy: null,
      combat: null,
      utility: null,
      objectives: null,
      survival: null,
    }

    const keys: PlayerRatingPillarKey[] = [
      'laning',
      'economy',
      'combat',
      'utility',
      'objectives',
      'survival',
    ]
    for (const key of keys) {
      const z = pillarZ[key]
      if (z === null)
        continue
      zComposite += weights[key] * z
      pillars[key] = Math.round(clamp(RATING_SCORE_BASE + 18 * z, 10, 99))
    }

    const compScale = computeCompositeScale(weights)
    const zNorm = clamp(zComposite / compScale, -2.8, 2.8)
    let score = Math.round(clamp(RATING_SCORE_BASE + RATING_SCORE_SPREAD * zNorm, 10, 99))
    if (abandons.kindByAccount.get(row.player.accountId) === 'leaver')
      score = Math.min(score, 32)

    return {
      accountId: row.player.accountId,
      heroId: row.player.heroId,
      team: row.player.team,
      score,
      grade: mapScoreToGrade(score),
      roleProfile: row.roleProfile,
      teamMedianDelta: 0,
      pillars,
      verdicts: [] as PlayerVerdictTag[],
      abandonMatchTimeS: row.abandonMatchTimeS,
      isRuiner: false,
      ruinReasons: [],
      factors: buildRatingFactors(row, pillarZ),
      metrics: row.metrics,
    }
  })

  const { mvpAccountId, svpAccountId, ruinerAccountIds } = assignMatchVerdicts({
    ratings,
    rowsByAccount,
    match,
    abandons,
    isBrawlMode,
    canScoreLaning,
  })

  const outgoingBySlot = computePlayerOutgoingDamageMap(match)
  for (const rating of ratings) {
    const row = rowsByAccount.get(rating.accountId)
    if (!row)
      continue
    const detection = detectOffMetaBuild({
      player: row.player,
      catalog,
      outgoingDamage: outgoingBySlot.get(row.player.playerSlot) ?? null,
    })
    rating.offMetaFlair = buildOffMetaFlair(detection, {
      won: row.player.team === match.winningTeam,
      score: rating.score,
      isMvp: rating.accountId === mvpAccountId,
      isSvp: rating.accountId === svpAccountId,
      isRuiner: rating.isRuiner,
    })
  }

  return {
    ratings,
    mvpAccountId,
    svpAccountId,
    ruinerAccountIds,
    usedHeroBenchmarks,
  }
}
