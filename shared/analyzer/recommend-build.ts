import type {
  AbilityMaxFirstEntry,
  ActualBuildItem,
  BuildEfficiencyBreakdown,
  BuildInsight,
  BuildStage,
  CatalogHero,
  CatalogItem,
  DeadlockCatalog,
  EnemyHeroItemStatEntry,
  InvestmentComparisonSummary,
  ItemFlowData,
  ItemPairStat,
  ItemSlotType,
  ItemStatEntry,
  ItemWpaEntry,
  ItemWpaStateEntry,
  MatchBuildAnalysis,
  NormalizedMatch,
  PerformanceCurvePoint,
  RecommendedItem,
  SlotRole,
  TacticalTag,
  ThreatProfile,
} from '../types/deadlock'
import type { EffectiveWpaResult } from './matchup-bayes'
import type { CandidateItem, OptimizerCombatContext } from './optimizer'
import type { UpgradeGraph } from './upgrade-chains'
import { formatCountRu, pluralizeRu } from '../utils/pluralize'
import { buildMatchCoachingReport } from './coaching'
import {
  DEFAULT_HERO_COST_BONUSES,
  getCostBonusCurve,
  INVESTMENT_SPIKE_4800,
  summarizeBuildInvestments,
} from './investments'
import { getItemTags, getWeightedCounterTags } from './item-tags'
import {
  buildStateConditionedWpaMap,
  computeEmpiricalBayesMatchupLift,
  computeEnemyThreatWeights,
  indexEnemyBucketStats,
} from './matchup-bayes'
import {
  buildSynergyMatrix,

  COUNTER_INDEX,
  COUNTER_KEYS,
  MAX_BUILD_SLOTS,
  runBuildOptimizer,
  SLOT_INDEX,
  SLOT_TYPES,
} from './optimizer'
import { buildPurchaseOrder } from './purchase-order'
import { DEFAULT_FALLBACK_MIN_BADGE, resolveBadgeInfo } from './ranks'
import { buildThreatProfile, getFinalOwnedItemIds } from './threat-profile'
import { buildUpgradeGraph } from './upgrade-chains'

const MAX_CANDIDATE_POOL = 44
const MIN_MATCHES_FOR_TRUST = 35
const MIN_LANE_MATCHES_FOR_TRUST = 15
const ZERO_MASK = BigInt(0)
const ONE_BIT = BigInt(1)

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

function classifyStageByTierOrTime(
  tier: number,
  timeS: number | null,
  durationS: number,
): BuildStage {
  if (timeS !== null && durationS > 0) {
    const ratio = timeS / durationS
    if (ratio <= 0.34 && tier <= 2)
      return 'early'
    if (ratio <= 0.68 && tier <= 3)
      return 'mid'
    if (tier >= 4 || ratio > 0.68)
      return 'late'
  }
  if (tier <= 1)
    return 'early'
  if (tier <= 2)
    return 'mid'
  return 'late'
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val))
}

