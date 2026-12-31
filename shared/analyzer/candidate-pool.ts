import type {
  CatalogHero,
  CatalogItem,
  DeadlockCatalog,
  HeroCounterStatEntry,
  ItemFlowData,
  ItemSlotType,
  ItemStatEntry,
  OffMetaArchetype,
  ThreatProfile,
} from '../types/deadlock'
import type { EffectiveWpaResult } from './matchup-bayes'
import type { CandidateItem } from './optimizer'
import { clamp } from '../utils/math'
import { isStandardShopItem } from './item-eligibility'
import { getItemTags, getWeightedCounterTags } from './item-tags'
import { computeEmpiricalBayesMatchupLift } from './matchup-bayes'
import { COUNTER_INDEX, COUNTER_KEYS, SLOT_INDEX } from './optimizer'

const MAX_CANDIDATE_POOL = 44
export const MIN_MATCHES_FOR_TRUST = 35
export const MIN_LANE_MATCHES_FOR_TRUST = 15

interface AggregatedFlowMetric {
  matches: number
  deltaSum: number
  avgNetWorthSum: number
  phasePick: number
}

/**
 * Lower bound of the Wilson score confidence interval for a binomial proportion.
 */
export function wilsonLowerBound(wins: number, total: number, z = 1.645): number {
  if (total <= 0)
    return 0.5
  const p = Math.min(1, Math.max(0, wins / total))
  const z2 = z * z
  const denom = 1 + z2 / total
  const center = p + z2 / (2 * total)
  const margin = z * Math.sqrt((p * (1 - p) + z2 / (4 * total)) / total)
  return Math.max(0, (center - margin) / denom)
}

function computeCcIntensity(
  threat: ThreatProfile,
  defenseBoost: number,
  offenseBoost: number,
): number {
  const hardCcPerMin = threat.enemyCcSeconds.hardCcPerMin
  const durationMin = Math.max(1, threat.enemyCcSeconds.hardCc / Math.max(0.01, hardCcPerMin ?? 1))
  const slowPerMin = hardCcPerMin !== undefined && threat.enemyCcSeconds.hardCc > 0
    ? threat.enemyCcSeconds.slow / durationMin
    : 0
  const weightedCcPerMin = hardCcPerMin !== undefined
    ? hardCcPerMin + slowPerMin * 0.25
    : undefined
  const ccRaw = weightedCcPerMin !== undefined
    ? (weightedCcPerMin - 0.33) / 0.72
    : (threat.enemyCcSeconds.hardCc + threat.enemyCcSeconds.slow * 0.25 - 10) / 22
  const needsCcBoost = weightedCcPerMin !== undefined
    ? weightedCcPerMin >= 0.45
    : threat.enemyCcSeconds.hardCc >= 12
  const boost = needsCcBoost
    ? Math.max(defenseBoost, offenseBoost)
    : 0
  return clamp(ccRaw + boost, 0, 1)
}

function computeArmorShredIntensity(
  resistItems: number,
  weightedResistPct: number,
  isDominantBlocked: boolean,
  allySkewed: boolean,
  offenseBoost: number,
): number {
  if (isDominantBlocked)
    return 0
  const skewBoost = allySkewed && (resistItems >= 2 || weightedResistPct >= 18)
    ? 0.15
    : 0
  const armorDrive = Math.max((resistItems - 1) / 4, (weightedResistPct - 10) / 28)
  return clamp(armorDrive + offenseBoost + skewBoost, 0, 1)
}

