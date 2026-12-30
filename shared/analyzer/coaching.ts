import type {
  AbilitiesCoachingSection,
  AbilityMaxFirstEntry,
  AbilityMaxFirstRanking,
  AbilityOrderTreeEntry,
  BuffAnalyticsSummary,
  BuildEfficiencyBreakdown,
  BuildInsight,
  CatalogItem,
  CatalogMapObjectiveMarker,
  DeadlockCatalog,
  DeathMapPoint,
  DeathZoneKind,
  EconomyCoachingSection,
  EconomyCurvePoint,
  EconomySourceDiagnosis,
  ImbueAuditItem,
  ImbuedAbilityStatEntry,
  LaneMatchupBenchmark,
  MatchCoachingReport,
  MatchPlayer,
  MatchPlayerStatSnapshot,
  NormalizedMatch,
  PerformanceCurvePoint,
  PlayerHeroBaseline,
  PlayerHeroMetricsBenchmarks,
  PositioningCoachingSection,
  RecommendedItem,
  ThreatProfile,
} from '../types/deadlock'
import {
  BURST_DEATH_TTK_S,
  BURST_DEATH_WARN_COUNT,
  DEFAULT_MAP_RADIUS,
  LANE_PHASE_CUTOFF_S,
  MID_BOSS_DEATH_WINDOW_S,
  MID_PHASE_CUTOFF_S,
  MIN_ABILITY_TREE_MATCHES,
  MIN_CURVE_POINT_SAMPLES,
  MIN_IMBUE_MATCHES,
  UNSPENT_AP_WARN,
} from '../constants/analysis-thresholds'
import { clamp, computeMedian } from '../utils/math'
import { formatCountRu, pluralizeRu } from '../utils/pluralize'
import { buildCoachingActionPlan } from './advice'
import { wilsonLowerBound } from './candidate-pool'
import { buildCombatSection } from './coaching-combat'
import { buildLaningSection, interpolateSnapshotAtTime } from './coaching-laning'
import { isCorruptedReplacementPair, isStandardShopItem } from './item-eligibility'
import { getItemTags } from './item-tags'

function preparePerformanceCurve(curve: PerformanceCurvePoint[]): PerformanceCurvePoint[] {
  if (curve.length === 0)
    return []
  const reliable = curve.filter(pt => pt.samples >= MIN_CURVE_POINT_SAMPLES)
  const source = reliable.length > 0
    ? reliable
    : curve
  return [...source].sort((a, b) => a.gameTimeS - b.gameTimeS)
}

function lerpOpt(a: number | undefined, b: number | undefined, t: number): number | undefined {
  if (a === undefined && b === undefined)
    return undefined
  if (a === undefined)
    return b
  if (b === undefined)
    return a
  return a + (b - a) * t
}

function scaleOpt(val: number | undefined, factor: number): number | undefined {
  return val !== undefined
    ? val * factor
    : undefined
}

/**
 * Scales cumulative benchmark fields proportionally when `match.durationS` extends
 * beyond the reliable performance curve endpoints, preventing 35m benchmarks from
 * being compared raw against 50m match totals.
 */
function scaleEndBenchToDuration(
  endBench: PerformanceCurvePoint | null,
  matchDurationS: number,
): PerformanceCurvePoint | null {
  if (!endBench || endBench.gameTimeS <= 0 || Math.abs(matchDurationS - endBench.gameTimeS) <= 30)
    return endBench
  const factor = clamp(matchDurationS / endBench.gameTimeS, 0.5, 1.6)
  // Keep gameTimeS strictly proportional to scaled totals so benchSoulsPerMin stays unbiased
  return {
    ...endBench,
    gameTimeS: Math.round(endBench.gameTimeS * factor),
    netWorthAvg: endBench.netWorthAvg * factor,
    netWorthStd: endBench.netWorthStd * factor,
    killsAvg: scaleOpt(endBench.killsAvg, factor),
    assistsAvg: scaleOpt(endBench.assistsAvg, factor),
    creepKillsAvg: endBench.creepKillsAvg * factor,
    creepKillsStd: scaleOpt(endBench.creepKillsStd, factor),
    neutralKillsAvg: endBench.neutralKillsAvg * factor,
    neutralKillsStd: scaleOpt(endBench.neutralKillsStd, factor),
    deniesAvg: endBench.deniesAvg * factor,
    deniesStd: scaleOpt(endBench.deniesStd, factor),
    playerDamageAvg: endBench.playerDamageAvg * factor,
    playerDamageStd: scaleOpt(endBench.playerDamageStd, factor),
    bossDamageAvg: endBench.bossDamageAvg * factor,
    bossDamageStd: scaleOpt(endBench.bossDamageStd, factor),
    bossKillsAvg: scaleOpt(endBench.bossKillsAvg, factor),
    deathsAvg: endBench.deathsAvg * factor,
    deathsStd: scaleOpt(endBench.deathsStd, factor),
    playerHealingAvg: scaleOpt(endBench.playerHealingAvg, factor),
    goldLaneCreepAvg: endBench.goldLaneCreepAvg * factor,
    goldLaneCreepOrbsAvg: scaleOpt(endBench.goldLaneCreepOrbsAvg, factor),
    goldNeutralCreepAvg: endBench.goldNeutralCreepAvg * factor,
    goldNeutralCreepOrbsAvg: scaleOpt(endBench.goldNeutralCreepOrbsAvg, factor),
    goldPlayerAvg: scaleOpt(endBench.goldPlayerAvg, factor),
    goldPlayerOrbsAvg: scaleOpt(endBench.goldPlayerOrbsAvg, factor),
    goldBreakableAvg: endBench.goldBreakableAvg * factor,
    goldTreasureAvg: scaleOpt(endBench.goldTreasureAvg, factor),
    goldBossAvg: endBench.goldBossAvg * factor,
    goldBossOrbAvg: scaleOpt(endBench.goldBossOrbAvg, factor),
    goldDeathLossAvg: scaleOpt(endBench.goldDeathLossAvg, factor),
    goldDeniedAvg: scaleOpt(endBench.goldDeniedAvg, factor),
    permanentBuffsAvg: endBench.permanentBuffsAvg !== null
      ? endBench.permanentBuffsAvg * factor
      : null,
  }
}