function computeCcIntensity(
  threat: ThreatProfile,
  defenseBoost: number,
  offenseBoost: number,
): number {
  const hardCcPerMin = threat.enemyCcSeconds.hardCcPerMin
  const ccRaw = hardCcPerMin !== undefined
    ? (hardCcPerMin - 0.33) / 0.72
    : (threat.enemyCcSeconds.hardCc + threat.enemyCcSeconds.slow * 0.2 - 10) / 22
  const needsCcBoost = hardCcPerMin !== undefined
    ? hardCcPerMin >= 0.45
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

function buildThreatIntensityVector(threat: ThreatProfile): Float64Array {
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

  const antiHealRaw = clamp((threat.enemyHealingPerMin - 1600) / 2600, 0, 1)
  const allyCoverage = threat.enemyHealingDetails?.allyAntiHealCoveragePct ?? 0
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
  vec[COUNTER_INDEX.anti_mobility] = clamp((threat.enemyMobilityThreats - 1) / 3, 0, 1)

  return vec
}

function buildFallbackHero(heroId: number): CatalogHero {
  return {
    id: heroId,
    className: `hero_${heroId}`,
    name: `Hero #${heroId}`,
    heroType: null,
    cardImage: '',
    smallImage: '',
    verticalImage: '',
    backgroundImage: '',
    nameSvg: null,
    accentColor: null,
    costBonuses: DEFAULT_HERO_COST_BONUSES,
  }
}

interface AnalyzeBuildInput {
  match: NormalizedMatch
  targetAccountId: number
  catalog: DeadlockCatalog
  baselineItemStats: ItemStatEntry[]
  matchupItemStats: ItemStatEntry[]
  enemyBucketStats?: EnemyHeroItemStatEntry[]
  laneItemStats?: ItemStatEntry[]
  flowData?: ItemFlowData | null
  pairStats?: ItemPairStat[]
  wpaStats?: ItemWpaEntry[]
  stateWpaStats?: ItemWpaStateEntry[]
  performanceCurve?: PerformanceCurvePoint[]
  abilityMaxFirstStats?: AbilityMaxFirstEntry[]
  minBadgeUsed?: number
}

interface AggregatedFlowMetric {
  matches: number
  deltaSum: number
  avgNetWorthSum: number
  phasePick: number
}

function aggregateFlowData(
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
    if (!item || !item.shopable || item.tier > maxAllowedTier || item.cost <= 0)
      continue

    const colReached = flowData.reachedPerColumn[node.column] || 1
    const colWins = flowData.reachedWinsPerColumn[node.column] || 0
    const colBaseWr = colWins / colReached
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

function computeEmpiricalCategoryShare(
  flowByItem: Map<number, AggregatedFlowMetric>,
  baseMap: Map<number, ItemStatEntry>,
  catalog: DeadlockCatalog,
  totalMatches: number,
  hero: CatalogHero,
  threat: ThreatProfile,
): Record<ItemSlotType, number> {
  const gold: Record<ItemSlotType, number> = { weapon: 0, vitality: 0, spirit: 0 }

  if (flowByItem.size > 0 && totalMatches > 0) {
    for (const [itemId, metric] of flowByItem) {
      const item = catalog.items[itemId]
      if (!item)
        continue
      const bs = baseMap.get(itemId)
      const retention
        = bs && bs.matches > 0
          ? clamp(1 - bs.sold / bs.matches, 0.1, 1)
          : 0.55
      gold[item.slotType] += (metric.matches / totalMatches) * item.cost * retention
    }
  }
  else if (baseMap.size > 0 && totalMatches > 0) {
    for (const [itemId, bs] of baseMap) {
      const item = catalog.items[itemId]
      if (!item || !item.shopable || item.tier > 4)
        continue
      const retention = bs.matches > 0
        ? clamp(1 - bs.sold / bs.matches, 0.1, 1)
        : 0.55
      gold[item.slotType] += (bs.matches / totalMatches) * item.cost * retention
    }
  }

  const total = gold.weapon + gold.vitality + gold.spirit
  if (total > 0) {
    return {
      weapon: gold.weapon / total,
      vitality: gold.vitality / total,
      spirit: gold.spirit / total,
    }
  }

  const wMax = getCostBonusCurve(hero.costBonuses, 'weapon').at(-1)?.bonus ?? 100
  const vMax = getCostBonusCurve(hero.costBonuses, 'vitality').at(-1)?.bonus ?? 66
  const sMax = getCostBonusCurve(hero.costBonuses, 'spirit').at(-1)?.bonus ?? 100

  let w = wMax
  const v = vMax * 0.9
  let s = sMax
  if (threat.outgoingDamage.dominantType === 'bullet')
    w *= 1.35
  else if (threat.outgoingDamage.dominantType === 'spirit')
    s *= 1.35
  const sum = w + v + s
  return { weapon: w / sum, vitality: v / sum, spirit: s / sum }
}

/**
 * Prevents forcing an average-hero split onto a player playing a distinct viable archetype
 * (e.g. Spirit Kelvin vs Gun Kelvin) or a match requiring extra survivability.
 */
function computeContextualTargetShare(
  empShare: Record<ItemSlotType, number>,
  threat: ThreatProfile,
): { targetShare: [number, number, number], shareDeviationWeight: number } {
  let w = empShare.weapon
  let v = empShare.vitality
  let s = empShare.spirit
  let devWeight = 1.45

  const { playerArchetype, economyState, focusPressure, allyDamageSplit } = threat.context

  // Blend toward player's chosen damage archetype when it diverges from hero average
  if (playerArchetype === 'spirit' && empShare.spirit >= 0.18 && empShare.spirit < 0.45) {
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

  // Slight defensive lean when behind or heavily focused
  if (economyState === 'behind' || focusPressure >= 1.3) {
    v += 0.06
  }

  // Soften rigidity when allies are heavily skewed into one damage type and enemies stacked armor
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
  catalog: DeadlockCatalog
}): {
  vsDelta: number
  matchupWinRate: number | null
  sampleMatches: number
  topCounteredEnemy: CandidateItem['topCounteredEnemy']
} {
  const { itemId, bs, vs, enemyBucketIndex, enemyWeights, catalog } = params

  if (enemyBucketIndex.size > 0 && enemyWeights.size > 0) {
    const eb = computeEmpiricalBayesMatchupLift({
      baseStat: bs,
      perEnemyStats: enemyBucketIndex.get(itemId),
      enemyWeights,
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

  const vsDelta
    = vs && bs && vs.matches >= MIN_MATCHES_FOR_TRUST
      ? (vs.matches / (vs.matches + 300))
      * clamp(
        wilsonLowerBound(vs.wins, vs.matches) - wilsonLowerBound(bs.wins, bs.matches),
        -0.04,
        0.04,
      )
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

function buildCandidatePool(params: {
  catalog: DeadlockCatalog
  baseMap: Map<number, ItemStatEntry>
  matchupMap: Map<number, ItemStatEntry>
  enemyBucketIndex: Map<number, Map<number, ItemStatEntry>>
  enemyWeights: Map<number, number>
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
}): CandidateItem[] {
  const {
    catalog,
    baseMap,
    matchupMap,
    enemyBucketIndex,
    enemyWeights,
    laneMap,
    flowByItem,
    wpaMap,
    actualOwnedSet,
    threatIntensity,
    baselineSampleMatches,
    hasStats,
    maxAllowedTier,
    maxT4Count,
    budget,
    avgBudgetPerSlot,
  } = params

  const candidatePool: CandidateItem[] = []
  const hasWpa = wpaMap.size > 0

  for (const item of Object.values(catalog.items)) {
    if (!item.shopable || item.tier < 1 || item.tier > maxAllowedTier || item.cost <= 0)
      continue
    if (item.tier === 4 && maxT4Count === 0 && !actualOwnedSet.has(item.id))
      continue

    const bs = baseMap.get(item.id)
    const vs = matchupMap.get(item.id)
    const ls = laneMap.get(item.id)
    const fm = flowByItem.get(item.id)
    const wpa = wpaMap.get(item.id)
    const weightedTags = getWeightedCounterTags(item)
    const rawTags = getItemTags(item)

    const itemMatches = bs?.matches ?? fm?.matches ?? 0
    const overallPick = hasStats
      ? clamp(itemMatches / Math.max(1, baselineSampleMatches), 0, 1)
      : 0.2
    const pickRate = hasStats
      ? Math.max(overallPick, fm?.phasePick ?? 0)
      : 0.2
    const retention
      = bs && bs.matches > 0
        ? clamp(1 - bs.sold / bs.matches, 0.08, 1)
        : 0.55

    // Calculate raw threat match BEFORE pruning so niche high-impact match counters are never discarded
    let rawCounterDrive = 0
    for (const entry of weightedTags) {
      const drive = entry.weight * threatIntensity[COUNTER_INDEX[entry.tag]]!
      if (drive > rawCounterDrive)
        rawCounterDrive = drive
    }
    const isCriticalCounter = rawCounterDrive >= 0.45

    if (hasStats) {
      const minPick = isCriticalCounter
        ? 0.008
        : item.tier === 1
          ? 0.025
          : weightedTags.length > 0
            ? 0.025
            : 0.035
      if (pickRate < minPick && !actualOwnedSet.has(item.id))
        continue
      if (budget >= 38000 && item.tier === 1 && retention < 0.3 && !isCriticalCounter)
        continue
    }

    const viability = hasStats
      ? isCriticalCounter
        ? clamp(Math.sqrt(Math.max(pickRate, 0.06) / 0.16), 0.55, 1.0)
        : clamp(Math.sqrt(pickRate / 0.16), 0.3, 1.0)
      : 0.85

    const tagVec = new Float64Array(COUNTER_KEYS.length)
    for (const entry of weightedTags) {
      tagVec[COUNTER_INDEX[entry.tag]] = entry.weight * viability
    }

    const flowDelta
      = fm && fm.matches > 0
        ? (fm.matches / (fm.matches + 300)) * clamp(fm.deltaSum / fm.matches, -0.05, 0.05)
        : bs && bs.matches > 0
          ? (bs.matches / (bs.matches + 300))
          * clamp(wilsonLowerBound(bs.wins, bs.matches) - 0.5, -0.05, 0.05)
          : 0

    // State-conditioned & confound-free WPA signal (conservative lower bound)
    const wpaSignal
      = wpa && wpa.effectivePurchases >= 20
        ? (wpa.effectivePurchases / (wpa.effectivePurchases + 120))
        * clamp(wpa.effectiveWpaLow / 100, -0.04, 0.04)
        : 0

    const matchup = resolveMatchupSignal({
      itemId: item.id,
      bs,
      vs,
      enemyBucketIndex,
      enemyWeights,
      catalog,
    })

    const laneDelta
      = ls && bs && item.tier <= 2 && ls.matches >= MIN_LANE_MATCHES_FOR_TRUST
        ? (ls.matches / (ls.matches + 120))
        * clamp(
          wilsonLowerBound(ls.wins, ls.matches) - wilsonLowerBound(bs.wins, bs.matches),
          -0.035,
          0.035,
        )
        : 0

    const effectivePick
      = budget < 28000 && fm
        ? Math.max(fm.phasePick, overallPick * retention)
        : pickRate * retention
    const corePrior = Math.log(1 + 30 * effectivePick) / Math.log(31)
    const tierFit = -0.15 * Math.abs(Math.log2(item.cost / Math.max(800, avgBudgetPerSlot)))

    const qualityTerm
      = hasWpa && wpa && wpa.effectivePurchases >= 20
        ? 5.0 * wpaSignal + 2.4 * flowDelta
        : 4.5 * flowDelta
    const intrinsicValue = qualityTerm + 3.8 * matchup.vsDelta + 2.5 * laneDelta + 0.48 * corePrior + tierFit

    const metaWinRate
      = bs && bs.matches > 0
        ? Number(((bs.wins / bs.matches) * 100).toFixed(1))
        : null

    candidatePool.push({
      item,
      slotIdx: SLOT_INDEX[item.slotType],
      overallPick,
      pickRate,
      retention,
      flowDelta: fm && fm.matches > 0
        ? Number(((fm.deltaSum / fm.matches) * 100).toFixed(2))
        : null,
      wpaLow: wpa && wpa.effectivePurchases >= 20
        ? wpa.effectiveWpaLow
        : null,
      wpaGrade: wpa && wpa.effectivePurchases >= 20
        ? wpa.grade
        : null,
      stateWpaLow: wpa?.usedStateConditioning
        ? wpa.stateWpaLow
        : null,
      vsDelta: matchup.vsDelta,
      laneDelta,
      metaWinRate,
      matchupWinRate: matchup.matchupWinRate,
      topCounteredEnemy: matchup.topCounteredEnemy,
      sampleSize: matchup.sampleMatches || bs?.matches || fm?.matches || 0,
      avgBuyTimeS: bs && bs.avgBuyTimeS > 0
        ? Math.round(bs.avgBuyTimeS)
        : null,
      avgNetWorthAtBuy:
        fm && fm.matches > 0 && fm.avgNetWorthSum > 0
          ? Math.round(fm.avgNetWorthSum / fm.matches)
          : null,
      intrinsicValue,
      tagVec,
      rawTags,
      wr: bs && bs.matches > 0
        ? bs.wins / bs.matches
        : 0.5,
      combatStats: item.stats,
    })
  }

  candidatePool.sort((a, b) => b.intrinsicValue - a.intrinsicValue)

  // Stratified tier quotas + guaranteed slots for actual owned items & top match counters
  const selected: CandidateItem[] = []
  const pickedToPool = new Set<number>()
  const pushUnique = (cand: CandidateItem) => {
    if (selected.length >= MAX_CANDIDATE_POOL || pickedToPool.has(cand.item.id))
      return
    selected.push(cand)
    pickedToPool.add(cand.item.id)
  }

  // Reserve top high-relevance counter items for this specific match first
  const counterRanked = candidatePool
    .map((cand) => {
      let maxDrive = 0
      for (let t = 0; t < COUNTER_KEYS.length; t++) {
        const d = cand.tagVec[t]! * threatIntensity[t]!
        if (d > maxDrive)
          maxDrive = d
      }
      return { cand, maxDrive }
    })
    .filter(entry => entry.maxDrive >= 0.35)
    .sort((a, b) => b.maxDrive - a.maxDrive)

  for (const entry of counterRanked.slice(0, 8)) {
    pushUnique(entry.cand)
  }

  const tierQuotas: Array<[number, number]> = [
    [1, 8],
    [2, 12],
    [3, 12],
    [4, 12],
  ]
  for (const [tier, quota] of tierQuotas) {
    let addedForTier = 0
    for (const cand of candidatePool) {
      if (cand.item.tier === tier && !pickedToPool.has(cand.item.id)) {
        pushUnique(cand)
        addedForTier += 1
        if (addedForTier >= quota)
          break
      }
    }
  }

  // Ensure player's actual owned items are in pool so local Leave-One-Out can score them
  for (const cand of candidatePool) {
    if (actualOwnedSet.has(cand.item.id)) {
      pushUnique(cand)
    }
  }
  for (const cand of candidatePool) {
    if (selected.length >= MAX_CANDIDATE_POOL)
      break
    pushUnique(cand)
  }

  return selected
}

export function analyzeMatchBuild(input: AnalyzeBuildInput): MatchBuildAnalysis {
  const tStart = performance.now()
  const {
    match,
    targetAccountId,
    catalog,
    baselineItemStats,
    matchupItemStats,
    enemyBucketStats = [],
    laneItemStats = [],
    flowData = null,
    pairStats = [],
    wpaStats = [],
    stateWpaStats = [],
    performanceCurve = [],
    abilityMaxFirstStats = [],
    minBadgeUsed = match.averageBadge ?? DEFAULT_FALLBACK_MIN_BADGE,
  } = input

  const targetPlayer = match.players.find(p => p.accountId === targetAccountId)
  if (!targetPlayer) {
    throw new Error(`Player ${targetAccountId} not found in match ${match.matchId}`)
  }

  const playerHero = catalog.heroes[targetPlayer.heroId] ?? buildFallbackHero(targetPlayer.heroId)
  const threatProfile = buildThreatProfile(match, targetPlayer, catalog)
  const threatIntensity = buildThreatIntensityVector(threatProfile)
  const upgradeGraph = buildUpgradeGraph(catalog.items)

  const baseMap = new Map(baselineItemStats.map(s => [s.itemId, s]))
  const matchupMap = new Map(matchupItemStats.map(s => [s.itemId, s]))
  const enemyBucketIndex = indexEnemyBucketStats(enemyBucketStats)
  const enemyWeights = computeEnemyThreatWeights(match, targetPlayer)
  const laneMap = new Map(laneItemStats.map(s => [s.itemId, s]))
  const wpaMap = buildStateConditionedWpaMap({
    overallWpa: wpaStats,
    stateWpa: stateWpaStats,
    economyState: threatProfile.context.economyState,
  })

  const baselineSampleMatches = Math.max(
    flowData?.totalMatches ?? 0,
    baselineItemStats.reduce((max, s) => Math.max(max, s.matches), 0),
  )
  const bucketedSampleMatches = enemyBucketStats.reduce((max, s) => Math.max(max, s.matches), 0)
  const matchupSampleMatches = Math.max(
    bucketedSampleMatches,
    matchupItemStats.reduce((max, s) => Math.max(max, s.matches), 0),
  )
  const usedBucketedEnemyStats = enemyBucketStats.length > 0
  const usedMatchupStats = usedBucketedEnemyStats || matchupSampleMatches >= MIN_MATCHES_FOR_TRUST
  const usedFlowStats = Boolean(flowData && flowData.nodes.length > 0)
  const usedSynergyStats = pairStats.length > 0
  const usedWpaStats = wpaStats.length > 0
  const usedStateWpaStats = [
    ...wpaMap.values(),
  ].some(v => v.usedStateConditioning)
  const usedLaneStats = laneItemStats.some(s => s.matches >= MIN_LANE_MATCHES_FOR_TRUST)

  const isStreetBrawl = match.gameMode === 4
  const maxAllowedTier = isStreetBrawl ? 5 : 4
  const matchMaxColumn
    = match.durationS < 600
      ? 0
      : match.durationS < 1260
        ? 1
        : match.durationS < 1860
          ? 2
          : 3

  const flowByItem = aggregateFlowData(flowData, catalog, maxAllowedTier, matchMaxColumn)
  const empShare = computeEmpiricalCategoryShare(
    flowByItem,
    baseMap,
    catalog,
    baselineSampleMatches,
    playerHero,
    threatProfile,
  )
  const { targetShare, shareDeviationWeight } = computeContextualTargetShare(empShare, threatProfile)

  // Map player's actual purchased items (final active + mid-game sold items)
  const actualBuyTimeMap = new Map<number, number>()
  const actualOwnedSet = new Set<number>()
  const soldMidGameTags = new Set<TacticalTag>()
  let actualInventoryCost = 0

  for (const entry of targetPlayer.items) {
    const catItem = catalog.items[entry.itemId]
    if (!catItem || !catItem.shopable)
      continue
    if (!actualBuyTimeMap.has(entry.itemId)) {
      actualBuyTimeMap.set(entry.itemId, entry.gameTimeS)
    }
    if (entry.soldTimeS === 0) {
      if (!actualOwnedSet.has(entry.itemId)) {
        actualOwnedSet.add(entry.itemId)
        actualInventoryCost += catItem.cost
      }
    }
    else if (entry.soldTimeS - entry.gameTimeS >= 360) {
      for (const tag of getItemTags(catItem)) {
        soldMidGameTags.add(tag)
      }
    }
  }

  const realisticInventoryBudget = Math.max(
    actualInventoryCost,
    Math.round(targetPlayer.netWorth * 0.94),
  )
  const budget = Math.max(6400, realisticInventoryBudget)
  const hasStats = baselineSampleMatches > 0

  const expectedByDuration
    = match.durationS < 720
      ? 9
      : match.durationS < 1200
        ? 10
        : match.durationS < 1680
          ? 11
          : 12
  const unlockedByObjectives = match.unlockedSlotsByTeam?.[targetPlayer.team] ?? expectedByDuration
  const maxAffordableSlots = Math.max(4, Math.floor((budget + 800) / 800))
  const targetSlots = Math.min(
    MAX_BUILD_SLOTS,
    maxAffordableSlots,
    Math.max(9, actualOwnedSet.size, unlockedByObjectives),
  )

  const maxT4Count = Math.floor(Math.max(0, budget - targetSlots * 1700) / 4800)
  const avgBudgetPerSlot = budget / Math.max(1, targetSlots)

  // Step 1: Build hero + match-context candidate pool
  const C = buildCandidatePool({
    catalog,
    baseMap,
    matchupMap,
    enemyBucketIndex,
    enemyWeights,
    laneMap,
    flowByItem,
    wpaMap,
    actualOwnedSet,
    threatIntensity,
    baselineSampleMatches,
    hasStats,
    maxAllowedTier,
    maxT4Count,
    budget,
    avgBudgetPerSlot,
  })
  const M = C.length

  // Precompute O(1) ancestor/descendant conflict bitmasks
  const conflictMask: bigint[] = Array.from<bigint>({ length: M }).fill(ZERO_MASK)
  for (let i = 0; i < M; i++) {
    const idI = C[i]!.item.id
    const ancI = upgradeGraph.ancestorsById.get(idI)
    for (let j = 0; j < M; j++) {
      if (i === j)
        continue
      const idJ = C[j]!.item.id
      const ancJ = upgradeGraph.ancestorsById.get(idJ)
      if (ancI?.has(idJ) || ancJ?.has(idI)) {
        conflictMask[i] = conflictMask[i]! | (ONE_BIT << BigInt(j))
      }
    }
  }

  const synergyMatrix = buildSynergyMatrix(C, conflictMask, pairStats, baselineSampleMatches)
  const curves = SLOT_TYPES.map(st => getCostBonusCurve(playerHero.costBonuses, st))
  const maxVitalitySlots
    = targetShare[1] >= 0.34 || threatProfile.context.economyState === 'behind'
      ? 6
      : 4
  const counterWeightMultiplier
    = threatProfile.context.economyState === 'behind' || threatProfile.context.focusPressure >= 1.25
      ? 1.18
      : 1.0

  const combatContext: OptimizerCombatContext = {
    baseMaxHealth: Math.round((playerHero.kit?.baseMaxHealth ?? 650) + targetPlayer.level * 38),
    baseBulletResistPct: playerHero.kit?.baseBulletResist ?? 0,
    baseSpiritResistPct: playerHero.kit?.baseSpiritResist ?? 0,
    incomingWeights: {
      bullet: threatProfile.incomingDamage.bulletPct / 100,
      spirit: threatProfile.incomingDamage.spiritPct / 100,
      melee: threatProfile.incomingDamage.meleePct / 100,
    },
    enemyWeightedBulletResistPct: threatProfile.enemyDefenses.weightedBulletResistPct ?? 0,
    enemyWeightedSpiritResistPct: threatProfile.enemyDefenses.weightedSpiritResistPct ?? 0,
    outgoingDominantType: threatProfile.outgoingDamage.dominantType,
    focusPressure: threatProfile.context.focusPressure,
    economyState: threatProfile.context.economyState,
  }

  // Step 2: Run combinatorial Beam Search + 1-Swap Local Search optimizer with real EHP & Shred physics
  const optResult = runBuildOptimizer({
    candidates: C,
    conflictMask,
    synergyMatrix,
    curves,
    targetShare,
    shareDeviationWeight,
    threatIntensity,
    counterWeightMultiplier,
    budget,
    maxBudget: budget + 800,
    targetSlots,
    maxVitalitySlots,
    maxT4Count,
    combatContext,
  })

  const optimizerRuntimeMs = Number((performance.now() - tStart).toFixed(2))
  const selectedCandidates = optResult.selectedIndices.map(idx => C[idx]!)
  const selectedIds = new Set(selectedCandidates.map(c => c.item.id))

  // Compute investment summaries for recommended vs actual builds
  const recommendedItemsList = selectedCandidates.map(c => c.item)
  const actualOwnedItemsList: CatalogItem[] = []
  const seenActualIds = new Set<number>()
  for (const entry of targetPlayer.items) {
    if (entry.soldTimeS !== 0 || seenActualIds.has(entry.itemId))
      continue
    const item = catalog.items[entry.itemId]
    if (!item || !item.shopable)
      continue
    seenActualIds.add(entry.itemId)
    actualOwnedItemsList.push(item)
  }

  const investments: InvestmentComparisonSummary = {
    actual: summarizeBuildInvestments(actualOwnedItemsList, playerHero.costBonuses),
    recommended: summarizeBuildInvestments(recommendedItemsList, playerHero.costBonuses),
    empiricalShare: empShare,
  }

  // Step 3: Annotate recommended items
  const recommendedBuild: RecommendedItem[] = selectedCandidates.map((cand) => {
    const role = classifySlotRole(cand, threatIntensity, investments.recommended)
    const reasons = buildItemReasons(cand, role, threatProfile, investments.recommended)
    const upgradesFrom = (upgradeGraph.directComponentsById.get(cand.item.id) ?? []).map(
      comp => comp.name,
    )
    const stage = classifyStageByTierOrTime(cand.item.tier, cand.avgBuyTimeS, match.durationS)

    return {
      item: cand.item,
      stage,
      role,
      score: Number(cand.intrinsicValue.toFixed(3)),
      pickRatePct: hasStats
        ? Number((cand.pickRate * 100).toFixed(1))
        : null,
      metaWinRate: cand.metaWinRate,
      flowWinRateDelta: cand.flowDelta,
      wpaLow: cand.wpaLow,
      wpaGrade: cand.wpaGrade,
      matchupWinRate: cand.matchupWinRate,
      sampleSize: cand.sampleSize,
      avgBuyTimeS: cand.avgBuyTimeS,
      wasBought: actualOwnedSet.has(cand.item.id),
      boughtAtS: actualBuyTimeMap.get(cand.item.id) ?? null,
      upgradesFrom,
      tags: cand.rawTags,
      reasons: reasons.slice(0, 2),
    }
  })

  const stageOrder: Record<BuildStage, number> = { early: 0, mid: 1, late: 2 }
  recommendedBuild.sort(
    (a, b) =>
      stageOrder[a.stage] - stageOrder[b.stage]
      || a.item.cost - b.item.cost
      || b.score - a.score,
  )

  // Step 4: Synthesize step-by-step purchase order from 800-soul lane items -> upgrades -> final slots
  const purchaseOrder = buildPurchaseOrder({
    recommendedBuild,
    catalog,
    upgradeGraph,
    flowData,
    baselineStats: baseMap,
    laneStats: laneMap,
    threatProfile,
    actualBuyTimeMap,
    budget,
    targetSlots,
  })

  // Step 5: Evaluate player's actual build using local Leave-One-Out marginal impact + context
  const actualLooImpacts = optResult.computeLeaveOneOutImpacts(
    actualOwnedItemsList.map(i => i.id),
  )

  const actualBuild = evaluateActualBuild({
    targetPlayerItems: targetPlayer.items,
    catalog,
    baseMap,
    baselineSampleMatches,
    selectedIds,
    upgradeGraph,
    threatIntensity,
    actualLooImpacts,
    durationS: match.durationS,
    netWorth: targetPlayer.netWorth,
  })

  const missedHighImpactItems = recommendedBuild
    .filter(rec => !rec.wasBought)
    .sort((a, b) => {
      const rolePriority: Record<SlotRole, number> = { counter: 0, investment: 1, core: 2 }
      return rolePriority[a.role] - rolePriority[b.role] || b.score - a.score
    })
    .slice(0, 6)

  const efficiencyBreakdown = computeBuildEfficiency({
    actualBuild,
    recommendedBuild,
    actualOwnedIds: actualOwnedItemsList.map(i => i.id),
    recommendedIds: recommendedItemsList.map(i => i.id),
    investments,
    threatIntensity,
    optResult,
  })
  const buildAlignmentScore = efficiencyBreakdown.overallScore

  const insights = buildInsights(
    threatProfile,
    actualBuild,
    recommendedBuild,
    investments,
    playerHero.name,
    soldMidGameTags,
  )

  const coaching = buildMatchCoachingReport({
    match,
    targetPlayer,
    catalog,
    threatProfile,
    insights,
    buildAlignmentScore,
    efficiencyBreakdown,
    performanceCurve,
    abilityMaxFirstStats,
  })

  const matchRank = match.averageBadge
    ? resolveBadgeInfo(match.averageBadge, catalog.ranks)
    : null
  const statsFilterRank = resolveBadgeInfo(minBadgeUsed, catalog.ranks)

  const allies = match.players
    .filter(p => p.team === targetPlayer.team && p.accountId !== targetPlayer.accountId)
    .map(p => ({
      accountId: p.accountId,
      personaName: p.personaName,
      hero: catalog.heroes[p.heroId] ?? buildFallbackHero(p.heroId),
      netWorth: p.netWorth,
    }))

  const enemies = match.players
    .filter(p => p.team !== targetPlayer.team)
    .map((p) => {
      const ownedItems = getFinalOwnedItemIds(p)
        .map(id => catalog.items[id])
        .filter((it): it is CatalogItem => Boolean(it && it.shopable))
        .sort((a, b) => b.cost - a.cost)
        .slice(0, 4)

      return {
        accountId: p.accountId,
        personaName: p.personaName,
        hero: catalog.heroes[p.heroId] ?? buildFallbackHero(p.heroId),
        netWorth: p.netWorth,
        kills: p.kills,
        deaths: p.deaths,
        assists: p.assists,
        keyItems: ownedItems,
      }
    })

  return {
    matchId: match.matchId,
    durationS: match.durationS,
    winningTeam: match.winningTeam,
    matchRank,
    statsFilterRank,
    player: {
      accountId: targetPlayer.accountId,
      personaName: targetPlayer.personaName,
      avatarUrl: targetPlayer.avatarUrl,
      team: targetPlayer.team,
      won: targetPlayer.team === match.winningTeam,
      kills: targetPlayer.kills,
      deaths: targetPlayer.deaths,
      assists: targetPlayer.assists,
      netWorth: targetPlayer.netWorth,
      hero: playerHero,
    },
    allies,
    enemies,
    threatProfile,
    investments,
    buildAlignmentScore,
    efficiencyBreakdown,
    coaching,
    actualBuild,
    recommendedBuild,
    purchaseOrder,
    missedHighImpactItems,
    insights,
    statsMeta: {
      baselineSampleMatches,
      matchupSampleMatches,
      usedMatchupStats,
      usedBucketedEnemyStats,
      usedFlowStats,
      usedSynergyStats,
      usedWpaStats,
      usedStateWpaStats,
      usedLaneStats,
      minBadgeUsed,
      optimizerRuntimeMs,
    },
  }
}

function classifySlotRole(
  cand: CandidateItem,
  threatIntensity: Float64Array,
  recInvestments: Record<ItemSlotType, InvestmentComparisonSummary['recommended']['weapon']>,
): SlotRole {
  let maxCounterDrive = 0
  for (let t = 0; t < COUNTER_KEYS.length; t++) {
    const drive = cand.tagVec[t]! * threatIntensity[t]!
    if (drive > maxCounterDrive)
      maxCounterDrive = drive
  }

  if (cand.pickRate >= 0.45 && maxCounterDrive < 0.65) {
    return 'core'
  }
  if (maxCounterDrive >= 0.4) {
    return 'counter'
  }

  const slotInv = recInvestments[cand.item.slotType]
  if (
    slotInv.hitSpike4800
    && slotInv.souls <= 9600
    && slotInv.souls - cand.item.cost < INVESTMENT_SPIKE_4800
  ) {
    return 'investment'
  }

  return 'core'
}

function buildCounterReasons(cand: CandidateItem, threat: ThreatProfile): string[] {
  const out: string[] = []
  if (cand.rawTags.includes('anti_heal') && threat.severities.healThreat !== 'low') {
    out.push(`Против хила (${threat.enemyHealingPerMin.toLocaleString('ru-RU')}/мин)`)
  }
  if (cand.rawTags.includes('spirit_defense') && threat.severities.spiritThreat !== 'low') {
    out.push(`Против ${threat.incomingDamage.spiritPct}% Spirit-урона`)
  }
  if (cand.rawTags.includes('bullet_defense') && threat.severities.bulletThreat !== 'low') {
    out.push(`Против ${threat.incomingDamage.bulletPct}% Bullet-урона`)
  }
  if (cand.rawTags.includes('anti_cc') && threat.severities.ccThreat !== 'low') {
    out.push(`Против контроля (${threat.enemyCcSeconds.hardCc} с)`)
  }
  if (cand.rawTags.includes('bullet_shred') && threat.enemyDefenses.bulletResistItems >= 2) {
    out.push(`Пробивает Bullet-броню (${threat.enemyDefenses.bulletResistItems} сл.)`)
  }
  if (cand.rawTags.includes('spirit_shred') && threat.enemyDefenses.spiritResistItems >= 2) {
    out.push(`Снижает Spirit-броню (${threat.enemyDefenses.spiritResistItems} сл.)`)
  }
  if (cand.rawTags.includes('anti_mobility') && threat.severities.mobilityThreat !== 'low') {
    out.push(`Контрит мобильность (${formatCountRu(threat.enemyMobilityThreats, 'цель', 'цели', 'целей')})`)
  }
  return out
}

function buildStatisticalProofReason(cand: CandidateItem, threat: ThreatProfile): string | null {
  if (cand.topCounteredEnemy && cand.topCounteredEnemy.liftPct >= 1.4) {
    return `Сильно против ${cand.topCounteredEnemy.heroName} (+${cand.topCounteredEnemy.liftPct.toFixed(1)}% WR)`
  }
  if (cand.wpaLow !== null && cand.wpaLow >= 0.4) {
    const hasState = cand.stateWpaLow !== null && cand.stateWpaLow !== undefined && cand.stateWpaLow >= 0.4
    const stateHint = hasState
      ? threat.context.economyState === 'behind'
        ? 'при отставании'
        : threat.context.economyState === 'ahead'
          ? 'при преимуществе'
          : 'чистый вклад'
      : 'чистый вклад'
    return `+${cand.wpaLow.toFixed(1)} pp WPA (${stateHint})`
  }
  if (
    cand.matchupWinRate !== null
    && cand.metaWinRate !== null
    && cand.matchupWinRate - cand.metaWinRate >= 1.2
  ) {
    return `+${(cand.matchupWinRate - cand.metaWinRate).toFixed(1)}% WR против пика`
  }
  if (cand.flowDelta !== null && cand.flowDelta >= 1.0) {
    return `+${cand.flowDelta.toFixed(1)}% к винрейту`
  }
  return null
}

function buildItemReasons(
  cand: CandidateItem,
  role: SlotRole,
  threat: ThreatProfile,
  recInvestments: InvestmentComparisonSummary['recommended'],
): string[] {
  const reasons: string[] = []
  const proofReason = buildStatisticalProofReason(cand, threat)

  if (role === 'counter') {
    const counterReasons = buildCounterReasons(cand, threat)
    // Reserve the 2nd slot for concrete matchup/WPA proof when available
    reasons.push(...counterReasons.slice(0, proofReason
      ? 1
      : 2))
  }

  if (role === 'investment') {
    const inv = recInvestments[cand.item.slotType]
    reasons.push(`Закрывает 4.8k ${cand.item.slotType.toUpperCase()} (+${inv.bonusValue}${inv.bonusUnit})`)
  }

  if (proofReason) {
    reasons.push(proofReason)
  }

  if (reasons.length === 0) {
    const pickPct = Math.round(cand.pickRate * 100)
    reasons.push(pickPct >= 30
      ? `Кор-слот (${pickPct}% пик)`
      : 'Усиливает основную ветку')
  }

  return reasons
}

function evaluateActualBuild(params: {
  targetPlayerItems: NormalizedMatch['players'][number]['items']
  catalog: DeadlockCatalog
  baseMap: Map<number, ItemStatEntry>
  baselineSampleMatches: number
  selectedIds: Set<number>
  upgradeGraph: UpgradeGraph
  threatIntensity: Float64Array
  actualLooImpacts: Map<number, number>
  durationS: number
  netWorth: number
}): ActualBuildItem[] {
  const {
    targetPlayerItems,
    catalog,
    baseMap,
    baselineSampleMatches,
    selectedIds,
    upgradeGraph,
    threatIntensity,
    actualLooImpacts,
    durationS,
    netWorth,
  } = params

  const actualBuild: ActualBuildItem[] = []
  const seen = new Set<number>()
  const sorted = [...targetPlayerItems].sort((a, b) => a.gameTimeS - b.gameTimeS)

  for (const entry of sorted) {
    if (entry.soldTimeS !== 0 || seen.has(entry.itemId))
      continue
    const item = catalog.items[entry.itemId]
    if (!item || !item.shopable)
      continue
    seen.add(entry.itemId)

    const bs = baseMap.get(item.id)
    const metaWinRate
      = bs && bs.matches > 0
        ? Number(((bs.wins / bs.matches) * 100).toFixed(1))
        : null
    const pickRatePct
      = bs && baselineSampleMatches > 0
        ? Number(clamp((bs.matches / baselineSampleMatches) * 100, 0, 100).toFixed(1))
        : null

    const inRecommended = selectedIds.has(item.id)
    const isComponentOfRecommended = [...selectedIds].some(recId =>
      upgradeGraph.ancestorsById.get(recId)?.has(item.id),
    )
    const marginalImpact = actualLooImpacts.get(item.id) ?? null
    const weighted = getWeightedCounterTags(item)
    const counterDrive = weighted.reduce(
      (max, w) => Math.max(max, w.weight * threatIntensity[COUNTER_INDEX[w.tag]]!),
      0,
    )
    const stage = classifyStageByTierOrTime(item.tier, entry.gameTimeS, durationS)

    let status: ActualBuildItem['status']
    let note: string

    if (inRecommended) {
      status = 'keep'
      note = 'Хороший выбор под этот матч'
    }
    else if (isComponentOfRecommended) {
      status = 'replace'
      note = 'Стоило догрейдить до старшего тира'
    }
    else if (counterDrive >= 0.48 && (marginalImpact === null || marginalImpact >= 0.15)) {
      status = 'keep'
      note = 'Оправданный ситуативный контр-слот'
    }
    else if (item.tier === 1 && durationS >= 1800 && netWorth >= 34000) {
      status = 'replace'
      note = 'T1 слот остался до лейта'
    }
    else if (marginalImpact !== null && marginalImpact < -0.1) {
      status = 'replace'
      note = 'Ослаблял синергию и баланс билда'
    }
    else if (pickRatePct !== null && pickRatePct < 4) {
      status = 'replace'
      note = `Редкий предмет на герое (${pickRatePct}% пик)`
    }
    else if (metaWinRate !== null && metaWinRate < 47.5) {
      status = 'replace'
      note = `Слабый винрейт (${metaWinRate}%)`
    }
    else {
      status = 'replace'
      note = 'Лучше заменить на кор или контр'
    }

    actualBuild.push({
      item,
      boughtAtS: entry.gameTimeS,
      soldAtS: null,
      stage,
      status,
      metaWinRate,
      pickRatePct,
      marginalImpact,
      note,
    })
  }

  return actualBuild
}

function computeInvestmentEfficiency(investments: InvestmentComparisonSummary): number {
  const actualTotal = Math.max(
    1,
    investments.actual.weapon.souls + investments.actual.vitality.souls + investments.actual.spirit.souls,
  )
  const recTotal = Math.max(
    1,
    investments.recommended.weapon.souls
    + investments.recommended.vitality.souls
    + investments.recommended.spirit.souls,
  )
  const l1Dist
    = Math.abs(investments.actual.weapon.souls / actualTotal - investments.recommended.weapon.souls / recTotal)
      + Math.abs(investments.actual.vitality.souls / actualTotal - investments.recommended.vitality.souls / recTotal)
      + Math.abs(investments.actual.spirit.souls / actualTotal - investments.recommended.spirit.souls / recTotal)

  let recSpikes = 0
  let hitSpikes = 0
  for (const slot of SLOT_TYPES) {
    if (!investments.recommended[slot].hitSpike4800)
      continue
    recSpikes += 1
    if (investments.actual[slot].hitSpike4800)
      hitSpikes += 1
  }
  const spikeRatio = recSpikes > 0
    ? hitSpikes / recSpikes
    : 1
  return clamp(clamp(1 - l1Dist / 1.4, 0, 1) * 0.72 + spikeRatio * 0.28, 0, 1)
}

function computeThreatCoverageRatio(
  actualBuild: ActualBuildItem[],
  threatIntensity: Float64Array,
): number {
  let activeThreats = 0
  let coveredThreats = 0
  for (let t = 0; t < COUNTER_KEYS.length; t++) {
    if (threatIntensity[t]! < 0.55)
      continue
    activeThreats += 1
    const key = COUNTER_KEYS[t]!
    if (actualBuild.some(a => getItemTags(a.item).includes(key))) {
      coveredThreats += 1
    }
  }
  return activeThreats > 0
    ? coveredThreats / activeThreats
    : 1
}

function computeBuildEfficiency(params: {
  actualBuild: ActualBuildItem[]
  recommendedBuild: RecommendedItem[]
  actualOwnedIds: number[]
  recommendedIds: number[]
  investments: InvestmentComparisonSummary
  threatIntensity: Float64Array
  optResult: ReturnType<typeof runBuildOptimizer>
}): BuildEfficiencyBreakdown {
  const {
    actualBuild,
    recommendedBuild,
    actualOwnedIds,
    recommendedIds,
    investments,
    threatIntensity,
    optResult,
  } = params

  const recIds = new Set(recommendedIds)
  const exactOverlap = actualBuild.filter(
    a => recIds.has(a.item.id) || a.status === 'keep',
  ).length
  const slotOverlapRatio
    = exactOverlap / Math.max(1, Math.min(actualBuild.length || 1, recommendedBuild.length || 1))

  const investEfficiency = computeInvestmentEfficiency(investments)
  const threatCoverage = computeThreatCoverageRatio(actualBuild, threatIntensity)

  const recScore = optResult.bestScore
  const actualScore = actualOwnedIds.length > 0
    ? optResult.scoreItemSubset(actualOwnedIds)
    : 0
  const floorScore = Math.min(0, recScore - Math.max(4, Math.abs(recScore) * 0.85))
  const utilityRatio = actualOwnedIds.length > 0 && recScore > floorScore
    ? clamp((actualScore - floorScore) / (recScore - floorScore), 0, 1)
    : slotOverlapRatio

  const actualEhp = optResult.computeSubsetEhp(actualOwnedIds)
  const recommendedEhp = optResult.computeSubsetEhp(recommendedIds)
  const ehpRatio = recommendedEhp > 0
    ? clamp(actualEhp / recommendedEhp, 0, 1.05)
    : 1

  const composite
    = utilityRatio * 0.48
      + investEfficiency * 0.22
      + threatCoverage * 0.2
      + slotOverlapRatio * 0.1
  const overallScore = Math.round(clamp(composite * 100, 12, 100))

  return {
    overallScore,
    utilityRatioPct: Math.round(utilityRatio * 100),
    investmentEfficiencyPct: Math.round(investEfficiency * 100),
    threatCoveragePct: Math.round(threatCoverage * 100),
    ehpEfficiencyPct: Math.round(Math.min(1, ehpRatio) * 100),
    actualEhp,
    recommendedEhp,
  }
}

function buildInsights(
  threat: ThreatProfile,
  actualBuild: ActualBuildItem[],
  recommendedBuild: RecommendedItem[],
  investments: InvestmentComparisonSummary,
  heroName: string,
  soldMidGameTags: Set<TacticalTag>,
): BuildInsight[] {
  const insights: BuildInsight[] = []
  const hasTag = (tag: TacticalTag) =>
    actualBuild.some(i => getItemTags(i.item).includes(tag))
  const hadTagInMidGame = (tag: TacticalTag) => soldMidGameTags.has(tag)
  const pickSuggested = (tag: TacticalTag) =>
    recommendedBuild
      .filter(r => r.tags.includes(tag))
      .map(r => r.item)
      .slice(0, 3)

  // 1. Investment Dead-Zone / Missed 4,800 Spike Insight
  for (const slot of SLOT_TYPES) {
    const act = investments.actual[slot]
    const rec = investments.recommended[slot]
    if (act.inDeadZoneBefore4800 && rec.hitSpike4800) {
      const missing = INVESTMENT_SPIKE_4800 - act.souls
      const gain = rec.bonusValue - act.bonusValue
      insights.push({
        id: `spike-4800-${slot}`,
        severity: 'high',
        category: 'investment',
        iconKey: slot,
        title: `Не хватило ${missing.toLocaleString('ru-RU')} до спайка 4.8k ${slot.toUpperCase()}`,
        detail: `У тебя ${act.souls.toLocaleString('ru-RU')} (+${act.bonusValue}${act.bonusUnit}). Спайк 4 800 дал бы +${rec.bonusValue}${rec.bonusUnit} (+${gain}${rec.bonusUnit}).`,
        suggestedItems: recommendedBuild
          .filter(r => r.item.slotType === slot && !r.wasBought)
          .map(r => r.item)
          .slice(0, 2),
      })
      break
    }
  }

  // 2. High Focus Pressure / Playing From Behind Context Insight
  if (threat.context.focusPressure >= 1.3 && threat.context.economyState === 'behind') {
    const dominantDefenseTag: TacticalTag
      = threat.incomingDamage.spiritPct >= threat.incomingDamage.bulletPct
        ? 'spirit_defense'
        : 'bullet_defense'
    if (!hasTag(dominantDefenseTag)) {
      insights.push({
        id: 'focus-behind',
        severity: 'high',
        category: 'defense',
        iconKey: dominantDefenseTag === 'spirit_defense'
          ? 'spiritResist'
          : 'bulletResist',
        title: `Под фокусом (${threat.context.focusPressure}x) при отставании ${threat.context.netWorthDiffPct}%`,
        detail: 'Враги фокусили тебя чаще команды. В такой экономике дешёвый защитный слот даёт больше ценности, чем жадный T4.',
        suggestedItems: pickSuggested(dominantDefenseTag),
      })
    }
  }

  // 3. Primary Category Under-investment Insight
  const dominantRecSlot = SLOT_TYPES.reduce((best, s) =>
    investments.recommended[s].souls > investments.recommended[best].souls
      ? s
      : best,
  )
  const actPrimary = investments.actual[dominantRecSlot]
  const recPrimary = investments.recommended[dominantRecSlot]
  if (recPrimary.souls - actPrimary.souls >= 6400) {
    insights.push({
      id: 'primary-invest-gap',
      severity: 'medium',
      category: 'investment',
      iconKey: dominantRecSlot,
      title: `Мало вложено в ${dominantRecSlot.toUpperCase()} на ${heroName}`,
      detail: `У тебя ${actPrimary.souls.toLocaleString('ru-RU')} (+${actPrimary.bonusValue}${actPrimary.bonusUnit}) против ${recPrimary.souls.toLocaleString('ru-RU')} (+${recPrimary.bonusValue}${recPrimary.bonusUnit}).`,
      suggestedItems: recommendedBuild
        .filter(r => r.item.slotType === dominantRecSlot && !r.wasBought)
        .map(r => r.item)
        .slice(0, 3),
    })
  }

  // 4. Incoming Damage Defense Insight
  if (threat.incomingDamage.spiritPct >= 50) {
    const covered = hasTag('spirit_defense')
    insights.push({
      id: 'spirit-defense',
      severity: covered ? 'low' : threat.severities.spiritThreat,
      category: 'defense',
      iconKey: 'spiritResist',
      title: covered
        ? 'Spirit-защита на месте'
        : `${threat.incomingDamage.spiritPct}% входящего урона - Spirit`,
      detail: covered
        ? `Урон от способностей (${threat.incomingDamage.spiritPct}%) закрыт защитным слотом.`
        : `Получено ${threat.incomingDamage.spirit.toLocaleString('ru-RU')} Spirit-урона без профильного резиста.`,
      suggestedItems: covered
        ? []
        : pickSuggested('spirit_defense'),
    })
  }
  else if (threat.incomingDamage.bulletPct >= 50) {
    const covered = hasTag('bullet_defense')
    insights.push({
      id: 'bullet-defense',
      severity: covered ? 'low' : threat.severities.bulletThreat,
      category: 'defense',
      iconKey: 'bulletResist',
      title: covered
        ? 'Пулевая защита на месте'
        : `${threat.incomingDamage.bulletPct}% входящего урона - Bullet`,
      detail: covered
        ? `Пулевой урон (${threat.incomingDamage.bulletPct}%) закрыт защитным слотом.`
        : `Получено ${threat.incomingDamage.bullet.toLocaleString('ru-RU')} пулевого урона без брони.`,
      suggestedItems: covered
        ? []
        : pickSuggested('bullet_defense'),
    })
  }

  // 5. Anti-heal Insight
  if (threat.severities.healThreat !== 'low') {
    const covered = hasTag('anti_heal')
    const hadEarlier = !covered && hadTagInMidGame('anti_heal')
    insights.push({
      id: 'anti-heal',
      severity: covered || hadEarlier
        ? 'low'
        : threat.severities.healThreat,
      category: 'counter',
      iconKey: 'antiHeal',
      title: covered
        ? 'Антихил на месте'
        : hadEarlier
          ? 'Антихил был в мидгейме, но продан к лейту'
          : `Нужен антихил (${threat.enemyHealingPerMin.toLocaleString('ru-RU')} HP/мин)`,
      detail: covered
        ? `Враги хилили ~${threat.enemyHealingPerMin.toLocaleString('ru-RU')} HP/мин - антихил окупился.`
        : hadEarlier
          ? `Ты брал антихил по ходу матча, но против ${threat.enemyHealingPerMin.toLocaleString('ru-RU')} HP/мин его стоило оставить в финальном слоте.`
          : `Вражеская команда нахилила ${threat.enemyHealingTotal.toLocaleString('ru-RU')} HP.`,
      suggestedItems: covered
        ? []
        : pickSuggested('anti_heal'),
    })
  }

  // 6. CC Insight
  if (threat.severities.ccThreat !== 'low') {
    const covered = hasTag('anti_cc')
    const topCcText = threat.enemyCcSeconds.topTypes
      .slice(0, 2)
      .map(t => `${t.label}: ${t.seconds} с`)
      .join(', ')

    insights.push({
      id: 'anti-cc',
      severity: covered ? 'low' : threat.severities.ccThreat,
      category: 'counter',
      iconKey: 'stun',
      title: covered
        ? 'Защита от контроля на месте'
        : `${threat.enemyCcSeconds.hardCc} с в жёстком контроле`,
      detail: covered
        ? `Контроль (${topCcText || `${threat.enemyCcSeconds.hardCc} с`}) закрыт защитным слотом.`
        : `Основной контроль: ${topCcText || 'оглушения и сайленс'}. Нужно снятие или иммунитет к CC.`,
      suggestedItems: covered
        ? []
        : pickSuggested('anti_cc'),
    })
  }

  // 7. Armor Shred Insight (enhanced with ally damage skew context)
  if (threat.severities.armorShredNeed !== 'low') {
    const shredTag: TacticalTag
      = threat.outgoingDamage.dominantType === 'spirit'
        ? 'spirit_shred'
        : 'bullet_shred'
    const covered = hasTag(shredTag)
    const count
      = shredTag === 'spirit_shred'
        ? threat.enemyDefenses.spiritResistItems
        : threat.enemyDefenses.bulletResistItems
    const allySkewNote
      = (shredTag === 'bullet_shred' && threat.context.allyDamageSplit.skewedType === 'bullet')
        || (shredTag === 'spirit_shred' && threat.context.allyDamageSplit.skewedType === 'spirit')
        ? ' Союзники тоже бьют этим типом урона, поэтому враги массово собрали резисты.'
        : ''

    insights.push({
      id: 'armor-shred',
      severity: covered ? 'low' : threat.severities.armorShredNeed,
      category: 'offense',
      iconKey: shredTag === 'spirit_shred'
        ? 'spiritDamage'
        : 'bulletDamage',
      title: covered
        ? 'Пробитие брони на месте'
        : `У врагов ${formatCountRu(count, 'слот', 'слота', 'слотов')} защиты от твоего урона`,
      detail: covered
        ? `Пробитие сохранило урон против ${count} ${pluralizeRu(count, 'слота', 'слотов', 'слотов')} брони.`
        : `Стоило добавить слот пробития резистов.${allySkewNote}`,
      suggestedItems: covered
        ? []
        : pickSuggested(shredTag),
    })
  }

  if (insights.length === 0) {
    insights.push({
      id: 'balanced-match',
      severity: 'low',
      category: 'summary',
      iconKey: 'weapon',
      title: 'Ровный матч без перекосов',
      detail: 'Оптимально держаться кор-билда и закрывать пороги инвестов 4.8k / 16k+.',
      suggestedItems: recommendedBuild
        .filter(r => !r.wasBought)
        .map(r => r.item)
        .slice(0, 3),
    })
  }

  return insights.slice(0, 5)
}