export function buildThreatIntensityVector(threat: ThreatProfile): Float64Array {
  const vec = new Float64Array(COUNTER_KEYS.length)
  const ctx = threat.context

  const defenseBoost
    = (ctx.economyState === 'behind'
      ? 0.12
      : 0)
    + (ctx.focusPressure >= 1.25
      ? 0.14
      : 0)
  const offenseBoost = ctx.economyState === 'ahead'
    ? 0.1
    : 0

  vec[COUNTER_INDEX.spirit_defense] = clamp(
    (threat.incomingDamage.spiritPct - 32) / 30
    + (threat.incomingDamage.spiritPct >= 40
      ? defenseBoost
      : 0),
    0,
    1,
  )
  vec[COUNTER_INDEX.bullet_defense] = clamp(
    (threat.incomingDamage.bulletPct - 32) / 30
    + (threat.incomingDamage.bulletPct >= 40
      ? defenseBoost
      : 0),
    0,
    1,
  )
  vec[COUNTER_INDEX.melee_defense] = clamp((threat.incomingDamage.meleePct - 10) / 16, 0, 1)

  const details = threat.enemyHealingDetails
  const sustainRatioBoost = details && details.sustainToDamageRatioPct >= 30 && threat.enemyHealingPerMin >= 900
    ? clamp((details.sustainToDamageRatioPct - 25) * 45, 0, 1800)
    : 0
  const healScore = threat.enemyHealingPerMin
    + threat.enemySustainItemCount * 350
    + (threat.severities.healThreat === 'high'
      ? 600
      : 0)
    + sustainRatioBoost
  const antiHealRaw = Math.max(
    clamp((threat.enemyHealingPerMin - 1600) / 2600, 0, 1),
    clamp((healScore - 2000) / 2600, 0, 1),
  )
  const allyCoverage = details?.allyAntiHealCoveragePct ?? 0
  const allyDampening = allyCoverage >= 55 && threat.severities.healThreat !== 'high'
    ? 0.82
    : 1
  vec[COUNTER_INDEX.anti_heal] = clamp(antiHealRaw * allyDampening, 0, 1)
  vec[COUNTER_INDEX.anti_cc] = computeCcIntensity(threat, defenseBoost, offenseBoost)

  vec[COUNTER_INDEX.bullet_shred] = computeArmorShredIntensity(
    threat.enemyDefenses.bulletResistItems,
    threat.enemyDefenses.weightedBulletResistPct ?? 0,
    threat.outgoingDamage.dominantType === 'spirit',
    ctx.allyDamageSplit.skewedType === 'bullet',
    offenseBoost,
  )
  vec[COUNTER_INDEX.spirit_shred] = computeArmorShredIntensity(
    threat.enemyDefenses.spiritResistItems,
    threat.enemyDefenses.weightedSpiritResistPct ?? 0,
    threat.outgoingDamage.dominantType === 'bullet',
    ctx.allyDamageSplit.skewedType === 'spirit',
    offenseBoost,
  )
  // Do not zero out anti-mobility when 1 fed hyper-mobile/channeling carry is present
  vec[COUNTER_INDEX.anti_mobility] = clamp(threat.enemyMobilityThreats / 3, 0, 1)

  return vec
}

export function aggregateFlowData(
  flowData: ItemFlowData | null | undefined,
  catalog: DeadlockCatalog,
  maxAllowedTier: number,
  maxColumn: number,
): Map<number, AggregatedFlowMetric> {
  const result = new Map<number, AggregatedFlowMetric>()
  if (!flowData || flowData.nodes.length === 0)
    return result

  for (const node of flowData.nodes) {
    if (node.column > maxColumn)
      continue
    const item = catalog.items[node.itemId]
    if (!isStandardShopItem(item, maxAllowedTier))
      continue

    const colReached = flowData.reachedPerColumn[node.column] || 1
    const rawColWins = flowData.reachedWinsPerColumn[node.column]
    const colBaseWr = typeof rawColWins === 'number' && colReached > 0
      ? rawColWins / colReached
      : 0.5
    const delta = node.adjustedWinRate - colBaseWr

    const cur = result.get(node.itemId) ?? {
      matches: 0,
      deltaSum: 0,
      avgNetWorthSum: 0,
      phasePick: 0,
    }
    cur.matches += node.matches
    cur.deltaSum += delta * node.matches
    cur.avgNetWorthSum += node.avgNetWorthAtBuy * node.matches
    cur.phasePick = Math.max(cur.phasePick, node.matches / colReached)
    result.set(node.itemId, cur)
  }

  return result
}