function interpolateCurvePoint(
  sortedCurve: PerformanceCurvePoint[],
  targetTimeS: number,
): PerformanceCurvePoint | null {
  if (sortedCurve.length === 0)
    return null
  const clampedTimeS = clamp(targetTimeS, sortedCurve[0]!.gameTimeS, sortedCurve.at(-1)!.gameTimeS)

  let lower = sortedCurve[0]!
  let upper = sortedCurve.at(-1)!
  for (const pt of sortedCurve) {
    if (pt.gameTimeS <= clampedTimeS)
      lower = pt
    if (pt.gameTimeS >= clampedTimeS) {
      upper = pt
      break
    }
  }
  if (lower.gameTimeS === upper.gameTimeS)
    return lower

  const t = (clampedTimeS - lower.gameTimeS) / (upper.gameTimeS - lower.gameTimeS)
  const lerp = (a: number, b: number) => a + (b - a) * t
  const permBuffs = lower.permanentBuffsAvg !== null && upper.permanentBuffsAvg !== null
    ? lerp(lower.permanentBuffsAvg, upper.permanentBuffsAvg)
    : upper.permanentBuffsAvg ?? lower.permanentBuffsAvg

  return {
    gameTimeS: clampedTimeS,
    netWorthAvg: lerp(lower.netWorthAvg, upper.netWorthAvg),
    netWorthStd: lerp(lower.netWorthStd, upper.netWorthStd),
    killsAvg: lerpOpt(lower.killsAvg, upper.killsAvg, t),
    assistsAvg: lerpOpt(lower.assistsAvg, upper.assistsAvg, t),
    creepKillsAvg: lerp(lower.creepKillsAvg, upper.creepKillsAvg),
    creepKillsStd: lerpOpt(lower.creepKillsStd, upper.creepKillsStd, t),
    neutralKillsAvg: lerp(lower.neutralKillsAvg, upper.neutralKillsAvg),
    neutralKillsStd: lerpOpt(lower.neutralKillsStd, upper.neutralKillsStd, t),
    deniesAvg: lerp(lower.deniesAvg, upper.deniesAvg),
    deniesStd: lerpOpt(lower.deniesStd, upper.deniesStd, t),
    playerDamageAvg: lerp(lower.playerDamageAvg, upper.playerDamageAvg),
    playerDamageStd: lerpOpt(lower.playerDamageStd, upper.playerDamageStd, t),
    bossDamageAvg: lerp(lower.bossDamageAvg, upper.bossDamageAvg),
    bossDamageStd: lerpOpt(lower.bossDamageStd, upper.bossDamageStd, t),
    bossKillsAvg: lerpOpt(lower.bossKillsAvg, upper.bossKillsAvg, t),
    deathsAvg: lerp(lower.deathsAvg, upper.deathsAvg),
    deathsStd: lerpOpt(lower.deathsStd, upper.deathsStd, t),
    playerHealingAvg: lerpOpt(lower.playerHealingAvg, upper.playerHealingAvg, t),
    goldLaneCreepAvg: lerp(lower.goldLaneCreepAvg, upper.goldLaneCreepAvg),
    goldLaneCreepOrbsAvg: lerpOpt(lower.goldLaneCreepOrbsAvg, upper.goldLaneCreepOrbsAvg, t),
    goldNeutralCreepAvg: lerp(lower.goldNeutralCreepAvg, upper.goldNeutralCreepAvg),
    goldNeutralCreepOrbsAvg: lerpOpt(lower.goldNeutralCreepOrbsAvg, upper.goldNeutralCreepOrbsAvg, t),
    goldPlayerAvg: lerpOpt(lower.goldPlayerAvg, upper.goldPlayerAvg, t),
    goldPlayerOrbsAvg: lerpOpt(lower.goldPlayerOrbsAvg, upper.goldPlayerOrbsAvg, t),
    goldBreakableAvg: lerp(lower.goldBreakableAvg, upper.goldBreakableAvg),
    goldTreasureAvg: lerpOpt(lower.goldTreasureAvg, upper.goldTreasureAvg, t),
    goldBossAvg: lerp(lower.goldBossAvg, upper.goldBossAvg),
    goldBossOrbAvg: lerpOpt(lower.goldBossOrbAvg, upper.goldBossOrbAvg, t),
    goldDeathLossAvg: lerpOpt(lower.goldDeathLossAvg, upper.goldDeathLossAvg, t),
    goldDeniedAvg: lerpOpt(lower.goldDeniedAvg, upper.goldDeniedAvg, t),
    permanentBuffsAvg: permBuffs,
    samples: Math.round(lerp(lower.samples, upper.samples)),
  }
}

function buildEconomyCurve(
  snapshots: MatchPlayerStatSnapshot[] | undefined,
  durationS: number,
  curve: PerformanceCurvePoint[],
): EconomyCurvePoint[] {
  if (!snapshots || snapshots.length === 0 || durationS <= 0)
    return []
  const firstTickS = curve[0]?.gameTimeS ?? Infinity
  const lastPt = curve.at(-1)
  return snapshots.map((snap) => {
    let benchNw: number | null = null
    if (curve.length > 0 && snap.timeStampS >= firstTickS - 45) {
      if (lastPt && snap.timeStampS > lastPt.gameTimeS + 30 && lastPt.gameTimeS > 0) {
        const factor = clamp(snap.timeStampS / lastPt.gameTimeS, 1, 1.6)
        benchNw = Math.round(lastPt.netWorthAvg * factor)
      }
      else {
        const bench = interpolateCurvePoint(curve, snap.timeStampS)
        benchNw = bench
          ? Math.round(bench.netWorthAvg)
          : null
      }
    }
    return {
      minute: Math.max(1, Math.round(snap.timeStampS / 60)),
      playerNw: Math.round(snap.netWorth),
      benchNw,
      diff: benchNw !== null
        ? Math.round(snap.netWorth - benchNw)
        : null,
    }
  })
}

function aggregateTopPermanentBuffs(
  player: MatchPlayer,
  catalog: DeadlockCatalog,
): { count: number, topBuffs: EconomyCoachingSection['topBuffs'] } {
  const permBuffs = (player.buffs ?? []).filter(b => b.isPermanent)
  const count = permBuffs.reduce((sum, b) => sum + b.count, 0)
  const buffAgg = new Map<string, { label: string, count: number, totalValue: number }>()

  for (const buff of permBuffs) {
    const label = catalog.permanentBuffs?.[buff.type]?.buffTypeName
      ?? buff.type.replace(/_permanent_pickup(?:_lv\d)?/i, '').replace(/_/g, ' ')
    const existing = buffAgg.get(label)
    if (existing) {
      existing.count += buff.count
      existing.totalValue = Number((existing.totalValue + buff.totalStatValue).toFixed(1))
    }
    else {
      buffAgg.set(label, { label, count: buff.count, totalValue: buff.totalStatValue })
    }
  }

  return {
    count,
    topBuffs: [
      ...buffAgg.values(),
    ]
      .sort((a, b) => b.count - a.count)
      .slice(0, 4),
  }
}

export function computeLobbyUnspentMedians(
  match: NormalizedMatch,
  targetAccountId: number,
  durationMin: number,
): { lobbyAvgUnspentSouls: number | null, lobbyAvgUnspentAp: number | null } {
  const others = match.players.filter(p => p.accountId !== targetAccountId)
  const source = others.length > 0
    ? others
    : match.players

  const soulsValues = source
    .map(p => p.customStats?.unspentGoldMinutes ?? 0)
    .filter(v => v > 0)
    .map(v => v / durationMin)
  const apValues = source
    .map(p => p.customStats?.unspentApMinutes ?? 0)
    .filter(v => v > 0)
    .map(v => v / durationMin)

  return {
    lobbyAvgUnspentSouls: soulsValues.length > 0
      ? Math.round(computeMedian(soulsValues))
      : null,
    lobbyAvgUnspentAp: apValues.length > 0
      ? Number(computeMedian(apValues).toFixed(1))
      : null,
  }
}

export function extractPlayerGoldSources(lastSnap: MatchPlayerStatSnapshot | undefined): EconomyCoachingSection['goldSources'] {
  if (!lastSnap) {
    return {
      laneCreeps: 0,
      neutrals: 0,
      killsAndAssists: 0,
      objectives: 0,
      breakablesAndUrn: 0,
      deathLoss: 0,
    }
  }

  // `gold_player` from Valve already includes `gold_assists`; only add `goldAssists` when falling back to gold_sources[1]
  const killsAndAssists = lastSnap.goldPlayerIncludesAssists === false
    ? lastSnap.goldPlayer + lastSnap.goldAssists + (lastSnap.goldPlayerOrbs ?? 0)
    : lastSnap.goldPlayer + (lastSnap.goldPlayerOrbs ?? 0)

  return {
    laneCreeps: Math.round(lastSnap.goldLaneCreep + lastSnap.goldLaneCreepOrbs),
    neutrals: Math.round(lastSnap.goldNeutralCreep + (lastSnap.goldNeutralCreepOrbs ?? 0)),
    killsAndAssists: Math.round(killsAndAssists),
    objectives: Math.round(lastSnap.goldBoss + (lastSnap.goldBossOrb ?? 0)),
    breakablesAndUrn: Math.round(lastSnap.goldBreakable + lastSnap.goldTreasure),
    itemsAndAbilities: Math.round(lastSnap.goldOther ?? 0),
    deathLoss: Math.round(lastSnap.goldDeathLoss),
  }
}

