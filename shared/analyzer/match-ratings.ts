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
  LOW_IMPACT_LOSS_MAX_SCORE,
  LOW_IMPACT_LOSS_MIN_TEAM_DELTA,
  LOW_IMPACT_MAX_NON_LEAVERS_PER_TEAM,
  LOW_IMPACT_MIN_PILLAR_LOSS_PTS,
  LOW_IMPACT_MIN_TOTAL_LOSS_PTS,
  LOW_IMPACT_REASON_FALLBACK_PTS,
  LOW_IMPACT_REASON_PILLAR_PTS,
  LOW_IMPACT_SECOND_MAX_SCORE,
  LOW_IMPACT_SECOND_MIN_TEAM_DELTA,
  LOW_IMPACT_WIN_MAX_SCORE,
  LOW_IMPACT_WIN_MIN_TEAM_DELTA,
  MID_PHASE_CUTOFF_S,
  MVP_MIN_SCORE,
  PRE_OBJECTIVE_DEATH_WINDOW_S,
  RATING_BLEND_VAR_SCALE,
  RATING_GRADE_THRESHOLDS,
  RATING_INTER_PILLAR_CORR,
  RATING_ROLE_WEIGHTS,
  RATING_SCORE_BASE,
  RATING_SCORE_SPREAD,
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
  computeEffectiveLaneMap,
  interpolateSnapshotAtTime,
  resolveGuardianOutcome,
} from './coaching-laning'
import { isStandardShopItem, isStreetBrawlTier5Item } from './item-eligibility'
import {
  buildOffMetaFlair,
  computePlayerOutgoingDamageMap,
  detectOffMetaBuild,
} from './off-meta'

const MIN_SCALES = {
  soulsPerMin: 150,
  permanentBuffsPerMin: 0.12,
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
  teammateHealPerMin: number
  barrierPerMin: number
  mitigatedPerMin: number
  healPreventedPerMin: number
  bossDamagePerMin: number
  deathsPerMin: number
  goldDeathLossPerMin: number
  teamBossDamage: number
  abandonMatchTimeS: number | null
}

interface PillarSubMetrics {
  laneDiffZ: number
  earlyDeathsZ: number
  nwZ: number
  unspentPenalty: number
  churnPenalty: number
  dmgZ: number
  dpsZ: number
  kpZ: number
  ccZ: number
  healZ: number
  barrierZ: number
  mitZ: number
  antiHealZ: number
  bossPerMinZ: number
  bossShareZ: number
  deadTimeZ: number
  deathsRateZ: number
  lateDeathsZ: number
  goldLossZ: number
  preObjZ: number
  burstPenalty: number
}