function accumulateGoldBySlotFromFlow(
  flowByItem: Map<number, AggregatedFlowMetric>,
  baseMap: Map<number, ItemStatEntry>,
  catalog: DeadlockCatalog,
  totalMatches: number,
): Record<ItemSlotType, number> {
  const gold: Record<ItemSlotType, number> = { weapon: 0, vitality: 0, spirit: 0 }
  for (const [itemId, metric] of flowByItem) {
    const item = catalog.items[itemId]
    if (!item)
      continue
    const bs = baseMap.get(itemId)
    const retention = bs && bs.matches > 0
      ? clamp(1 - bs.sold / bs.matches, 0.1, 1)
      : 0.55
    gold[item.slotType] += (metric.matches / totalMatches) * item.cost * retention
  }
  return gold
}

function accumulateGoldBySlotFromBase(
  baseMap: Map<number, ItemStatEntry>,
  catalog: DeadlockCatalog,
  totalMatches: number,
  maxAllowedTier = 4,
): Record<ItemSlotType, number> {
  const gold: Record<ItemSlotType, number> = { weapon: 0, vitality: 0, spirit: 0 }
  for (const [itemId, bs] of baseMap) {
    const item = catalog.items[itemId]
    if (!isStandardShopItem(item, maxAllowedTier))
      continue
    const retention = bs.matches > 0
      ? clamp(1 - bs.sold / bs.matches, 0.1, 1)
      : 0.55
    gold[item.slotType] += (bs.matches / totalMatches) * item.cost * retention
  }
  return gold
}

function fallbackCategoryShare(_hero: CatalogHero, threat: ThreatProfile): Record<ItemSlotType, number> {
  // Unit-safe baseline ratios (avoids adding % Weapon, flat/pct Vitality, and flat Spirit Power)
  let w = 0.35
  const v = 0.3
  let s = 0.35
  if (threat.outgoingDamage.dominantType === 'bullet') {
    w = 0.44
    s = 0.26
  }
  else if (threat.outgoingDamage.dominantType === 'spirit') {
    s = 0.44
    w = 0.26
  }
  const sum = w + v + s
  return { weapon: w / sum, vitality: v / sum, spirit: s / sum }
}

export function computeEmpiricalCategoryShare(
  flowByItem: Map<number, AggregatedFlowMetric>,
  baseMap: Map<number, ItemStatEntry>,
  catalog: DeadlockCatalog,
  totalMatches: number,
  hero: CatalogHero,
  threat: ThreatProfile,
): Record<ItemSlotType, number> {
  let gold: Record<ItemSlotType, number> = { weapon: 0, vitality: 0, spirit: 0 }
  if (flowByItem.size > 0 && totalMatches > 0)
    gold = accumulateGoldBySlotFromFlow(flowByItem, baseMap, catalog, totalMatches)
  else if (baseMap.size > 0 && totalMatches > 0)
    gold = accumulateGoldBySlotFromBase(baseMap, catalog, totalMatches)

  const total = gold.weapon + gold.vitality + gold.spirit
  if (total > 0) {
    return {
      weapon: gold.weapon / total,
      vitality: gold.vitality / total,
      spirit: gold.spirit / total,
    }
  }
  return fallbackCategoryShare(hero, threat)
}

/**
 * Prevents forcing an average-hero split onto a player playing a distinct viable archetype
 * (e.g. Spirit Kelvin vs Gun Kelvin) or a match requiring extra survivability.
 */