function buildEconomySourceDiagnoses(
  goldSources: EconomyCoachingSection['goldSources'],
  endBench: PerformanceCurvePoint | null,
  isBrawlMode: boolean,
): EconomySourceDiagnosis[] {
  if (!endBench || isBrawlMode)
    return []

  const benchLane = Math.round(endBench.goldLaneCreepAvg + (endBench.goldLaneCreepOrbsAvg ?? 0))
  const benchNeutrals = Math.round(endBench.goldNeutralCreepAvg + (endBench.goldNeutralCreepOrbsAvg ?? 0))
  const benchObjectives = Math.round(endBench.goldBossAvg + (endBench.goldBossOrbAvg ?? 0))
  const benchBreakables = Math.round(endBench.goldBreakableAvg + (endBench.goldTreasureAvg ?? 0))
  const benchDeathLoss = endBench.goldDeathLossAvg !== undefined
    ? Math.round(endBench.goldDeathLossAvg)
    : 0

  const rows: EconomySourceDiagnosis[] = []
  if (benchLane >= 2000) {
    rows.push({
      source: 'lane',
      label: 'Волны крипов',
      playerValue: goldSources.laneCreeps,
      benchValue: benchLane,
      diff: goldSources.laneCreeps - benchLane,
    })
  }
  if (benchNeutrals >= 1200) {
    rows.push({
      source: 'neutrals',
      label: 'Нейтралы',
      playerValue: goldSources.neutrals,
      benchValue: benchNeutrals,
      diff: goldSources.neutrals - benchNeutrals,
    })
  }
  if (benchObjectives >= 800) {
    rows.push({
      source: 'objectives',
      label: 'Объективы',
      playerValue: goldSources.objectives,
      benchValue: benchObjectives,
      diff: goldSources.objectives - benchObjectives,
    })
  }
  if (benchBreakables >= 600) {
    rows.push({
      source: 'breakables',
      label: 'Ящики и урна',
      playerValue: goldSources.breakablesAndUrn,
      benchValue: benchBreakables,
      diff: goldSources.breakablesAndUrn - benchBreakables,
    })
  }
  if (benchDeathLoss >= 300) {
    rows.push({
      source: 'deathLoss',
      label: 'Потери на смертях',
      playerValue: goldSources.deathLoss,
      benchValue: benchDeathLoss,
      diff: benchDeathLoss - goldSources.deathLoss, // negative = lost more than benchmark
    })
  }

  return rows.sort((a, b) => a.diff - b.diff)
}

function analyzeEconomyPhaseTrend(
  snapshots: MatchPlayerStatSnapshot[] | undefined,
  durationS: number,
  curve: PerformanceCurvePoint[],
  isBrawlMode: boolean,
): { phaseTrend: EconomyCoachingSection['phaseTrend'], laneToMidDelta: number | null } {
  if (isBrawlMode || durationS < MID_PHASE_CUTOFF_S + 180 || curve.length === 0)
    return { phaseTrend: null, laneToMidDelta: null }

  const snap9m = interpolateSnapshotAtTime(snapshots, LANE_PHASE_CUTOFF_S)
  const snap20m = interpolateSnapshotAtTime(snapshots, MID_PHASE_CUTOFF_S)
  const bench9m = interpolateCurvePoint(curve, LANE_PHASE_CUTOFF_S)
  const bench20m = interpolateCurvePoint(curve, MID_PHASE_CUTOFF_S)
  if (!snap9m || !snap20m || !bench9m || !bench20m)
    return { phaseTrend: null, laneToMidDelta: null }

  const diff9m = snap9m.netWorth - bench9m.netWorthAvg
  const diff20m = snap20m.netWorth - bench20m.netWorthAvg
  const laneToMidDelta = Math.round(diff20m - diff9m)

  if (diff9m >= 500 && diff20m <= -1200 && laneToMidDelta <= -2200)
    return { phaseTrend: 'fell_off', laneToMidDelta }
  if (diff9m <= -600 && diff20m >= 800 && laneToMidDelta >= 2000)
    return { phaseTrend: 'comeback', laneToMidDelta }
  if (diff9m >= 600 && laneToMidDelta >= 2200)
    return { phaseTrend: 'snowball', laneToMidDelta }
  return { phaseTrend: 'steady', laneToMidDelta }
}

/**
 * Counts non-upgraded sold items and 50% soul loss while excluding:
 * - Broker corrupted item swaps (same `itemId` replaced within ±2s or bit 23 set)
 * - Normal single T1 late-game slot swap when inventory is full (12 slots, 28m+)
 */
export function computeItemChurn(
  player: MatchPlayer,
  catalog: DeadlockCatalog,
  durationS: number,
  unlockedSlots?: number,
): { soldCount: number, lostSouls: number, soldItemNames: string[] } {
  const activeCount = new Set(
    player.items
      .filter(i => i.soldTimeS === 0 && isStandardShopItem(catalog.items[i.itemId], 4))
      .map(i => i.itemId),
  ).size

  const slotCap = unlockedSlots ?? 12
  let soldCount = 0
  let lostSouls = 0
  let lateT1SwapCount = 0
  const soldCandidates: Array<{ name: string, cost: number }> = []

  for (const entry of player.items) {
    if (entry.soldTimeS <= 0 || entry.isUpgraded || entry.isCorrupted)
      continue
    const item = catalog.items[entry.itemId]
    if (!isStandardShopItem(item, 4))
      continue

    // Forgive Valve's immediate shop undo window (100% refund)
    if (entry.soldTimeS - entry.gameTimeS <= 10)
      continue

    if (isCorruptedReplacementPair(entry, player.items))
      continue

    const isNormalLateT1SlotFree = item.tier === 1
      && activeCount >= Math.max(8, slotCap - 1)
      && entry.soldTimeS >= 1080
      && durationS >= 1200
    if (isNormalLateT1SlotFree && lateT1SwapCount < 2) {
      lateT1SwapCount += 1
      continue
    }

    soldCount += 1
    lostSouls += Math.round(item.cost * 0.5)
    soldCandidates.push({ name: item.name, cost: item.cost })
  }

  soldCandidates.sort((a, b) => b.cost - a.cost)
  return {
    soldCount,
    lostSouls,
    soldItemNames: soldCandidates.slice(0, 2).map(s => s.name),
  }
}

function formatEconomySummary(soulsPerMin: number, benchSoulsPerMin: number | null): string {
  if (benchSoulsPerMin === null)
    return `Средний темп экономики: ${soulsPerMin.toLocaleString('ru-RU')} душ/мин.`
  const delta = soulsPerMin - benchSoulsPerMin
  if (delta >= 60)
    return `Сильный темп фарма: ${soulsPerMin.toLocaleString('ru-RU')} душ/мин (+${delta} к среднему на ранге).`
  if (delta <= -60)
    return `Темп фарма отстаёт на ${Math.abs(delta)} душ/мин от среднего на ранге (${benchSoulsPerMin.toLocaleString('ru-RU')}/мин).`
  return `Темп фарма на уровне ранга (${soulsPerMin.toLocaleString('ru-RU')} душ/мин).`
}