interface PlayerRatingAttribution {
  pillarDeltaPts: Record<PlayerRatingPillarKey, number>
  subs: PillarSubMetrics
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
): { investTotal: number, vitalityShare: number, weaponShare: number, spiritShare: number } {
  const invest = { weapon: 0, vitality: 0, spirit: 0 }
  const seen = new Set<number>()
  for (const entry of player.items) {
    if (entry.soldTimeS !== 0 || seen.has(entry.itemId))
      continue
    const item = catalog.items[entry.itemId]
    if (isStandardShopItem(item, 4) && !isStreetBrawlTier5Item(item)) {
      seen.add(entry.itemId)
      invest[item.slotType] += item.cost
    }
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
    spiritShare: investTotal > 0
      ? invest.spirit / investTotal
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
  const { investTotal, vitalityShare, weaponShare, spiritShare } = computeBuildShares(player, catalog)

  if (heroType === 'healer' && (investTotal < 9600 || (weaponShare < 0.5 && spiritShare < 0.55)))
    return 'support'
  if (heroType === 'brawler' && weaponShare < 0.56)
    return 'frontline'
  if (investTotal >= 4800 && (weaponShare >= 0.46 || (spiritShare >= 0.5 && heroType !== 'healer')))
    return 'carry'
  if (kit && kit.baseMaxHealth >= 700 && kit.hasHardCcKit && vitalityShare >= 0.34)
    return 'frontline'
  const isCarryArchetype = heroType === 'marksman' || heroType === 'assassin' || heroType === 'mystic'
  if (vitalityShare >= 0.60 || (vitalityShare >= 0.48 && !isCarryArchetype))
    return 'frontline'
  if (isCarryArchetype)
    return 'carry'
  if (kit?.hasHardCcKit && (hero?.tags?.some(t => /support|healer|disabler/i.test(t)) ?? false))
    return 'support'
  return 'balanced'
}

function projectDeathPosNorm(
  pos: { x: number, y: number } | null | undefined,
  mapRadius: number,
): { xNorm: number, yNorm: number } | null {
  if (!pos)
    return null
  const rawX = (pos.x + mapRadius) / (2 * mapRadius)
  const rawY = 1 - (pos.y + mapRadius) / (2 * mapRadius)
  const dx = rawX - 0.5
  const dy = rawY - 0.5
  const dist = Math.hypot(dx, dy)
  const scale = dist > 0.455 && dist > 0
    ? 0.455 / dist
    : 1
  return { xNorm: 0.5 + dx * scale, yNorm: 0.5 + dy * scale }
}

function overlapsAllyObjectiveLoss(
  deathTimeS: number,
  deathDurationS: number,
  match: NormalizedMatch,
  playerTeam: 0 | 1,
  deathPosNorm?: { xNorm: number, yNorm: number } | null,
): boolean {
  if (overlapsEnemyMidBossKill(deathTimeS, deathDurationS, match, playerTeam, deathPosNorm))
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

function isEnemyHalfBurstDeath(
  death: NonNullable<MatchPlayer['deathDetails']>[number],
  team: 0 | 1,
  mapRadius: number,
  teamCoreYNorm?: [number, number],
): boolean {
  if (death.timeToKillS <= 0 || death.timeToKillS > BURST_DEATH_TTK_S || !death.deathPos)
    return false
  const yNorm = clamp(1 - (death.deathPos.y + mapRadius) / (2 * mapRadius), 0.04, 0.96)
  return classifyDeathZone(yNorm, team, teamCoreYNorm) === 'enemy_side'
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
  const rawRadius = catalog.map?.radius
  const mapRadius = typeof rawRadius === 'number' && rawRadius > 0
    ? rawRadius
    : DEFAULT_MAP_RADIUS
  let deadTimeS = 0
  let earlyDeaths = 0
  let lateDeaths = 0
  let deathsBeforeEnemyObjective = 0
  let burstDeathsEnemyHalf = 0

  for (const d of deaths) {
    const effectiveDeadS = Math.min(
      Math.max(0, d.deathDurationS),
      Math.max(0, match.durationS - d.gameTimeS),
    )
    deadTimeS += effectiveDeadS
    if (d.gameTimeS <= LANE_PHASE_CUTOFF_S)
      earlyDeaths += 1
    if (d.gameTimeS > MID_PHASE_CUTOFF_S)
      lateDeaths += 1
    if (!isBrawlMode && overlapsAllyObjectiveLoss(d.gameTimeS, d.deathDurationS, match, player.team, projectDeathPosNorm(d.deathPos, mapRadius)))
      deathsBeforeEnemyObjective += 1
    if (isEnemyHalfBurstDeath(d, player.team, mapRadius, catalog.map?.teamCoreYNorm))
      burstDeathsEnemyHalf += 1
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
  precomputedHardCcBySlot?: Map<number, number>,
  precomputedEffectiveLaneByAccount?: Map<number, number>,
): RawPlayerExtracted[] {
  const durationMin = Math.max(1, match.durationS / 60)
  const hardCcBySlot = precomputedHardCcBySlot ?? computePlayerHardCcSecondsMap(match)
  const effectiveLaneByAccount = canScoreLaning
    ? (precomputedEffectiveLaneByAccount ?? computeEffectiveLaneMap(match))
    : new Map<number, number>()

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
    const { lostSouls: itemChurnLostSouls } = computeItemChurn(player, catalog, match.durationS, match.unlockedSlotsByTeam?.[player.team])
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
    const teammateHealPerMin = teammateHealing / durationMin
    const barrierPerMin = playerBarriering / durationMin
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
      teammateHealPerMin,
      barrierPerMin,
      mitigatedPerMin,
      healPreventedPerMin,
      bossDamagePerMin,
      deathsPerMin: player.deaths / durationMin,
      goldDeathLossPerMin: goldDeathLoss / durationMin,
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
  const zLocal = teamDebias && teamValues.length >= 5
    ? clamp((0.55 * zLobby + 0.45 * (sign * computeRobustZ(value, teamValues, minScale))) / 0.94, -3, 3)
    : zLobby

  if (benchmark && benchmarkMatches >= HERO_BENCHMARK_MIN_MATCHES && Number.isFinite(benchmark.avg)) {
    const rawStd = benchmark.std !== null && benchmark.std > 0
      ? benchmark.std
      : Math.abs(benchmark.avg) * fallbackCv
    const safeStd = Math.max(rawStd, minScale)
    const zHero = clamp((sign * (value - benchmark.avg)) / safeStd, -3, 3)
    return clamp((0.60 * zHero + 0.40 * zLocal) / RATING_BLEND_VAR_SCALE, -3, 3)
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
  if (isBrawlMode) {
    base.objectives = 0
    base.economy *= 0.45
  }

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
): { z: number | null, laneDiffZ: number, earlyDeathsZ: number } {
  if (!canScoreLaning || row.metrics.laneDiffAt9m === null)
    return { z: null, laneDiffZ: 0, earlyDeathsZ: 0 }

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

  return {
    z: clamp(laneDiffZ * 0.52 + earlyDeathsZ * 0.28 + deniesZ * 0.12 + guardianBonus, -2.8, 2.8),
    laneDiffZ,
    earlyDeathsZ,
  }
}

function computeEconomyPillarZ(
  row: RawPlayerExtracted,
  allRows: RawPlayerExtracted[],
  teamRows: RawPlayerExtracted[],
  bench: HeroRoleBenchmark | undefined,
  isBrawlMode: boolean,
): { z: number, nwZ: number, unspentPenalty: number, churnPenalty: number } {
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

  return {
    z: clamp(nwZ * 0.82 + buffsZ * 0.14 + unspentPenalty * 0.25 + churnPenalty * 0.25, -2.8, 2.8),
    nwZ,
    unspentPenalty,
    churnPenalty,
  }
}

function computeCombatPillarZ(
  row: RawPlayerExtracted,
  allRows: RawPlayerExtracted[],
  teamRows: RawPlayerExtracted[],
  bench: HeroRoleBenchmark | undefined,
): { z: number, dmgZ: number, dpsZ: number, kpZ: number } {
  const dmgZ = computeBlendedZ({
    value: row.metrics.playerDamagePerMin,
    lobbyValues: allRows.map(r => r.metrics.playerDamagePerMin),
    teamValues: teamRows.map(r => r.metrics.playerDamagePerMin),
    minScale: MIN_SCALES.playerDamagePerMin,
    benchmark: bench?.playerDamagePerMin,
    benchmarkMatches: bench?.matches,
    fallbackCv: HERO_BENCHMARK_FALLBACK_CV.playerDamagePerMin,
    teamDebias: true,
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
  const rawKpZ = computeRobustZ(
    row.metrics.killParticipationPct,
    allRows.map(r => r.metrics.killParticipationPct),
    MIN_SCALES.killParticipationPct,
  )
  // Protect dedicated split-pushers carrying team objective pressure from unfair KP penalties
  const isStrongObjectivePusher = row.metrics.bossDamageSharePct >= 30 && row.bossDamagePerMin >= 150
  const kpZ = isStrongObjectivePusher && rawKpZ < -0.35
    ? -0.35
    : rawKpZ
  return {
    z: clamp((dmgZ * 0.50 + dpsZ * 0.25 + kpZ * 0.25) / 0.88, -2.8, 2.8),
    dmgZ,
    dpsZ,
    kpZ,
  }
}

function computeUtilityPillarZ(
  row: RawPlayerExtracted,
  allRows: RawPlayerExtracted[],
  teamRows: RawPlayerExtracted[],
  bench: HeroRoleBenchmark | undefined,
): { z: number, ccZ: number, healZ: number, barrierZ: number, mitZ: number, antiHealZ: number } {
  const ccZ = computeRobustZ(
    row.metrics.hardCcPerMin,
    allRows.map(r => r.metrics.hardCcPerMin),
    MIN_SCALES.hardCcPerMin,
  )
  const healZ = computeBlendedZ({
    value: row.teammateHealPerMin,
    lobbyValues: allRows.map(r => r.teammateHealPerMin),
    teamValues: teamRows.map(r => r.teammateHealPerMin),
    minScale: MIN_SCALES.supportHealPerMin,
    benchmark: bench?.teammateHealingPerMin,
    benchmarkMatches: bench?.matches,
    fallbackCv: HERO_BENCHMARK_FALLBACK_CV.teammateHealingPerMin,
  })
  const barrierZ = computeRobustZ(
    row.barrierPerMin,
    allRows.map(r => r.barrierPerMin),
    MIN_SCALES.supportHealPerMin,
  )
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

  // Role-adapted sub-weights + sub-pillar variance renormalization so supports/tanks match carry SD
  let raw: number
  if (row.roleProfile === 'support') {
    raw = healZ * 0.36 + barrierZ * 0.16 + ccZ * 0.28 + mitZ * 0.10 + antiHealZ * 0.10
  }
  else if (row.roleProfile === 'frontline') {
    raw = mitZ * 0.38 + ccZ * 0.36 + antiHealZ * 0.14 + barrierZ * 0.08 + healZ * 0.04
  }
  else {
    raw = ccZ * 0.34 + mitZ * 0.26 + antiHealZ * 0.18 + healZ * 0.14 + barrierZ * 0.08
  }

  return {
    z: clamp(raw / 0.68, -2.8, 2.8),
    ccZ,
    healZ,
    barrierZ,
    mitZ,
    antiHealZ,
  }
}

function computeObjectivesPillarZ(
  row: RawPlayerExtracted,
  allRows: RawPlayerExtracted[],
  teamRows: RawPlayerExtracted[],
  bench: HeroRoleBenchmark | undefined,
  isBrawlMode: boolean,
): { z: number | null, bossPerMinZ: number, bossShareZ: number } {
  if (isBrawlMode)
    return { z: null, bossPerMinZ: 0, bossShareZ: 0 }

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
  return {
    z: clamp(raw, -2.8, 2.8),
    bossPerMinZ,
    bossShareZ,
  }
}

function computeSurvivalPillarZ(
  row: RawPlayerExtracted,
  allRows: RawPlayerExtracted[],
  teamRows: RawPlayerExtracted[],
  bench: HeroRoleBenchmark | undefined,
  durationS: number,
): {
  z: number
  deadTimeZ: number
  deathsRateZ: number
  lateDeathsZ: number
  goldLossZ: number
  preObjZ: number
  burstPenalty: number
} {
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
  const hasLatePhase = durationS > 1200
  const lateDeathsZ = hasLatePhase
    ? -computeRobustZ(
        row.metrics.lateDeaths,
        allRows.map(r => r.metrics.lateDeaths),
        MIN_SCALES.lateDeaths,
      )
    : 0
  const goldLossZ = -computeRobustZ(
    row.goldDeathLossPerMin,
    allRows.map(r => r.goldDeathLossPerMin),
    MIN_SCALES.goldDeathLossPerMin,
  )
  const preObjZ = computeBlendedZ({
    value: row.metrics.deathsBeforeEnemyObjective,
    lobbyValues: allRows.map(r => r.metrics.deathsBeforeEnemyObjective),
    teamValues: teamRows.map(r => r.metrics.deathsBeforeEnemyObjective),
    minScale: MIN_SCALES.preObjDeaths,
    teamDebias: true,
    invert: true,
  })
  const burstPenalty = row.metrics.burstDeathsEnemyHalf >= 2
    ? -Math.min(0.8, (row.metrics.burstDeathsEnemyHalf - 1) * 0.35)
    : 0

  const rawZ = hasLatePhase
    ? deadTimeZ * 0.40 + deathsRateZ * 0.24 + lateDeathsZ * 0.14 + goldLossZ * 0.10 + preObjZ * 0.12 + burstPenalty * 0.25
    : deadTimeZ * 0.46 + deathsRateZ * 0.30 + goldLossZ * 0.10 + preObjZ * 0.14 + burstPenalty * 0.25

  // AFK guard: players sitting inactive in base with 0 deaths must not earn free +2 sigma survival
  const isLikelyAfk = row.player.deaths === 0
    && row.metrics.playerDamagePerMin < 120
    && row.metrics.soulsPerMin < 350
    && durationS >= 600
  const z = isLikelyAfk
    ? Math.min(0, rawZ)
    : clamp(rawZ, -2.8, 2.8)

  return {
    z,
    deadTimeZ,
    deathsRateZ,
    lateDeathsZ,
    goldLossZ,
    preObjZ,
    burstPenalty,
  }
}

function buildRatingFactors(
  row: RawPlayerExtracted,
  pillarZ: Record<PlayerRatingPillarKey, number | null>,
  attribution: PlayerRatingAttribution,
): PlayerRatingFactor[] {
  const candidates: Array<{ factor: PlayerRatingFactor, weightPts: number }> = []
  const m = row.metrics
  const { pillarDeltaPts, subs } = attribution

  const pushIfSignificant = (
    pillar: PlayerRatingPillarKey,
    z: number | null,
    posLabel: string,
    negLabel: string,
    detail: string,
  ) => {
    const deltaPts = pillarDeltaPts[pillar]
    if (z === null || Math.abs(z) < 0.45 || Math.abs(deltaPts) < 1.5)
      return
    candidates.push({
      weightPts: deltaPts,
      factor: {
        pillar,
        label: z >= 0
          ? posLabel
          : negLabel,
        detail,
        direction: z >= 0
          ? 'positive'
          : 'negative',
        impact: Number(z.toFixed(2)),
      },
    })
  }

  const laningNegLabel = m.laneDiffAt9m !== null && m.laneDiffAt9m > -350 && m.earlyDeaths >= 2
    ? 'Ранние смерти на линии'
    : 'Провал линии к 9:00'
  pushIfSignificant(
    'laning',
    pillarZ.laning,
    'Сильная линия к 9:00',
    laningNegLabel,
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
  const combatDetail = (pillarZ.combat ?? 0) < 0 && subs.kpZ >= -0.3
    ? `${m.playerDamagePerMin.toLocaleString('ru-RU')} урона/мин (${m.damageSharePct}% команды)`
    : `${m.damageSharePct}% урона команды, ${m.killParticipationPct}% KP`
  pushIfSignificant(
    'combat',
    pillarZ.combat,
    'Высокий боевой импакт',
    'Низкий вклад в бои',
    combatDetail,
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
    .filter(c => c.factor.direction === 'positive')
    .sort((a, b) => b.weightPts - a.weightPts)
    .slice(0, 3)
    .map(c => c.factor)
  const negatives = candidates
    .filter(c => c.factor.direction === 'negative')
    .sort((a, b) => a.weightPts - b.weightPts)
    .slice(0, 3)
    .map(c => c.factor)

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

  const PRIMARY_LEAVER_SIMULTANEOUS_S = 5
  for (const row of rows) {
    const t = row.abandonMatchTimeS
    if (t === null || durationS - t <= ABANDON_FINAL_BUFFER_S)
      continue
    const isPrimary = t <= earliestAbandonS + PRIMARY_LEAVER_SIMULTANEOUS_S
    kindByAccount.set(row.player.accountId, isPrimary ? 'leaver' : 'left_safe')
  }
  return { earliestAbandonS, kindByAccount }
}

function formatDeltaPts(deltaPts: number): string {
  return `${deltaPts.toFixed(1)} б.`
}

function formatEconomyDeficitReason(
  row: RawPlayerExtracted,
  teamRows: RawPlayerExtracted[],
  subs: PillarSubMetrics,
  deltaPts: number,
): string {
  const m = row.metrics
  const parts: string[] = []
  const teamMedianNw = computeMedian(teamRows.map(r => r.player.netWorth))
  const buildSoulsPaceText = () => {
    const pctBehind = teamMedianNw > 0
      ? Math.round((1 - row.player.netWorth / teamMedianNw) * 100)
      : 0
    const rel = pctBehind >= 8
      ? ` (-${pctBehind}% от медианы команды)`
      : ''
    return `${m.soulsPerMin.toLocaleString('ru-RU')} душ/мин${rel}`
  }
  if (subs.nwZ < -0.5)
    parts.push(buildSoulsPaceText())
  if (subs.unspentPenalty < -0.4 && m.avgUnspentSouls !== null)
    parts.push(`недотрат ${m.avgUnspentSouls.toLocaleString('ru-RU')} душ`)
  if (subs.churnPenalty < -0.4 && m.itemChurnLostSouls >= 2000)
    parts.push(`потери на перепродажах -${m.itemChurnLostSouls.toLocaleString('ru-RU')}`)
  if (parts.length === 0)
    parts.push(buildSoulsPaceText())
  return `Экономика (${formatDeltaPts(deltaPts)}): ${parts.join(', ')}`
}

function formatSurvivalDeficitReason(
  row: RawPlayerExtracted,
  subs: PillarSubMetrics,
  deltaPts: number,
): string {
  const m = row.metrics
  const parts: string[] = []
  if (subs.deathsRateZ < -0.5 || subs.deadTimeZ < -0.5)
    parts.push(`${formatCountRu(row.player.deaths, 'смерть', 'смерти', 'смертей')}, ${m.deadTimeSharePct}% матча в таверне (${formatDurationShort(m.deadTimeS)})`)
  if (subs.lateDeathsZ < -0.6 && m.lateDeaths >= 3)
    parts.push(`${m.lateDeaths} в лейте`)
  if (subs.goldLossZ < -0.7 && m.goldDeathLoss >= 1500 && row.player.netWorth > 0 && m.goldDeathLoss / row.player.netWorth >= 0.06)
    parts.push(`потеряно ${m.goldDeathLoss.toLocaleString('ru-RU')} душ`)
  if (subs.preObjZ < -0.7 && m.deathsBeforeEnemyObjective >= 3)
    parts.push(`${m.deathsBeforeEnemyObjective} перед потерей объектов`)
  if (subs.burstPenalty <= -0.35 && m.burstDeathsEnemyHalf >= 2)
    parts.push(`${m.burstDeathsEnemyHalf} быстрых смертей на враж. половине`)
  if (parts.length === 0)
    parts.push(`${m.deadTimeSharePct}% матча в таверне (${formatDurationShort(m.deadTimeS)})`)
  return `Выживаемость (${formatDeltaPts(deltaPts)}): ${parts.join(', ')}`
}

function formatCombatDeficitReason(
  row: RawPlayerExtracted,
  subs: PillarSubMetrics,
  deltaPts: number,
): string {
  const m = row.metrics
  const parts: string[] = []
  if (subs.dmgZ < -0.5)
    parts.push(`${m.playerDamagePerMin.toLocaleString('ru-RU')} урона/мин (${m.damageSharePct}% команды)`)
  if (subs.dpsZ < -0.6)
    parts.push(`${m.damagePerSoul} урона/душу`)
  if (subs.kpZ < -0.5)
    parts.push(`${m.killParticipationPct}% KP`)
  if (parts.length === 0)
    parts.push(`${m.playerDamagePerMin.toLocaleString('ru-RU')} урона/мин (${m.damageSharePct}% команды)`)
  return `Боевой вклад (${formatDeltaPts(deltaPts)}): ${parts.join(', ')}`
}

function formatLaningDeficitReason(
  row: RawPlayerExtracted,
  subs: PillarSubMetrics,
  deltaPts: number,
): string {
  const m = row.metrics
  const parts: string[] = []
  if (subs.laneDiffZ < -0.5 && m.laneDiffAt9m !== null)
    parts.push(`${m.laneDiffAt9m.toLocaleString('ru-RU')} душ к 9:00`)
  if (subs.earlyDeathsZ < -0.5 && m.earlyDeaths >= 2)
    parts.push(`${formatCountRu(m.earlyDeaths, 'ранняя смерть', 'ранние смерти', 'ранних смертей')}`)
  if (parts.length === 0 && m.laneDiffAt9m !== null) {
    const sign = m.laneDiffAt9m >= 0
      ? '+'
      : ''
    parts.push(`${sign}${m.laneDiffAt9m.toLocaleString('ru-RU')} душ, ${formatCountRu(m.earlyDeaths, 'ранняя смерть', 'ранние смерти', 'ранних смертей')}`)
  }
  return `Линия (${formatDeltaPts(deltaPts)}): ${parts.join(', ')}`
}

function formatObjectivesDeficitReason(
  row: RawPlayerExtracted,
  subs: PillarSubMetrics,
  deltaPts: number,
): string {
  const m = row.metrics
  const parts: string[] = []
  if (subs.bossPerMinZ < -0.5)
    parts.push(`${m.bossDamage.toLocaleString('ru-RU')} урона по объектам`)
  if (subs.bossShareZ < -0.5)
    parts.push(`${m.bossDamageSharePct}% от команды`)
  if (parts.length === 0)
    parts.push(`${m.bossDamage.toLocaleString('ru-RU')} урона (${m.bossDamageSharePct}% команды)`)
  return `Объекты (${formatDeltaPts(deltaPts)}): ${parts.join(', ')}`
}

function formatUtilityDeficitReason(
  row: RawPlayerExtracted,
  subs: PillarSubMetrics,
  deltaPts: number,
): string {
  const m = row.metrics
  const parts: string[] = []
  if (subs.ccZ < -0.5)
    parts.push(`${m.hardCcSeconds} с Hard CC`)
  if (subs.healZ < -0.5)
    parts.push(`${m.teammateHealing.toLocaleString('ru-RU')} хила союзникам`)
  if (subs.barrierZ < -0.5)
    parts.push(`${m.playerBarriering.toLocaleString('ru-RU')} барьеров`)
  if (subs.mitZ < -0.5)
    parts.push(`${m.damageMitigated.toLocaleString('ru-RU')} урона снижено`)
  if (subs.antiHealZ < -0.5)
    parts.push(`${m.healPrevented.toLocaleString('ru-RU')} антихила`)
  if (parts.length === 0)
    parts.push(`${m.hardCcSeconds} с Hard CC, ${m.damageMitigated.toLocaleString('ru-RU')} снижено`)
  return `Утилити (${formatDeltaPts(deltaPts)}): ${parts.slice(0, 3).join(', ')}`
}

function formatPillarDeficitReason(params: {
  pillar: PlayerRatingPillarKey
  deltaPts: number
  row: RawPlayerExtracted
  teamRows: RawPlayerExtracted[]
  subs: PillarSubMetrics
}): string {
  const { pillar, deltaPts, row, teamRows, subs } = params
  if (pillar === 'economy')
    return formatEconomyDeficitReason(row, teamRows, subs, deltaPts)
  if (pillar === 'survival')
    return formatSurvivalDeficitReason(row, subs, deltaPts)
  if (pillar === 'combat')
    return formatCombatDeficitReason(row, subs, deltaPts)
  if (pillar === 'laning')
    return formatLaningDeficitReason(row, subs, deltaPts)
  if (pillar === 'objectives')
    return formatObjectivesDeficitReason(row, subs, deltaPts)
  return formatUtilityDeficitReason(row, subs, deltaPts)
}

function buildLowImpactReasons(params: {
  row: RawPlayerExtracted
  teamRows: RawPlayerExtracted[]
  attribution: PlayerRatingAttribution
}): string[] {
  const { row, teamRows, attribution } = params
  const sortedNeg = (Object.entries(attribution.pillarDeltaPts) as Array<[PlayerRatingPillarKey, number]>)
    .filter(([, pts]) => pts < 0)
    .sort((a, b) => a[1] - b[1])

  const strong = sortedNeg.filter(([, pts]) => pts <= LOW_IMPACT_REASON_PILLAR_PTS)
  const chosen = strong.length >= 2
    ? strong.slice(0, 3)
    : sortedNeg.filter(([, pts]) => pts <= LOW_IMPACT_REASON_FALLBACK_PTS).slice(0, 3)

  return chosen.map(([pillar, deltaPts]) =>
    formatPillarDeficitReason({
      pillar,
      deltaPts,
      row,
      teamRows,
      subs: attribution.subs,
    }),
  )
}

function hasConfirmedPillarDeficit(attribution: PlayerRatingAttribution): boolean {
  let worstPts = 0
  let sumNegPts = 0
  for (const pts of Object.values(attribution.pillarDeltaPts)) {
    if (pts < worstPts)
      worstPts = pts
    if (pts <= LOW_IMPACT_REASON_FALLBACK_PTS)
      sumNegPts += pts
  }
  return worstPts <= LOW_IMPACT_MIN_PILLAR_LOSS_PTS && sumNegPts <= LOW_IMPACT_MIN_TOTAL_LOSS_PTS
}

function assignMvpAndSvp(
  teamRatings: Record<0 | 1, PlayerPerformanceRating[]>,
  winningTeam: 0 | 1,
  abandons: AbandonClassification,
): { mvpAccountId: number | null, svpAccountId: number | null } {
  const winners = [...teamRatings[winningTeam]]
    .filter(r => !abandons.kindByAccount.has(r.accountId))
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
    .filter(r => !abandons.kindByAccount.has(r.accountId))
    .sort((a, b) => b.score - a.score)
  let svpAccountId: number | null = null
  if (losers[0] && (losers[0].score >= SVP_MIN_SCORE || losers[0].teamMedianDelta >= SVP_MIN_TEAM_DELTA)) {
    svpAccountId = losers[0].accountId
    losers[0].verdicts.push('svp')
  }

  return { mvpAccountId, svpAccountId }
}

interface LowImpactCandidate {
  rating: PlayerPerformanceRating
  row: RawPlayerExtracted
  attribution: PlayerRatingAttribution
  rawDelta: number
}

function collectTeamLowImpactCandidates(params: {
  tRatings: PlayerPerformanceRating[]
  sameTeamRows: RawPlayerExtracted[]
  teamMedian: number
  isWin: boolean
  rowsByAccount: Map<number, RawPlayerExtracted>
  attributionByAccount: Map<number, PlayerRatingAttribution>
  abandons: AbandonClassification
  ruinerAccountIds: number[]
}): LowImpactCandidate[] {
  const {
    tRatings,
    sameTeamRows,
    teamMedian,
    isWin,
    rowsByAccount,
    attributionByAccount,
    abandons,
    ruinerAccountIds,
  } = params
  const maxScore = isWin
    ? LOW_IMPACT_WIN_MAX_SCORE
    : LOW_IMPACT_LOSS_MAX_SCORE
  const minDelta = isWin
    ? LOW_IMPACT_WIN_MIN_TEAM_DELTA
    : LOW_IMPACT_LOSS_MIN_TEAM_DELTA

  const candidates: LowImpactCandidate[] = []
  for (const r of tRatings) {
    const row = rowsByAccount.get(r.accountId)
    const attribution = attributionByAccount.get(r.accountId)
    if (!row || !attribution)
      continue
    const abandonKind = abandons.kindByAccount.get(r.accountId)
    if (abandonKind === 'leaver' && row.abandonMatchTimeS !== null) {
      r.verdicts.push('leaver', 'ruiner')
      r.isRuiner = true
      r.ruinReasons = [`Ливнул на ${formatTimeMMSS(row.abandonMatchTimeS)} (команда играла в меньшинстве)`]
      ruinerAccountIds.push(r.accountId)
      continue
    }
    if (abandonKind === 'left_safe') {
      r.verdicts.push('left_safe')
      continue
    }
    const rawDelta = r.score - teamMedian
    if (sameTeamRows.length >= 3 && r.score <= maxScore && rawDelta <= minDelta && hasConfirmedPillarDeficit(attribution)) {
      candidates.push({
        rating: r,
        row,
        attribution,
        rawDelta,
      })
    }
  }
  return candidates
}

function flagTopLowImpactCandidates(
  candidates: LowImpactCandidate[],
  sameTeamRows: RawPlayerExtracted[],
  ruinerAccountIds: number[],
): void {
  candidates.sort((a, b) => a.rating.score - b.rating.score || a.rawDelta - b.rawDelta)
  let flaggedNonLeavers = 0
  for (const cand of candidates) {
    if (flaggedNonLeavers >= LOW_IMPACT_MAX_NON_LEAVERS_PER_TEAM)
      break
    const failsSecondSlot = flaggedNonLeavers >= 1
      && (cand.rating.score > LOW_IMPACT_SECOND_MAX_SCORE || cand.rawDelta > LOW_IMPACT_SECOND_MIN_TEAM_DELTA)
    if (failsSecondSlot)
      continue
    const reasons = buildLowImpactReasons({
      row: cand.row,
      teamRows: sameTeamRows,
      attribution: cand.attribution,
    })
    if (reasons.length === 0)
      continue
    cand.rating.verdicts.push('ruiner')
    cand.rating.isRuiner = true
    cand.rating.ruinReasons = reasons
    ruinerAccountIds.push(cand.rating.accountId)
    flaggedNonLeavers += 1
  }
}

function assignMatchVerdicts(params: {
  ratings: PlayerPerformanceRating[]
  rowsByAccount: Map<number, RawPlayerExtracted>
  attributionByAccount: Map<number, PlayerRatingAttribution>
  match: NormalizedMatch
  abandons: AbandonClassification
}): {
  mvpAccountId: number | null
  svpAccountId: number | null
  ruinerAccountIds: number[]
} {
  const { ratings, rowsByAccount, attributionByAccount, match, abandons } = params

  const teamRatings: Record<0 | 1, PlayerPerformanceRating[]> = {
    0: ratings.filter(r => r.team === 0),
    1: ratings.filter(r => r.team === 1),
  }
  const activeTeamScores = (team: 0 | 1) => {
    const active = teamRatings[team]
      .filter(r => !abandons.kindByAccount.has(r.accountId))
      .map(r => r.score)
    return active.length >= 2
      ? active
      : teamRatings[team].map(r => r.score)
  }
  const teamMedians: Record<0 | 1, number> = {
    0: computeMedian(activeTeamScores(0)),
    1: computeMedian(activeTeamScores(1)),
  }

  for (const r of ratings)
    r.teamMedianDelta = Math.round(r.score - teamMedians[r.team])

  const { mvpAccountId, svpAccountId } = assignMvpAndSvp(teamRatings, match.winningTeam, abandons)

  const ruinerAccountIds: number[] = []
  for (const team of [0, 1] as const) {
    const tRatings = teamRatings[team]
    const sameTeamRows = tRatings
      .map(tr => rowsByAccount.get(tr.accountId))
      .filter((x): x is RawPlayerExtracted => Boolean(x))
    const candidates = collectTeamLowImpactCandidates({
      tRatings,
      sameTeamRows,
      teamMedian: teamMedians[team],
      isWin: team === match.winningTeam,
      rowsByAccount,
      attributionByAccount,
      abandons,
      ruinerAccountIds,
    })
    flagTopLowImpactCandidates(candidates, sameTeamRows, ruinerAccountIds)
  }

  return { mvpAccountId, svpAccountId, ruinerAccountIds }
}

/**
 * Computes calibrated 6-pillar performance ratings (`S+ .. F`, `10..99`), `MVP`/`SVP`,
 * primary `"Ливер"` vs `"Вышел после лива"`, and mathematically verified `"Низкий импакт"` verdicts.
 */
export function computeMatchPlayerRatings(params: {
  match: NormalizedMatch
  catalog: DeadlockCatalog
  heroBenchmarks?: Record<number, HeroRoleBenchmark> | null
  hardCcBySlot?: Map<number, number>
  effectiveLaneByAccount?: Map<number, number>
}): {
  ratings: PlayerPerformanceRating[]
  mvpAccountId: number | null
  svpAccountId: number | null
  ruinerAccountIds: number[]
  usedHeroBenchmarks: boolean
} {
  const { match, catalog, heroBenchmarks, hardCcBySlot, effectiveLaneByAccount } = params
  const isBrawlMode = match.gameMode === 4
  const canScoreLaning = !isBrawlMode && match.durationS >= LANE_PHASE_CUTOFF_S
  const allRows = extractAllPlayerMetrics(
    match,
    catalog,
    isBrawlMode,
    canScoreLaning,
    hardCcBySlot,
    effectiveLaneByAccount,
  )
  const abandons = classifyAbandons(allRows, match.durationS)
  // Exclude abandoned players from lobby/team reference distributions so leavers do not skew z-scores
  const activeLobbyRows = allRows.filter(r => !abandons.kindByAccount.has(r.player.accountId))
  const refLobbyRows = activeLobbyRows.length >= 4
    ? activeLobbyRows
    : allRows
  const rowsByTeam: Record<0 | 1, RawPlayerExtracted[]> = {
    0: refLobbyRows.filter(r => r.player.team === 0),
    1: refLobbyRows.filter(r => r.player.team === 1),
  }
  const rowsByAccount = new Map(allRows.map(r => [r.player.accountId, r]))
  const attributionByAccount = new Map<number, PlayerRatingAttribution>()
  let usedHeroBenchmarks = false

  const ratings: PlayerPerformanceRating[] = allRows.map((row) => {
    const bench = heroBenchmarks?.[row.player.heroId]
    if (bench && bench.matches >= HERO_BENCHMARK_MIN_MATCHES)
      usedHeroBenchmarks = true

    const teamRows = rowsByTeam[row.player.team]
    const laningRes = computeLaningPillarZ(row, refLobbyRows, canScoreLaning)
    const economyRes = computeEconomyPillarZ(row, refLobbyRows, teamRows, bench, isBrawlMode)
    const combatRes = computeCombatPillarZ(row, refLobbyRows, teamRows, bench)
    const utilityRes = computeUtilityPillarZ(row, refLobbyRows, teamRows, bench)
    const objectivesRes = computeObjectivesPillarZ(row, refLobbyRows, teamRows, bench, isBrawlMode)
    const survivalRes = computeSurvivalPillarZ(row, refLobbyRows, teamRows, bench, match.durationS)

    const pillarZ: Record<PlayerRatingPillarKey, number | null> = {
      laning: laningRes.z,
      economy: economyRes.z,
      combat: combatRes.z,
      utility: utilityRes.z,
      objectives: objectivesRes.z,
      survival: survivalRes.z,
    }

    const activeCanLane = pillarZ.laning !== null
    const weights = resolveActiveWeights(row.roleProfile, activeCanLane, isBrawlMode)
    const compScale = computeCompositeScale(weights)

    let zComposite = 0
    const pillars: Record<PlayerRatingPillarKey, number | null> = {
      laning: null,
      economy: null,
      combat: null,
      utility: null,
      objectives: null,
      survival: null,
    }
    const pillarDeltaPts: Record<PlayerRatingPillarKey, number> = {
      laning: 0,
      economy: 0,
      combat: 0,
      utility: 0,
      objectives: 0,
      survival: 0,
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
      pillarDeltaPts[key] = (RATING_SCORE_SPREAD * weights[key] * z) / compScale
      pillars[key] = Math.round(clamp(RATING_SCORE_BASE + 18 * z, 10, 99))
    }

    const attribution: PlayerRatingAttribution = {
      pillarDeltaPts,
      subs: {
        laneDiffZ: laningRes.laneDiffZ,
        earlyDeathsZ: laningRes.earlyDeathsZ,
        nwZ: economyRes.nwZ,
        unspentPenalty: economyRes.unspentPenalty,
        churnPenalty: economyRes.churnPenalty,
        dmgZ: combatRes.dmgZ,
        dpsZ: combatRes.dpsZ,
        kpZ: combatRes.kpZ,
        ccZ: utilityRes.ccZ,
        healZ: utilityRes.healZ,
        barrierZ: utilityRes.barrierZ,
        mitZ: utilityRes.mitZ,
        antiHealZ: utilityRes.antiHealZ,
        bossPerMinZ: objectivesRes.bossPerMinZ,
        bossShareZ: objectivesRes.bossShareZ,
        deadTimeZ: survivalRes.deadTimeZ,
        deathsRateZ: survivalRes.deathsRateZ,
        lateDeathsZ: survivalRes.lateDeathsZ,
        goldLossZ: survivalRes.goldLossZ,
        preObjZ: survivalRes.preObjZ,
        burstPenalty: survivalRes.burstPenalty,
      },
    }
    attributionByAccount.set(row.player.accountId, attribution)

    const zNorm = clamp(zComposite / compScale, -2.8, 2.8)
    let score = Math.round(clamp(RATING_SCORE_BASE + RATING_SCORE_SPREAD * zNorm, 10, 99))
    const abandonKind = abandons.kindByAccount.get(row.player.accountId)
    if (abandonKind === 'leaver')
      score = Math.min(score, 32)
    const rawFactors = buildRatingFactors(row, pillarZ, attribution)
    const factors = abandonKind === 'leaver'
      ? rawFactors.filter(f => !(f.pillar === 'survival' && f.direction === 'positive'))
      : rawFactors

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
      factors,
      metrics: row.metrics,
    }
  })

  const { mvpAccountId, svpAccountId, ruinerAccountIds } = assignMatchVerdicts({
    ratings,
    rowsByAccount,
    attributionByAccount,
    match,
    abandons,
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