export function computeContextualTargetShare(
  empShare: Record<ItemSlotType, number>,
  threat: ThreatProfile,
  offMetaArchetype?: OffMetaArchetype | null,
): { targetShare: [number, number, number], shareDeviationWeight: number } {
  let w = empShare.weapon
  let v = empShare.vitality
  let s = empShare.spirit
  let devWeight = 1.45

  const { playerArchetype, economyState, focusPressure, allyDamageSplit } = threat.context

  if (offMetaArchetype === 'weapon') {
    w = Math.max(w, 0.48)
    v = clamp(v, 0.28, 0.36)
    s = Math.max(0.1, 1 - w - v)
    devWeight = 3.2
  }
  else if (offMetaArchetype === 'spirit') {
    s = Math.max(s, 0.48)
    v = clamp(v, 0.28, 0.36)
    w = Math.max(0.1, 1 - s - v)
    devWeight = 3.2
  }
  else if (offMetaArchetype === 'vitality') {
    v = Math.max(v, 0.48)
    const rem = Math.max(0.01, w + s)
    const targetRem = Math.max(0.1, 1 - v)
    w = (w / rem) * targetRem
    s = (s / rem) * targetRem
    devWeight = 2.6
  }
  else if (offMetaArchetype === 'melee') {
    w = Math.max(w, 0.38)
    v = Math.max(v, 0.38)
    s = Math.max(0.14, 1 - w - v)
    devWeight = 2.4
  }
  else if (playerArchetype === 'spirit' && empShare.spirit >= 0.18 && empShare.spirit < 0.45) {
    s += 0.16
    w = Math.max(0.15, w - 0.14)
    devWeight = 1.05
  }
  else if (playerArchetype === 'weapon' && empShare.weapon >= 0.18 && empShare.weapon < 0.45) {
    w += 0.16
    s = Math.max(0.15, s - 0.14)
    devWeight = 1.05
  }
  else if (playerArchetype === 'vitality' && empShare.vitality >= 0.2) {
    v += 0.1
    devWeight = 1.15
  }

  if (economyState === 'behind' || focusPressure >= 1.3)
    v += 0.06

  if (
    (allyDamageSplit.skewedType === 'bullet' && threat.enemyDefenses.bulletResistItems >= 3)
    || (allyDamageSplit.skewedType === 'spirit' && threat.enemyDefenses.spiritResistItems >= 3)
  ) {
    devWeight = Math.min(devWeight, 1.1)
  }

  const total = Math.max(0.01, w + v + s)
  return {
    targetShare: [w / total, v / total, s / total],
    shareDeviationWeight: devWeight,
  }
}

function resolveMatchupSignal(params: {
  itemId: number
  bs: ItemStatEntry | undefined
  vs: ItemStatEntry | undefined
  enemyBucketIndex: Map<number, Map<number, ItemStatEntry>>
  enemyWeights: Map<number, number>
  heroCounterByEnemy?: Map<number, HeroCounterStatEntry>
  enemyBucketBaselineWr?: Map<number, number>
  heroBaselineWr?: number
  catalog: DeadlockCatalog
}): {
  vsDelta: number
  matchupWinRate: number | null
  sampleMatches: number
  topCounteredEnemy: CandidateItem['topCounteredEnemy']
} {
  const {
    itemId,
    bs,
    vs,
    enemyBucketIndex,
    enemyWeights,
    heroCounterByEnemy,
    enemyBucketBaselineWr,
    heroBaselineWr,
    catalog,
  } = params

  if (enemyBucketIndex.size > 0 && enemyWeights.size > 0) {
    const eb = computeEmpiricalBayesMatchupLift({
      baseStat: bs,
      perEnemyStats: enemyBucketIndex.get(itemId),
      enemyWeights,
      heroCounterByEnemy,
      enemyBucketBaselineWr,
      heroBaselineWr,
    })
    return {
      vsDelta: eb.vsDelta,
      matchupWinRate: eb.weightedWinRatePct,
      sampleMatches: eb.totalMatches,
      topCounteredEnemy: eb.topCounteredEnemy
        ? {
            heroId: eb.topCounteredEnemy.enemyHeroId,
            heroName: catalog.heroes[eb.topCounteredEnemy.enemyHeroId]?.name
              ?? `Hero #${eb.topCounteredEnemy.enemyHeroId}`,
            liftPct: eb.topCounteredEnemy.liftPct,
          }
        : null,
    }
  }

  const pBase = bs && bs.matches > 0
    ? (bs.wins + 10) / (bs.matches + 20)
    : 0.5
  const vsDelta
    = vs && bs && vs.matches >= MIN_MATCHES_FOR_TRUST
      ? clamp((vs.wins + 300 * pBase) / (vs.matches + 300) - pBase, -0.04, 0.04)
      : 0
  const matchupWinRate
    = vs && vs.matches >= MIN_MATCHES_FOR_TRUST
      ? Number(((vs.wins / vs.matches) * 100).toFixed(1))
      : null

  return {
    vsDelta,
    matchupWinRate,
    sampleMatches: vs?.matches ?? 0,
    topCounteredEnemy: null,
  }
}