function resolveBuffBenchmarks(
  buffAnalytics: BuffAnalyticsSummary | null | undefined,
  endBench: PerformanceCurvePoint | null,
  durationMin: number,
  isBrawlMode: boolean,
): { benchPermanentBuffs: number | null, benchTempBuffs: number | null } {
  if (isBrawlMode)
    return { benchPermanentBuffs: null, benchTempBuffs: null }

  const durationScale = clamp(durationMin / 30, 0.5, 1.6)
  const unbiasedPerm = typeof buffAnalytics?.avgPermanentBuffs === 'number'
    ? Number((buffAnalytics.avgPermanentBuffs * durationScale).toFixed(1))
    : null
  const curvePerm = typeof endBench?.permanentBuffsAvg === 'number'
    ? Number(endBench.permanentBuffsAvg.toFixed(1))
    : null
  const benchTempBuffs = typeof buffAnalytics?.avgTempBuffs === 'number'
    ? Number((buffAnalytics.avgTempBuffs * durationScale).toFixed(1))
    : null

  return {
    benchPermanentBuffs: unbiasedPerm ?? curvePerm,
    benchTempBuffs,
  }
}

function computeEconomyScore(params: {
  netWorthZScore: number | null
  avgUnspentSouls: number | null
  lobbyAvgUnspentSouls: number | null
  durationMin: number
  permanentBuffsCount: number
  benchPermanentBuffs: number | null
  itemChurnLostSouls: number
  isBrawlMode: boolean
}): number {
  const {
    netWorthZScore,
    avgUnspentSouls,
    lobbyAvgUnspentSouls,
    durationMin,
    permanentBuffsCount,
    benchPermanentBuffs,
    itemChurnLostSouls,
    isBrawlMode,
  } = params

  let score = 68
  if (netWorthZScore !== null)
    score += clamp(netWorthZScore * 16, -24, 24)
  if (avgUnspentSouls !== null) {
    const durationFloor = clamp(Math.round(1350 + durationMin * 25), 1600, 2500)
    const baseline = Math.max(durationFloor, lobbyAvgUnspentSouls ?? durationFloor)
    if (avgUnspentSouls > baseline + 350)
      score -= clamp((avgUnspentSouls - baseline - 350) / 140, 0, 12)
  }
  if (!isBrawlMode && benchPermanentBuffs !== null && benchPermanentBuffs >= 4)
    score += clamp((permanentBuffsCount - benchPermanentBuffs) * 1.4, -8, 8)
  if (itemChurnLostSouls >= 2000)
    score -= clamp((itemChurnLostSouls - 1600) / 600, 0, 8)
  return Math.round(clamp(score, 15, 100))
}

function buildEconomySection(params: {
  match: NormalizedMatch
  player: MatchPlayer
  catalog: DeadlockCatalog
  curve: PerformanceCurvePoint[]
  endBench: PerformanceCurvePoint | null
  buffAnalytics?: BuffAnalyticsSummary | null
  lobbyAvgUnspentSouls: number | null
  isBrawlMode: boolean
}): { section: EconomyCoachingSection, score: number } {
  const {
    match,
    player,
    catalog,
    curve,
    endBench,
    buffAnalytics,
    lobbyAvgUnspentSouls,
    isBrawlMode,
  } = params
  const durationMin = Math.max(1, match.durationS / 60)
  const soulsPerMin = Math.round(player.netWorth / durationMin)
  const benchDurMin = endBench && endBench.gameTimeS > 0
    ? Math.max(1, endBench.gameTimeS / 60)
    : durationMin
  const benchSoulsPerMin = endBench
    ? Math.round(endBench.netWorthAvg / benchDurMin)
    : null
  const netWorthZScore = endBench && endBench.netWorthStd > 100
    ? Number(((player.netWorth - endBench.netWorthAvg) / endBench.netWorthStd).toFixed(2))
    : null

  const goldSources = extractPlayerGoldSources(player.statSnapshots?.at(-1))
  const sourceDiagnoses = buildEconomySourceDiagnoses(goldSources, endBench, isBrawlMode)
  const { phaseTrend, laneToMidDelta } = analyzeEconomyPhaseTrend(player.statSnapshots, match.durationS, curve, isBrawlMode)

  const rawUnspentGoldMin = player.customStats?.unspentGoldMinutes ?? 0
  const avgUnspentSouls = rawUnspentGoldMin > 0
    ? Math.round(rawUnspentGoldMin / durationMin)
    : null
  const { count: permanentBuffsCount, topBuffs } = aggregateTopPermanentBuffs(player, catalog)
  const { benchPermanentBuffs, benchTempBuffs } = resolveBuffBenchmarks(buffAnalytics, endBench, durationMin, isBrawlMode)
  const tempBuffsCount = player.customStats?.tempPowerUps ?? 0
  const { soldCount: itemChurnSoldCount, lostSouls: itemChurnLostSouls, soldItemNames: itemChurnSoldNames } = computeItemChurn(
    player,
    catalog,
    match.durationS,
    match.unlockedSlotsByTeam?.[player.team],
  )

  const score = computeEconomyScore({
    netWorthZScore,
    avgUnspentSouls,
    lobbyAvgUnspentSouls,
    durationMin,
    permanentBuffsCount,
    benchPermanentBuffs,
    itemChurnLostSouls,
    isBrawlMode,
  })

  return {
    section: {
      soulsPerMin,
      benchSoulsPerMin,
      netWorthZScore,
      goldSources,
      sourceDiagnoses: sourceDiagnoses.length > 0
        ? sourceDiagnoses
        : undefined,
      phaseTrend,
      laneToMidDelta,
      avgUnspentSouls,
      lobbyAvgUnspentSouls,
      permanentBuffsCount,
      benchPermanentBuffs,
      tempBuffsCount,
      benchTempBuffs,
      itemChurnSoldCount,
      itemChurnLostSouls,
      itemChurnSoldNames: itemChurnSoldNames.length > 0
        ? itemChurnSoldNames
        : undefined,
      topBuffs,
      curveComparison: buildEconomyCurve(player.statSnapshots, match.durationS, curve),
      summary: formatEconomySummary(soulsPerMin, benchSoulsPerMin),
    },
    score,
  }
}

function parsePlayerAbilityOrder(
  player: MatchPlayer,
  catalog: DeadlockCatalog,
): {
  unlockOrder: AbilitiesCoachingSection['unlockOrder']
  maxedFirstAbilityId: number | null
  maxedFirstTimeS: number | null
} {
  const seenUnlock = new Set<number>()
  const unlockOrder: AbilitiesCoachingSection['unlockOrder'] = []
  let maxedFirstAbilityId: number | null = null
  let maxedFirstTimeS: number | null = null

  for (const step of player.abilityOrder ?? []) {
    const ab = catalog.abilities?.[step.abilityId]
    if (step.level === 1 && !seenUnlock.has(step.abilityId)) {
      seenUnlock.add(step.abilityId)
      unlockOrder.push({
        abilityId: step.abilityId,
        name: ab?.name ?? `Способность #${step.abilityId}`,
        image: ab?.image ?? '',
        gameTimeS: step.gameTimeS,
      })
    }
    if (step.level === 4 && maxedFirstAbilityId === null) {
      maxedFirstAbilityId = step.abilityId
      maxedFirstTimeS = step.gameTimeS
    }
  }

  return { unlockOrder, maxedFirstAbilityId, maxedFirstTimeS }
}

function resolveRecommendedUnlockOrder(
  tree: AbilityOrderTreeEntry[],
  catalog: DeadlockCatalog,
): Array<{ abilityId: number, name: string, image: string }> {
  // Most meta builds take a T1 upgrade (1 AP) before unlocking their 4th ability (Ult at 3k),
  // so inspect prefixes of length 4..6 that contain all 4 distinct abilities and extract first-appearance order.
  const unlockCandidates = tree
    .filter(node => node.abilities.length >= 4 && node.matches >= MIN_ABILITY_TREE_MATCHES)
    .map((node) => {
      const seen = new Set<number>()
      const firstSeenOrder: number[] = []
      for (const id of node.abilities) {
        if (!seen.has(id)) {
          seen.add(id)
          firstSeenOrder.push(id)
          if (firstSeenOrder.length === 4)
            break
        }
      }
      return { node, firstSeenOrder }
    })
    .filter(entry => entry.firstSeenOrder.length === 4)

  if (unlockCandidates.length === 0)
    return []

  const best = [...unlockCandidates].sort(
    (a, b) => wilsonLowerBound(b.node.wins, b.node.matches) - wilsonLowerBound(a.node.wins, a.node.matches),
  )[0]!

  return best.firstSeenOrder.map((id) => {
    const ab = catalog.abilities?.[id]
    return {
      abilityId: id,
      name: ab?.name ?? `Способность #${id}`,
      image: ab?.image ?? '',
    }
  })
}

function evaluateSingleItemImbue(
  item: CatalogItem,
  playerAbilityId: number,
  candidates: ImbuedAbilityStatEntry[],
  catalog: DeadlockCatalog,
): ImbueAuditItem | null {
  if (candidates.length < 2)
    return null

  const totalMatches = candidates.reduce((sum, r) => sum + r.matches, 0)
  const ranked = candidates
    .map(r => ({
      ...r,
      winRatePct: Number(((r.wins / r.matches) * 100).toFixed(1)),
      pickPct: Number(((r.matches / Math.max(1, totalMatches)) * 100).toFixed(1)),
      wilson: wilsonLowerBound(r.wins, r.matches),
    }))
    .filter(r => r.pickPct >= 10)
    .sort((a, b) => b.wilson - a.wilson)

  const best = ranked[0]
  if (!best || best.abilityId === playerAbilityId)
    return null

  const playerRow = candidates.find(r => r.abilityId === playerAbilityId)
  if (!playerRow || playerRow.matches < MIN_IMBUE_MATCHES)
    return null

  const pBest = best.wins / best.matches
  const pPlayer = playerRow.wins / playerRow.matches
  const playerWr = Number((pPlayer * 100).toFixed(1))
  const wrGapPct = Number((best.winRatePct - playerWr).toFixed(1))
  const seDiff = Math.sqrt(
    (pBest * (1 - pBest)) / best.matches
    + (pPlayer * (1 - pPlayer)) / playerRow.matches,
  )
  const zDiff = seDiff > 1e-6
    ? (pBest - pPlayer) / seDiff
    : 0

  if (wrGapPct < 2.5 || zDiff < 1.645)
    return null

  return {
    itemId: item.id,
    itemName: item.name,
    playerAbilityId,
    playerAbilityName: catalog.abilities?.[playerAbilityId]?.name ?? `Способность #${playerAbilityId}`,
    playerWinRatePct: playerWr,
    bestAbilityId: best.abilityId,
    bestAbilityName: catalog.abilities?.[best.abilityId]?.name ?? `Способность #${best.abilityId}`,
    bestWinRatePct: best.winRatePct,
    bestPickPct: best.pickPct,
    wrGapPct,
  }
}

function buildImbueAudits(
  player: MatchPlayer,
  catalog: DeadlockCatalog,
  imbuedStats: ImbuedAbilityStatEntry[],
): ImbueAuditItem[] {
  if (imbuedStats.length === 0)
    return []

  const byItem = new Map<number, ImbuedAbilityStatEntry[]>()
  for (const row of imbuedStats) {
    if (row.matches < MIN_IMBUE_MATCHES)
      continue
    const list = byItem.get(row.itemId) ?? []
    list.push(row)
    byItem.set(row.itemId, list)
  }

  const audits: ImbueAuditItem[] = []
  const seenItems = new Set<number>()
  for (const entry of player.items) {
    if (entry.soldTimeS !== 0 || !entry.imbuedAbilityId || seenItems.has(entry.itemId))
      continue
    const item = catalog.items[entry.itemId]
    const candidates = byItem.get(entry.itemId)
    if (!item || !candidates)
      continue
    seenItems.add(entry.itemId)
    const audit = evaluateSingleItemImbue(item, entry.imbuedAbilityId, candidates, catalog)
    if (audit)
      audits.push(audit)
  }

  return audits.sort((a, b) => b.wrGapPct - a.wrGapPct).slice(0, 3)
}

function formatAbilitiesSummary(params: {
  maxedFirstName: string | null
  maxedFirstAbilityId: number | null
  unlockCount: number
  metaBestMaxFirst: AbilityMaxFirstRanking | null
  playerChoiceRow: AbilityMaxFirstRanking | null
  isBrawlMode: boolean
}): string {
  const {
    maxedFirstName,
    maxedFirstAbilityId,
    unlockCount,
    metaBestMaxFirst,
    playerChoiceRow,
    isBrawlMode,
  } = params

  if (isBrawlMode)
    return 'В режиме Street Brawl очки способностей выдаются блоками - оцениваем только Imbue и трату AP.'
  if (!maxedFirstName) {
    return unlockCount > 0
      ? 'Ни одна способность не доведена до T3 за матч; порядок открытия зафиксирован.'
      : 'Нет данных о порядке прокачки способностей в этом матче.'
  }
  if (!metaBestMaxFirst)
    return `Первой до T3 прокачана "${maxedFirstName}".`
  if (maxedFirstAbilityId === metaBestMaxFirst.abilityId)
    return `Оптимальный первый макс: ${maxedFirstName} (${metaBestMaxFirst.winRatePct}% WR на ранге).`
  if (playerChoiceRow && playerChoiceRow.winRatePct >= metaBestMaxFirst.winRatePct - 0.5)
    return `Рабочий первый макс: "${maxedFirstName}" (${playerChoiceRow.winRatePct}% WR на уровне меты).`
  const choiceWr = playerChoiceRow
    ? ` (${playerChoiceRow.winRatePct}% WR)`
    : ''
  return `Первой замакшена "${maxedFirstName}"${choiceWr}, тогда как "${metaBestMaxFirst.name}" показывает ${metaBestMaxFirst.winRatePct}% WR.`
}

function computeAbilitiesScore(params: {
  playerChoiceRow: AbilityMaxFirstRanking | null
  metaBestMaxFirst: AbilityMaxFirstRanking | null
  maxedFirstAbilityId: number | null
  durationS: number
  imbueAuditsCount: number
  avgUnspentAp: number | null
  lobbyAvgUnspentAp: number | null
  isBrawlMode: boolean
}): number {
  const {
    playerChoiceRow,
    metaBestMaxFirst,
    maxedFirstAbilityId,
    durationS,
    imbueAuditsCount,
    avgUnspentAp,
    lobbyAvgUnspentAp,
    isBrawlMode,
  } = params

  let score = 74
  if (!isBrawlMode && playerChoiceRow && metaBestMaxFirst) {
    const wrGap = Math.max(0, metaBestMaxFirst.winRatePct - playerChoiceRow.winRatePct)
    score += playerChoiceRow.abilityId === metaBestMaxFirst.abilityId
      ? 14
      : clamp(14 - wrGap * 6.5, -20, 14)
  }
  else if (!isBrawlMode && maxedFirstAbilityId === null && durationS >= 1320) {
    score -= 8
  }
  if (imbueAuditsCount > 0)
    score -= Math.min(8, imbueAuditsCount * 4)
  if (avgUnspentAp !== null && avgUnspentAp >= UNSPENT_AP_WARN) {
    const apBaseline = Math.max(1.8, lobbyAvgUnspentAp ?? 1.8)
    if (avgUnspentAp > apBaseline + 0.6)
      score -= clamp((avgUnspentAp - apBaseline - 0.6) * 6, 0, 12)
  }
  return Math.round(clamp(score, 20, 100))
}