interface BuildCandidatePoolParams {
  catalog: DeadlockCatalog
  baseMap: Map<number, ItemStatEntry>
  matchupMap: Map<number, ItemStatEntry>
  enemyBucketIndex: Map<number, Map<number, ItemStatEntry>>
  enemyWeights: Map<number, number>
  heroCounterByEnemy?: Map<number, HeroCounterStatEntry>
  enemyBucketBaselineWr?: Map<number, number>
  heroBaselineWr?: number
  laneMap: Map<number, ItemStatEntry>
  flowByItem: Map<number, AggregatedFlowMetric>
  wpaMap: Map<number, EffectiveWpaResult>
  actualOwnedSet: Set<number>
  threatIntensity: Float64Array
  baselineSampleMatches: number
  hasStats: boolean
  maxAllowedTier: number
  maxT4Count: number
  budget: number
  avgBudgetPerSlot: number
  offMetaSlot?: ItemSlotType | null
  offMetaSlotEmpShare?: number
}

function computeItemFlowDelta(
  fm: AggregatedFlowMetric | undefined,
  bs: ItemStatEntry | undefined,
  heroBaselineWr = 0.5,
): number {
  if (fm && fm.matches > 0)
    return (fm.matches / (fm.matches + 300)) * clamp(fm.deltaSum / fm.matches, -0.05, 0.05)
  if (bs && bs.matches > 0) {
    // Empirical Bayes shrinkage toward hero baseline WR (avoids double-shrinkage Wilson inversion)
    const shrunkWr = (bs.wins + 160 * heroBaselineWr) / (bs.matches + 160)
    return clamp(shrunkWr - heroBaselineWr, -0.05, 0.05)
  }
  return 0
}

function computeLaneDelta(
  item: CatalogItem,
  ls: ItemStatEntry | undefined,
  bs: ItemStatEntry | undefined,
): number {
  if (!ls || !bs || item.tier > 2 || ls.matches < MIN_LANE_MATCHES_FOR_TRUST)
    return 0
  const pBase = (bs.wins + 10) / (bs.matches + 20)
  const shrunkLaneWr = (ls.wins + 120 * pBase) / (ls.matches + 120)
  return clamp(shrunkLaneWr - pBase, -0.035, 0.035)
}

function shouldIncludeInSearchPool(params: {
  item: CatalogItem
  hasStats: boolean
  pickRate: number
  retention: number
  isCriticalCounter: boolean
  hasCounterTags: boolean
  isOffMetaPrimarySlot: boolean
  budget: number
  maxT4Count: number
}): boolean {
  const {
    item,
    hasStats,
    pickRate,
    retention,
    isCriticalCounter,
    hasCounterTags,
    isOffMetaPrimarySlot,
    budget,
    maxT4Count,
  } = params
  if (item.tier >= 4 && maxT4Count === 0)
    return false
  if (!hasStats)
    return true

  const minPick = isOffMetaPrimarySlot
    ? 0.005
    : isCriticalCounter
      ? 0.008
      : item.tier === 1 || hasCounterTags
        ? 0.025
        : 0.035
  if (pickRate < minPick)
    return false
  if (budget >= 38000 && item.tier === 1 && retention < 0.3 && !isCriticalCounter)
    return false
  return true
}