function buildAbilitiesSection(params: {
  match: NormalizedMatch
  player: MatchPlayer
  catalog: DeadlockCatalog
  maxFirstStats: AbilityMaxFirstEntry[]
  abilityOrderTree: AbilityOrderTreeEntry[]
  imbuedAbilityStats: ImbuedAbilityStatEntry[]
  lobbyAvgUnspentAp: number | null
  isBrawlMode: boolean
}): { section: AbilitiesCoachingSection, score: number } {
  const {
    match,
    player,
    catalog,
    maxFirstStats,
    abilityOrderTree,
    imbuedAbilityStats,
    lobbyAvgUnspentAp,
    isBrawlMode,
  } = params
  const durationMin = Math.max(1, match.durationS / 60)
  const { unlockOrder, maxedFirstAbilityId, maxedFirstTimeS } = parsePlayerAbilityOrder(player, catalog)

  // Exclude null rows ("maxed none") from the pickPct denominator so percentages reflect real first-max choices
  const validMaxRows = maxFirstStats.filter(
    (entry): entry is AbilityMaxFirstEntry & { abilityId: number } =>
      entry.abilityId !== null && entry.matches >= 35,
  )
  const totalMaxedMatches = validMaxRows.reduce((sum, s) => sum + s.matches, 0)

  const rankedWithWilson = validMaxRows
    .map((entry) => {
      const ab = catalog.abilities?.[entry.abilityId]
      return {
        abilityId: entry.abilityId,
        name: ab?.name ?? `Способность #${entry.abilityId}`,
        image: ab?.image ?? '',
        winRatePct: Number(((entry.wins / Math.max(1, entry.matches)) * 100).toFixed(1)),
        pickPct: totalMaxedMatches > 0
          ? Number(((entry.matches / totalMaxedMatches) * 100).toFixed(1))
          : 0,
        matches: entry.matches,
        isPlayerChoice: entry.abilityId === maxedFirstAbilityId,
        wilson: wilsonLowerBound(entry.wins, entry.matches),
      }
    })
    .sort((a, b) => b.wilson - a.wilson)

  const maxFirstRankings: AbilityMaxFirstRanking[] = rankedWithWilson.map(({ wilson: _, ...rest }) => rest)
  const viableMeta = rankedWithWilson.filter(r => r.pickPct >= 10)
  const metaBestId = (viableMeta[0] ?? rankedWithWilson[0])?.abilityId ?? null
  const metaBestMaxFirst = metaBestId !== null
    ? maxFirstRankings.find(r => r.abilityId === metaBestId) ?? null
    : null
  const playerChoiceRow = maxFirstRankings.find(r => r.isPlayerChoice) ?? null
  const maxedFirstName = maxedFirstAbilityId !== null
    ? (catalog.abilities?.[maxedFirstAbilityId]?.name ?? `Способность #${maxedFirstAbilityId}`)
    : null

  const recommendedUnlockOrder = !isBrawlMode
    ? resolveRecommendedUnlockOrder(abilityOrderTree, catalog)
    : []
  const unlockOrderMatchesMeta = recommendedUnlockOrder.length === 4 && unlockOrder.length >= 4
    ? recommendedUnlockOrder.every((ab, idx) => unlockOrder[idx]?.abilityId === ab.abilityId)
    : null
  const imbueAudits = buildImbueAudits(player, catalog, imbuedAbilityStats)

  const rawUnspentApMin = player.customStats?.unspentApMinutes ?? 0
  const avgUnspentAp = rawUnspentApMin > 0
    ? Number((rawUnspentApMin / durationMin).toFixed(1))
    : null

  const score = computeAbilitiesScore({
    playerChoiceRow,
    metaBestMaxFirst,
    maxedFirstAbilityId,
    durationS: match.durationS,
    imbueAuditsCount: imbueAudits.length,
    avgUnspentAp,
    lobbyAvgUnspentAp,
    isBrawlMode,
  })

  return {
    section: {
      maxedFirstAbilityId,
      maxedFirstName,
      maxedFirstTimeS,
      unlockOrder: unlockOrder.slice(0, 4),
      recommendedUnlockOrder: recommendedUnlockOrder.length > 0
        ? recommendedUnlockOrder
        : undefined,
      unlockOrderMatchesMeta,
      metaBestMaxFirst,
      maxFirstRankings: maxFirstRankings.slice(0, 4),
      imbueAudits: imbueAudits.length > 0
        ? imbueAudits
        : undefined,
      avgUnspentAp,
      lobbyAvgUnspentAp,
      summary: formatAbilitiesSummary({
        maxedFirstName,
        maxedFirstAbilityId,
        unlockCount: unlockOrder.length,
        metaBestMaxFirst,
        playerChoiceRow,
        isBrawlMode,
      }),
    },
    score,
  }
}

function classifyDeathPhase(gameTimeS: number): 'lane' | 'mid' | 'late' {
  if (gameTimeS <= LANE_PHASE_CUTOFF_S)
    return 'lane'
  if (gameTimeS <= MID_PHASE_CUTOFF_S)
    return 'mid'
  return 'late'
}

export function classifyDeathZone(
  yNorm: number,
  playerTeam: 0 | 1,
  teamCoreYNorm: [number, number] | undefined,
): DeathZoneKind {
  // Default Deadlock layout: Team 0 (Amber) at bottom (yNorm > 0.5), Team 1 (Sapphire) at top (yNorm < 0.5)
  const allyCoreY = teamCoreYNorm?.[playerTeam] ?? (playerTeam === 0
    ? 0.9
    : 0.1)
  const enemyCoreY = teamCoreYNorm?.[playerTeam === 0
    ? 1
    : 0] ?? (playerTeam === 0
    ? 0.1
    : 0.9)
  const distToAlly = Math.abs(yNorm - allyCoreY)
  const distToEnemy = Math.abs(yNorm - enemyCoreY)
  const span = Math.max(0.2, Math.abs(allyCoreY - enemyCoreY))

  if (distToEnemy / span <= 0.38)
    return 'enemy_side'
  if (distToAlly / span <= 0.38)
    return 'ally_side'
  return 'mid_zone'
}

export function overlapsEnemyMidBossKill(
  deathTimeS: number,
  deathDurationS: number,
  match: NormalizedMatch,
  playerTeam: 0 | 1,
  deathPosNorm?: { xNorm: number, yNorm: number } | null,
): boolean {
  const respawnTimeS = deathTimeS + Math.max(20, deathDurationS)
  const isNearMidBossPit = deathPosNorm
    ? Math.hypot(deathPosNorm.xNorm - 0.5, deathPosNorm.yNorm - 0.5) <= 0.14
    : false
  return (match.midBoss ?? []).some((mb) => {
    const enemyBenefited = mb.teamClaimed !== null
      ? mb.teamClaimed !== playerTeam
      : mb.teamKilled !== playerTeam
    if (!enemyBenefited || mb.teamKilled === playerTeam)
      return false
    const delta = mb.destroyedTimeS - deathTimeS
    if (isNearMidBossPit && delta >= 0 && delta <= 15)
      return false
    return deathTimeS <= mb.destroyedTimeS
      && respawnTimeS >= mb.destroyedTimeS
      && delta <= MID_BOSS_DEATH_WINDOW_S
  })
}