function computePickAndRetention(
  bs: ItemStatEntry | undefined,
  fm: AggregatedFlowMetric | undefined,
  hasStats: boolean,
  baselineSampleMatches: number,
): { overallPick: number, pickRate: number, retention: number } {
  const itemMatches = bs?.matches ?? fm?.matches ?? 0
  const overallPick = hasStats
    ? clamp(itemMatches / Math.max(1, baselineSampleMatches), 0, 1)
    : 0.2
  const pickRate = hasStats
    ? Math.max(overallPick, fm?.phasePick ?? 0)
    : 0.2
  const retention = bs && bs.matches > 0
    ? clamp(1 - bs.sold / bs.matches, 0.08, 1)
    : 0.55
  return { overallPick, pickRate, retention }
}

function computeCandidateViability(hasStats: boolean, isCriticalCounter: boolean, pickRate: number): number {
  if (!hasStats)
    return 0.85
  if (isCriticalCounter)
    return clamp(Math.sqrt(Math.max(pickRate, 0.08) / 0.16), 0.72, 1.0)
  return clamp(Math.sqrt(pickRate / 0.16), 0.35, 1.0)
}

function extractCandidateDisplayMetrics(
  bs: ItemStatEntry | undefined,
  fm: AggregatedFlowMetric | undefined,
  validWpa: EffectiveWpaResult | null,
  matchupSampleMatches: number,
): Pick<
  CandidateItem,
  'flowDelta' | 'wpaLow' | 'wpaGrade' | 'stateWpaLow' | 'metaWinRate' | 'sampleSize' | 'avgBuyTimeS' | 'avgNetWorthAtBuy' | 'wr'
> {
  const hasBase = Boolean(bs && bs.matches > 0)
  const hasFlow = Boolean(fm && fm.matches > 0)
  return {
    flowDelta: hasFlow
      ? Number(((fm!.deltaSum / fm!.matches) * 100).toFixed(2))
      : null,
    wpaLow: validWpa?.effectiveWpaLow ?? null,
    wpaGrade: validWpa?.grade ?? null,
    stateWpaLow: validWpa?.usedStateConditioning
      ? validWpa.stateWpaLow
      : null,
    metaWinRate: hasBase
      ? Number(((bs!.wins / bs!.matches) * 100).toFixed(1))
      : null,
    sampleSize: matchupSampleMatches || bs?.matches || fm?.matches || 0,
    avgBuyTimeS: bs && bs.avgBuyTimeS > 0
      ? Math.round(bs.avgBuyTimeS)
      : null,
    avgNetWorthAtBuy: hasFlow && fm!.avgNetWorthSum > 0
      ? Math.round(fm!.avgNetWorthSum / fm!.matches)
      : null,
    wr: hasBase
      ? bs!.wins / bs!.matches
      : 0.5,
  }
}

function buildSingleCandidate(
  item: CatalogItem,
  params: BuildCandidatePoolParams,
  hasWpa: boolean,
): { candidate: CandidateItem, eligibleForSearch: boolean } {
  const bs = params.baseMap.get(item.id)
  const vs = params.matchupMap.get(item.id)
  const ls = params.laneMap.get(item.id)
  const fm = params.flowByItem.get(item.id)
  const wpa = params.wpaMap.get(item.id)
  const weightedTags = getWeightedCounterTags(item)
  const rawTags = getItemTags(item, undefined, weightedTags)

  const { overallPick, pickRate, retention } = computePickAndRetention(
    bs,
    fm,
    params.hasStats,
    params.baselineSampleMatches,
  )
  const rawCounterDrive = weightedTags.reduce(
    (max, entry) => Math.max(max, entry.weight * params.threatIntensity[COUNTER_INDEX[entry.tag]]!),
    0,
  )
  const isCriticalCounter = rawCounterDrive >= 0.45

  const isOffMetaPrimarySlot = Boolean(params.offMetaSlot && item.slotType === params.offMetaSlot)
  const isOppositeOffMetaSlot = Boolean(
    (params.offMetaSlot === 'weapon' && item.slotType === 'spirit')
    || (params.offMetaSlot === 'spirit' && item.slotType === 'weapon'),
  )
  const isOffMetaDampened = isOppositeOffMetaSlot && !isCriticalCounter

  const eligibleForSearch = shouldIncludeInSearchPool({
    item,
    hasStats: params.hasStats,
    pickRate,
    retention,
    isCriticalCounter,
    hasCounterTags: weightedTags.length > 0,
    isOffMetaPrimarySlot,
    budget: params.budget,
    maxT4Count: params.maxT4Count,
  })

  const viability = computeCandidateViability(params.hasStats, isCriticalCounter, pickRate)
  const tagVec = new Float64Array(COUNTER_KEYS.length)
  for (const entry of weightedTags)
    tagVec[COUNTER_INDEX[entry.tag]] = entry.weight * viability

  const flowDelta = computeItemFlowDelta(fm, bs, params.heroBaselineWr ?? 0.5)
  const validWpa = wpa && wpa.effectivePurchases >= 20
    ? wpa
    : null
  const wpaSignal = validWpa
    ? clamp(validWpa.effectiveWpaLow / 100, -0.04, 0.04)
    : 0

  const matchup = resolveMatchupSignal({
    itemId: item.id,
    bs,
    vs,
    enemyBucketIndex: params.enemyBucketIndex,
    enemyWeights: params.enemyWeights,
    heroCounterByEnemy: params.heroCounterByEnemy,
    enemyBucketBaselineWr: params.enemyBucketBaselineWr,
    heroBaselineWr: params.heroBaselineWr,
    catalog: params.catalog,
  })
  const laneDelta = computeLaneDelta(item, ls, bs)

  const rawEffectivePick = params.budget < 28000 && fm
    ? Math.max(fm.phasePick, overallPick * retention)
    : pickRate * retention
  const offMetaPriorDenom = Math.max(0.05, params.offMetaSlotEmpShare ?? 0.12)
  const effectivePick = isOffMetaPrimarySlot
    ? clamp(rawEffectivePick / (rawEffectivePick + offMetaPriorDenom * 0.5), 0, 0.85)
    : isOffMetaDampened
      ? rawEffectivePick * 0.25
      : rawEffectivePick
  const corePrior = Math.log(1 + 30 * effectivePick) / Math.log(31)
  const tierFit = -0.15 * Math.abs(Math.log2(item.cost / Math.max(800, params.avgBudgetPerSlot)))
  const qualityTerm = hasWpa && validWpa
    ? 5.0 * wpaSignal + 2.4 * flowDelta
    : 4.5 * flowDelta
  const intrinsicValue = qualityTerm + 3.8 * matchup.vsDelta + 2.5 * laneDelta + 0.36 * corePrior + tierFit

  const candidate: CandidateItem = {
    item,
    slotIdx: SLOT_INDEX[item.slotType],
    overallPick,
    pickRate,
    retention,
    vsDelta: matchup.vsDelta,
    laneDelta,
    matchupWinRate: matchup.matchupWinRate,
    topCounteredEnemy: matchup.topCounteredEnemy,
    intrinsicValue,
    tagVec,
    rawTags,
    combatStats: item.stats,
    ...extractCandidateDisplayMetrics(bs, fm, validWpa, matchup.sampleMatches),
  }

  return { candidate, eligibleForSearch }
}

function computeMaxCounterDrive(cand: CandidateItem, threatIntensity: Float64Array): number {
  let maxDrive = 0
  for (let t = 0; t < COUNTER_KEYS.length; t++) {
    const drive = cand.tagVec[t]! * threatIntensity[t]!
    if (drive > maxDrive)
      maxDrive = drive
  }
  return maxDrive
}

function addTierQuotaCandidates(
  sorted: CandidateItem[],
  tier: number,
  quota: number,
  picked: Set<number>,
  pushUnique: (cand: CandidateItem) => void,
): void {
  let added = 0
  for (const cand of sorted) {
    if (cand.item.tier !== tier || picked.has(cand.item.id))
      continue
    pushUnique(cand)
    added += 1
    if (added >= quota)
      break
  }
}