function computePositioningScore(params: {
  totalDeaths: number
  benchDeaths: number | null
  deathsStd: number | undefined
  durationS: number
  burstDeaths: number
  burstWarnThreshold: number
  deathsBeforeEnemyMidBoss: number
}): number {
  const { totalDeaths, benchDeaths, deathsStd, durationS, burstDeaths, burstWarnThreshold, deathsBeforeEnemyMidBoss } = params
  let score = 74
  if (benchDeaths !== null) {
    const std = Math.max(1.5, deathsStd ?? 2.2)
    score += clamp(((benchDeaths - totalDeaths) / std) * 14, -26, 20)
  }
  else {
    const durationMin = Math.max(10, durationS / 60)
    const expectedDeaths = clamp(durationMin * 0.22, 3, 9)
    score += clamp((expectedDeaths - totalDeaths) * 5.5, -24, 18)
  }
  if (burstDeaths >= burstWarnThreshold)
    score -= Math.min(16, (burstDeaths - burstWarnThreshold + 1) * 4)
  if (deathsBeforeEnemyMidBoss > 0)
    score -= Math.min(10, deathsBeforeEnemyMidBoss * 6)
  return Math.round(clamp(score, 15, 100))
}

function formatPositioningSummary(params: {
  totalDeaths: number
  benchDeaths: number | null
  avgTimeToKillS: number | null
  burstDeaths: number
  burstWarnThreshold: number
  deadTimeSharePct: number
  deathsOnEnemyHalf: number
  deathsBeforeEnemyMidBoss: number
}): string {
  const {
    totalDeaths,
    benchDeaths,
    avgTimeToKillS,
    burstDeaths,
    burstWarnThreshold,
    deadTimeSharePct,
    deathsOnEnemyHalf,
    deathsBeforeEnemyMidBoss,
  } = params

  if (deathsBeforeEnemyMidBoss > 0)
    return `${formatCountRu(deathsBeforeEnemyMidBoss, 'смерть', 'смерти', 'смертей')} пришлась на окно вражеского Mid Boss (${totalDeaths} всего, ${deadTimeSharePct}% матча в таверне).`

  if (burstDeaths >= burstWarnThreshold)
    return `${burstDeaths} из ${totalDeaths} ${pluralizeRu(totalDeaths, 'смерти', 'смертей', 'смертей')} быстрее ${BURST_DEATH_TTK_S} с (мгновенный фокус). Позиционирование и защитный слот критически повысят выживаемость.`

  if (totalDeaths <= (benchDeaths ?? 5)) {
    const ttkPart = avgTimeToKillS !== null
      ? `, средний TTK ${avgTimeToKillS} с`
      : ''
    return `Хорошая выживаемость: ${formatCountRu(totalDeaths, 'смерть', 'смерти', 'смертей')}${ttkPart}.`
  }

  const enemyHalfPart = deathsOnEnemyHalf >= 3
    ? `, из них ${deathsOnEnemyHalf} на вражеской половине`
    : ''
  return `${formatCountRu(totalDeaths, 'смерть', 'смерти', 'смертей')} (${deadTimeSharePct}% матча в таверне${enemyHalfPart}).`
}

function buildDeathMapPoint(params: {
  death: NonNullable<MatchPlayer['deathDetails']>[number]
  index: number
  phase: 'lane' | 'mid' | 'late'
  isBurst: boolean
  beforeEnemyMidBoss: boolean
  playerTeam: 0 | 1
  playerBySlot: Map<number, MatchPlayer>
  catalog: DeadlockCatalog
  mapRadius: number
}): DeathMapPoint | null {
  const { death, index, phase, isBurst, beforeEnemyMidBoss, playerTeam, playerBySlot, catalog, mapRadius } = params
  if (!death.deathPos)
    return null

  const killer = playerBySlot.get(death.killerSlot)
  const killerName = killer
    ? (catalog.heroes[killer.heroId]?.name ?? killer.personaName)
    : 'Противник'
  // Match replay minimap radial projection (0.455) so death coordinates align across both minimaps
  const rawX = (death.deathPos.x + mapRadius) / (2 * mapRadius)
  const rawY = 1 - (death.deathPos.y + mapRadius) / (2 * mapRadius)
  const dx = rawX - 0.5
  const dy = rawY - 0.5
  const dist = Math.hypot(dx, dy)
  const scale = dist > 0.455 && dist > 0
    ? 0.455 / dist
    : 1
  const xNorm = 0.5 + dx * scale
  const yNorm = 0.5 + dy * scale
  const zone = classifyDeathZone(yNorm, playerTeam, catalog.map?.teamCoreYNorm)

  return {
    index,
    gameTimeS: death.gameTimeS,
    timeToKillS: death.timeToKillS,
    phase,
    killerName,
    xNorm: Number(xNorm.toFixed(4)),
    yNorm: Number(yNorm.toFixed(4)),
    isBurst,
    zone,
    beforeEnemyMidBoss: beforeEnemyMidBoss || undefined,
  }
}

function buildPositioningSection(params: {
  match: NormalizedMatch
  player: MatchPlayer
  catalog: DeadlockCatalog
  endBench: PerformanceCurvePoint | null
  isBrawlMode: boolean
}): { section: PositioningCoachingSection, score: number } {
  const { match, player, catalog, endBench, isBrawlMode } = params
  const deaths = player.deathDetails ?? []
  const totalDeaths = Math.max(player.deaths, deaths.length)
  const benchDeaths = endBench
    ? Number(endBench.deathsAvg.toFixed(1))
    : null

  const playerBySlot = new Map(match.players.map(p => [p.playerSlot, p]))
  const rawRadius = catalog.map?.radius
  const mapRadius = typeof rawRadius === 'number' && rawRadius > 0
    ? rawRadius
    : DEFAULT_MAP_RADIUS
  const mapImage = catalog.map?.midImage || null
  const mapObjectives: CatalogMapObjectiveMarker[] | undefined = catalog.map?.objectiveMarkers

  let ttkSum = 0
  let ttkCount = 0
  let burstDeaths = 0
  let totalDeadTimeS = 0
  let deathsOnEnemyHalf = 0
  let deathsBeforeEnemyMidBoss = 0
  const deathsByPhase = { lane: 0, mid: 0, late: 0 }
  const deathPoints: DeathMapPoint[] = []

  deaths.forEach((d, idx) => {
    const phase = classifyDeathPhase(d.gameTimeS)
    deathsByPhase[phase] += 1
    totalDeadTimeS += Math.min(
      Math.max(0, d.deathDurationS),
      Math.max(0, match.durationS - d.gameTimeS),
    )
    if (d.timeToKillS > 0) {
      ttkSum += d.timeToKillS
      ttkCount += 1
    }
    const isBurst = d.timeToKillS > 0 && d.timeToKillS <= BURST_DEATH_TTK_S
    if (isBurst)
      burstDeaths += 1

    const pt = buildDeathMapPoint({
      death: d,
      index: idx + 1,
      phase,
      isBurst,
      beforeEnemyMidBoss: false,
      playerTeam: player.team,
      playerBySlot,
      catalog,
      mapRadius,
    })
    const beforeEnemyMidBoss = !isBrawlMode && overlapsEnemyMidBossKill(
      d.gameTimeS,
      d.deathDurationS,
      match,
      player.team,
      pt
        ? { xNorm: pt.xNorm, yNorm: pt.yNorm }
        : null,
    )
    if (beforeEnemyMidBoss) {
      deathsBeforeEnemyMidBoss += 1
      if (pt)
        pt.beforeEnemyMidBoss = true
    }
    if (pt) {
      if (pt.zone === 'enemy_side')
        deathsOnEnemyHalf += 1
      deathPoints.push(pt)
    }
  })

  const avgTimeToKillS = ttkCount > 0
    ? Number((ttkSum / ttkCount).toFixed(1))
    : null
  const deadTimeSharePct = match.durationS > 0
    ? Number(((totalDeadTimeS / match.durationS) * 100).toFixed(1))
    : 0
  const burstWarnThreshold = match.durationS >= 2100
    ? BURST_DEATH_WARN_COUNT + 1
    : BURST_DEATH_WARN_COUNT

  const score = computePositioningScore({
    totalDeaths,
    benchDeaths,
    deathsStd: endBench?.deathsStd,
    durationS: match.durationS,
    burstDeaths,
    burstWarnThreshold,
    deathsBeforeEnemyMidBoss,
  })
  const summary = formatPositioningSummary({
    totalDeaths,
    benchDeaths,
    avgTimeToKillS,
    burstDeaths,
    burstWarnThreshold,
    deadTimeSharePct,
    deathsOnEnemyHalf,
    deathsBeforeEnemyMidBoss,
  })

  return {
    section: {
      totalDeaths,
      benchDeaths,
      avgTimeToKillS,
      burstDeaths,
      totalDeadTimeS: Math.round(totalDeadTimeS),
      deadTimeSharePct,
      deathsByPhase,
      deathsOnEnemyHalf,
      deathsBeforeEnemyMidBoss,
      parrySuccess: player.customStats?.parrySuccess ?? 0,
      parryMiss: player.customStats?.parryMiss ?? 0,
      heroHitRatePct: player.customStats?.heroHitRatePct ?? null,
      headshotRatePct: player.customStats?.headshotRatePct ?? null,
      mapRadius: deathPoints.length > 0
        ? mapRadius
        : null,
      mapImage,
      mapObjectives,
      deathPoints,
      summary,
    },
    score,
  }
}