function reservePerThreatCounters(
  sorted: CandidateItem[],
  threatIntensity: Float64Array,
  picked: Set<number>,
  pushUnique: (cand: CandidateItem) => void,
): void {
  let added = 0
  for (let t = 0; t < COUNTER_KEYS.length && added < 14; t++) {
    const intensity = threatIntensity[t]!
    if (intensity < 0.35)
      continue
    const rankedForThreat = sorted
      .filter(cand => cand.tagVec[t]! * intensity >= 0.25 && !picked.has(cand.item.id))
      .sort((a, b) => (b.tagVec[t]! * intensity + b.intrinsicValue * 0.3) - (a.tagVec[t]! * intensity + a.intrinsicValue * 0.3))
    for (const cand of rankedForThreat.slice(0, 2)) {
      if (added >= 14)
        break
      const sizeBefore = picked.size
      pushUnique(cand)
      if (picked.size > sizeBefore)
        added += 1
    }
  }
}

function selectStratifiedSearchPool(
  eligibleCandidates: CandidateItem[],
  threatIntensity: Float64Array,
  offMetaSlot?: ItemSlotType | null,
): CandidateItem[] {
  const sorted = [...eligibleCandidates].sort((a, b) => b.intrinsicValue - a.intrinsicValue)
  const selected: CandidateItem[] = []
  const picked = new Set<number>()

  const pushUnique = (cand: CandidateItem) => {
    if (selected.length >= MAX_CANDIDATE_POOL || picked.has(cand.item.id))
      return
    selected.push(cand)
    picked.add(cand.item.id)
  }

  // Reserve top 2 counter candidates PER active threat so popular armor cannot starve anti-heal/CC/mobility
  reservePerThreatCounters(sorted, threatIntensity, picked, pushUnique)

  const counterRanked = sorted
    .map(cand => ({
      cand,
      maxDrive: computeMaxCounterDrive(cand, threatIntensity),
    }))
    .filter(entry => entry.maxDrive >= 0.4 && !picked.has(entry.cand.item.id))
    .sort((a, b) => b.maxDrive - a.maxDrive)

  for (const entry of counterRanked.slice(0, 4))
    pushUnique(entry.cand)

  if (offMetaSlot) {
    const offMetaRanked = sorted.filter(cand => cand.item.slotType === offMetaSlot)
    for (const cand of offMetaRanked.slice(0, 14))
      pushUnique(cand)
  }

  // Fill high tiers first so late-game T3/T4 power spikes are never starved by T1/T2 items
  const tierQuotas: Array<[number, number]> = [
    [4, 10],
    [3, 10],
    [2, 10],
    [1, 6],
  ]
  for (const [tier, quota] of tierQuotas)
    addTierQuotaCandidates(sorted, tier, quota, picked, pushUnique)

  for (const cand of sorted) {
    if (selected.length >= MAX_CANDIDATE_POOL)
      break
    pushUnique(cand)
  }

  return selected
}

/**
 * Separates the bounded Beam Search pool (`searchPool <= 44`) from the complete evaluation index
 * (`allCandidatesById`) so off-meta or late-game T1 items owned by the player are NEVER dropped
 * when computing `scoreItemSubset`, `computeSubsetEhp`, or Leave-One-Out marginal impacts.
 */
export function buildCandidatePool(params: BuildCandidatePoolParams): {
  searchPool: CandidateItem[]
  allCandidatesById: Map<number, CandidateItem>
} {
  const hasWpa = params.wpaMap.size > 0
  const eligible: CandidateItem[] = []
  const allCandidatesById = new Map<number, CandidateItem>()

  for (const item of Object.values(params.catalog.items)) {
    if (!isStandardShopItem(item, params.maxAllowedTier) || item.tier < 1)
      continue
    const isOwned = params.actualOwnedSet.has(item.id)
    const { candidate, eligibleForSearch } = buildSingleCandidate(item, params, hasWpa)
    if (eligibleForSearch) {
      eligible.push(candidate)
      allCandidatesById.set(item.id, candidate)
    }
    else if (isOwned) {
      allCandidatesById.set(item.id, candidate)
    }
  }

  const searchPool = selectStratifiedSearchPool(eligible, params.threatIntensity, params.offMetaSlot)
  return { searchPool, allCandidatesById }
}