function hasEarlyDefensiveOrSustainT1(player: MatchPlayer, catalog: DeadlockCatalog): boolean {
  for (const entry of player.items) {
    if (entry.gameTimeS > LANE_PHASE_CUTOFF_S)
      continue
    const item: CatalogItem | undefined = catalog.items[entry.itemId]
    if (!item || item.tier > 2)
      continue
    const tags = getItemTags(item)
    if (
      item.slotType === 'vitality'
      || tags.includes('sustain_source')
      || tags.includes('bullet_defense')
      || tags.includes('spirit_defense')
    ) {
      return true
    }
  }
  return false
}

/**
 * Synthesizes a 6-dimensional coaching report (Laning, Economy, Combat & Objectives,
 * Abilities & Imbue, Positioning, Build) with personal baseline habit context and Top-3 action plan.
 */
export function buildMatchCoachingReport(params: {
  match: NormalizedMatch
  targetPlayer: MatchPlayer
  catalog: DeadlockCatalog
  threatProfile: ThreatProfile
  insights: BuildInsight[]
  buildAlignmentScore: number
  efficiencyBreakdown?: BuildEfficiencyBreakdown
  recommendedBuild?: RecommendedItem<CatalogItem>[]
  performanceCurve?: PerformanceCurvePoint[]
  abilityMaxFirstStats?: AbilityMaxFirstEntry[]
  abilityOrderTree?: AbilityOrderTreeEntry[]
  imbuedAbilityStats?: ImbuedAbilityStatEntry[]
  buffAnalytics?: BuffAnalyticsSummary | null
  metricsBenchmarks?: PlayerHeroMetricsBenchmarks | null
  laneMatchupBenchmark?: LaneMatchupBenchmark | null
  playerBaseline?: PlayerHeroBaseline | null
}): MatchCoachingReport {
  const {
    match,
    targetPlayer,
    catalog,
    threatProfile,
    insights,
    buildAlignmentScore,
    efficiencyBreakdown,
    recommendedBuild,
    performanceCurve = [],
    abilityMaxFirstStats = [],
    abilityOrderTree = [],
    imbuedAbilityStats = [],
    buffAnalytics = null,
    metricsBenchmarks = null,
    laneMatchupBenchmark = null,
    playerBaseline = null,
  } = params

  const isBrawlMode = match.gameMode === 4
  const durationMin = Math.max(1, match.durationS / 60)
  const { lobbyAvgUnspentSouls, lobbyAvgUnspentAp } = computeLobbyUnspentMedians(
    match,
    targetPlayer.accountId,
    durationMin,
  )
  const preparedCurve = preparePerformanceCurve(performanceCurve)
  const bench9m = interpolateCurvePoint(preparedCurve, LANE_PHASE_CUTOFF_S)
  const endBench = scaleEndBenchToDuration(
    interpolateCurvePoint(preparedCurve, match.durationS),
    match.durationS,
  )

  const laningRes = buildLaningSection({
    match,
    player: targetPlayer,
    catalog,
    bench9m,
    laneMatchupBenchmark,
  })
  const economyRes = buildEconomySection({
    match,
    player: targetPlayer,
    catalog,
    curve: preparedCurve,
    endBench,
    buffAnalytics,
    lobbyAvgUnspentSouls,
    isBrawlMode,
  })
  const combatRes = buildCombatSection({
    match,
    player: targetPlayer,
    threatProfile,
    endBench,
    metricsBenchmarks,
    isBrawlMode,
  })
  const abilitiesRes = buildAbilitiesSection({
    match,
    player: targetPlayer,
    catalog,
    maxFirstStats: abilityMaxFirstStats,
    abilityOrderTree,
    imbuedAbilityStats,
    lobbyAvgUnspentAp,
    isBrawlMode,
  })
  const positioningRes = buildPositioningSection({
    match,
    player: targetPlayer,
    catalog,
    endBench,
    isBrawlMode,
  })

  const topActions = buildCoachingActionPlan({
    laning: laningRes.section,
    economy: economyRes.section,
    combat: combatRes.section,
    abilities: abilitiesRes.section,
    positioning: positioningRes.section,
    threatProfile,
    insights,
    buildAlignmentScore,
    efficiencyBreakdown,
    recommendedBuild,
    durationS: match.durationS,
    boughtEarlyDefensiveT1: hasEarlyDefensiveOrSustainT1(targetPlayer, catalog),
    isBrawlMode,
    playerBaseline,
  })

  const overall = isBrawlMode
    ? Math.round(
        economyRes.score * 0.2
        + combatRes.score * 0.3
        + positioningRes.score * 0.22
        + buildAlignmentScore * 0.28,
      )
    : Math.round(
        laningRes.score * 0.16
        + economyRes.score * 0.18
        + combatRes.score * 0.18
        + abilitiesRes.score * 0.12
        + positioningRes.score * 0.16
        + buildAlignmentScore * 0.2,
      )

  return {
    isBrawlMode: isBrawlMode || undefined,
    topActions,
    scores: {
      laning: laningRes.score,
      economy: economyRes.score,
      combat: combatRes.score,
      abilities: abilitiesRes.score,
      positioning: positioningRes.score,
      build: buildAlignmentScore,
      overall,
    },
    laning: laningRes.section,
    economy: economyRes.section,
    combat: combatRes.section,
    abilities: abilitiesRes.section,
    positioning: positioningRes.section,
    playerBaseline: playerBaseline ?? undefined,
    usedPerformanceCurve: performanceCurve.length > 0,
    usedAbilityStats: abilityMaxFirstStats.length > 0 || abilityOrderTree.length > 0,
    usedPlayerBaseline: Boolean(playerBaseline),
    usedBuffStats: Boolean(buffAnalytics),
    usedMetricsBenchmarks: Boolean(metricsBenchmarks),
    usedLaneMatchup: Boolean(laneMatchupBenchmark),
  }
}
