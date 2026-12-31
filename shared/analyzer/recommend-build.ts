import type {
  AbilityMaxFirstEntry,
  AbilityOrderTreeEntry,
  BuffAnalyticsSummary,
  BuildStage,
  CatalogItem,
  DeadlockCatalog,
  EnemyHeroItemStatEntry,
  HeroCounterStatEntry,
  ImbuedAbilityStatEntry,
  InvestmentComparisonSummary,
  ItemFlowData,
  ItemPairStat,
  ItemStatEntry,
  ItemWpaEntry,
  ItemWpaStateEntry,
  LaneMatchupBenchmark,
  MatchBuildAnalysis,
  MatchPlayer,
  NormalizedMatch,
  PerformanceCurvePoint,
  PlayerHeroBaseline,
  PlayerHeroMetricsBenchmarks,
  RecommendedItem,
  SlotRole,
  SpecialOwnedItem,
  TacticalTag,
  ThreatProfile,
} from '../types/deadlock'
import type { CandidateItem, OptimizerCombatContext } from './optimizer'
import type { UpgradeGraph } from './upgrade-chains'
import { createFallbackHero } from '../utils/hero-fallback'
import { buildMatchInsights } from './advice'
import {
  calibrateBaseMaxHealth,
  computeBuildEfficiency,
  evaluateActualBuild,
} from './build-evaluator'
import {
  aggregateFlowData,
  buildCandidatePool,
  buildThreatIntensityVector,
  computeContextualTargetShare,
  computeEmpiricalCategoryShare,
  MIN_LANE_MATCHES_FOR_TRUST,
  MIN_MATCHES_FOR_TRUST,
} from './candidate-pool'
import { buildMatchCoachingReport } from './coaching'
import {
  getCostBonusCurve,
  isVitalityFlatHpCurve,
  summarizeBuildInvestments,
} from './investments'
import {
  isCorruptedReplacementPair,
  isEventOrBrokerItem,
  isStandardShopItem,
  isStreetBrawlTier5Item,
} from './item-eligibility'
import {
  buildItemReasons,
  classifySlotRole,
  classifyStageByTierOrTime,
} from './item-reasons'
import { getItemTags } from './item-tags'
import {
  buildStateConditionedWpaMap,
  computeEnemyBucketBaselineWr,
  computeEnemyThreatWeights,
  indexEnemyBucketStats,
} from './matchup-bayes'
import { buildOffMetaFlair, detectOffMetaBuild } from './off-meta'
import {
  buildPairBonusLookup,
  buildSynergyMatrix,
  MAX_BUILD_SLOTS,
  runBuildOptimizer,
  SLOT_TYPES,
} from './optimizer'
import { buildPurchaseOrder } from './purchase-order'
import { DEFAULT_FALLBACK_MIN_BADGE, resolveBadgeInfo } from './ranks'
import { buildThreatProfile, getFinalOwnedItemIds } from './threat-profile'
import { areItemsInSameUpgradeChain, buildUpgradeGraph } from './upgrade-chains'

const ZERO_MASK = BigInt(0)
const ONE_BIT = BigInt(1)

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
  abilityOrderTree?: AbilityOrderTreeEntry[]
  imbuedAbilityStats?: ImbuedAbilityStatEntry[]
  buffAnalytics?: BuffAnalyticsSummary | null
  metricsBenchmarks?: PlayerHeroMetricsBenchmarks | null
  laneMatchupBenchmark?: LaneMatchupBenchmark | null
  heroCounterStats?: HeroCounterStatEntry[]
  playerBaseline?: PlayerHeroBaseline | null
  minBadgeUsed?: number
  rankTierExpanded?: boolean
  timeWindowExpanded?: boolean
}

interface ActualInventoryScan {
  actualBuyTimeMap: Map<number, number>
  actualOwnedSet: Set<number>
  actualOwnedItemsList: CatalogItem[]
  specialItems: SpecialOwnedItem<CatalogItem>[]
  soldMidGameTags: Set<TacticalTag>
  actualInventoryCost: number
}

function recordOwnedInventoryItem(params: {
  entry: MatchPlayer['items'][number]
  catItem: CatalogItem
  isStandard: boolean
  isEvent: boolean
  isBrawlT5: boolean
  actualBuyTimeMap: Map<number, number>
  actualOwnedSet: Set<number>
  actualOwnedItemsList: CatalogItem[]
  specialSeen: Set<number>
  specialItems: SpecialOwnedItem<CatalogItem>[]
}): number {
  const {
    entry,
    catItem,
    isStandard,
    isEvent,
    isBrawlT5,
    actualBuyTimeMap,
    actualOwnedSet,
    actualOwnedItemsList,
    specialSeen,
    specialItems,
  } = params
  const firstBoughtS = actualBuyTimeMap.get(entry.itemId) ?? entry.gameTimeS
  let addedCost = 0

  if (isStandard) {
    if (!actualOwnedSet.has(entry.itemId)) {
      actualOwnedSet.add(entry.itemId)
      actualOwnedItemsList.push(catItem)
      addedCost = catItem.cost
    }
    if (entry.isCorrupted && !specialSeen.has(entry.itemId)) {
      specialSeen.add(entry.itemId)
      specialItems.push({
        item: catItem,
        boughtAtS: firstBoughtS,
        isEventItem: false,
        isCorrupted: true,
      })
    }
    return addedCost
  }

  if ((isEvent || isBrawlT5) && !specialSeen.has(entry.itemId)) {
    specialSeen.add(entry.itemId)
    specialItems.push({
      item: catItem,
      boughtAtS: firstBoughtS,
      isEventItem: isEvent,
      isCorrupted: Boolean(entry.isCorrupted),
    })
  }
  return 0
}

function scanActualInventory(
  targetPlayer: MatchPlayer,
  catalog: DeadlockCatalog,
  maxAllowedTier: number,
  isBrawlMode: boolean,
): ActualInventoryScan {
  const actualBuyTimeMap = new Map<number, number>()
  const actualOwnedSet = new Set<number>()
  const actualOwnedItemsList: CatalogItem[] = []
  const specialSeen = new Set<number>()
  const specialItems: SpecialOwnedItem<CatalogItem>[] = []
  const soldMidGameTags = new Set<TacticalTag>()
  let actualInventoryCost = 0

  for (const entry of targetPlayer.items) {
    const catItem = catalog.items[entry.itemId]
    if (!catItem)
      continue
    if (!actualBuyTimeMap.has(entry.itemId))
      actualBuyTimeMap.set(entry.itemId, entry.gameTimeS)

    const isEvent = isEventOrBrokerItem(catItem)
    const isBrawlT5 = isBrawlMode && isStreetBrawlTier5Item(catItem)
    const isStandard = isStandardShopItem(catItem, maxAllowedTier) && !isBrawlT5

    if (entry.soldTimeS === 0) {
      actualInventoryCost += recordOwnedInventoryItem({
        entry,
        catItem,
        isStandard,
        isEvent,
        isBrawlT5,
        actualBuyTimeMap,
        actualOwnedSet,
        actualOwnedItemsList,
        specialSeen,
        specialItems,
      })
    }
    else if (
      isStandard
      && !entry.isUpgraded
      && !isCorruptedReplacementPair(entry, targetPlayer.items)
      && entry.soldTimeS - entry.gameTimeS >= 360
    ) {
      for (const tag of getItemTags(catItem))
        soldMidGameTags.add(tag)
    }
  }

  return {
    actualBuyTimeMap,
    actualOwnedSet,
    actualOwnedItemsList,
    specialItems,
    soldMidGameTags,
    actualInventoryCost,
  }
}

function resolveBudgetAndSlots(
  match: NormalizedMatch,
  targetPlayer: MatchPlayer,
  actualInventoryCost: number,
  actualOwnedCount: number,
): { budget: number, targetSlots: number, maxT4Count: number, avgBudgetPerSlot: number } {
  const budget = Math.max(6400, actualInventoryCost, Math.round(targetPlayer.netWorth * 0.94))
  const expectedByDuration = match.durationS < 720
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
    Math.max(9, actualOwnedCount, unlockedByObjectives),
  )
  const maxT4Count = Math.floor(Math.max(0, budget - targetSlots * 1300) / 4800)
  const avgBudgetPerSlot = budget / Math.max(1, targetSlots)
  return {
    budget,
    targetSlots,
    maxT4Count,
    avgBudgetPerSlot,
  }
}

function buildConflictMasks(candidates: CandidateItem[], upgradeGraph: UpgradeGraph): bigint[] {
  const M = candidates.length
  const masks: bigint[] = Array.from<bigint>({ length: M }).fill(ZERO_MASK)
  for (let i = 0; i < M; i++) {
    const idI = candidates[i]!.item.id
    const ancI = upgradeGraph.ancestorsById.get(idI)
    for (let j = i + 1; j < M; j++) {
      const idJ = candidates[j]!.item.id
      const ancJ = upgradeGraph.ancestorsById.get(idJ)
      if (ancI?.has(idJ) || ancJ?.has(idI)) {
        masks[i] = masks[i]! | (ONE_BIT << BigInt(j))
        masks[j] = masks[j]! | (ONE_BIT << BigInt(i))
      }
    }
  }
  return masks
}

function annotateRecommendedBuild(params: {
  selectedCandidates: CandidateItem[]
  threatIntensity: Float64Array
  threatProfile: ThreatProfile
  investments: InvestmentComparisonSummary
  upgradeGraph: UpgradeGraph
  actualOwnedSet: Set<number>
  actualBuyTimeMap: Map<number, number>
  hasStats: boolean
  durationS: number
}): RecommendedItem<CatalogItem>[] {
  const {
    selectedCandidates,
    threatIntensity,
    threatProfile,
    investments,
    upgradeGraph,
    actualOwnedSet,
    actualBuyTimeMap,
    hasStats,
    durationS,
  } = params

  const recommended = selectedCandidates.map((cand): RecommendedItem<CatalogItem> => {
    const role = classifySlotRole(cand, threatIntensity, investments.recommended)
    const reasons = buildItemReasons(cand, role, threatProfile, investments.recommended)
    const upgradesFrom = (upgradeGraph.directComponentsById.get(cand.item.id) ?? []).map(c => c.name)
    const stage = classifyStageByTierOrTime(cand.item.tier, cand.avgBuyTimeS, durationS)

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
  return recommended.sort(
    (a, b) => stageOrder[a.stage] - stageOrder[b.stage] || a.item.cost - b.item.cost || b.score - a.score,
  )
}

function buildEnemySummaries(
  match: NormalizedMatch,
  targetPlayer: MatchPlayer,
  catalog: DeadlockCatalog,
): MatchBuildAnalysis['enemies'] {
  const maxTier = match.gameMode === 4
    ? 5
    : 4
  return match.players
    .filter(p => p.team !== targetPlayer.team)
    .map((p) => {
      const keyItems = getFinalOwnedItemIds(p)
        .map(id => catalog.items[id])
        .filter((it): it is CatalogItem => isStandardShopItem(it, maxTier))
        .sort((a, b) => b.cost - a.cost)
        .slice(0, 4)

      return {
        accountId: p.accountId,
        personaName: p.personaName,
        hero: catalog.heroes[p.heroId] ?? createFallbackHero(p.heroId),
        netWorth: p.netWorth,
        kills: p.kills,
        deaths: p.deaths,
        assists: p.assists,
        keyItems,
      }
    })
}

function resolveFlowMaxColumn(durationS: number, isBrawlMode: boolean): number {
  if (isBrawlMode)
    return 4
  if (durationS < 600)
    return 0
  if (durationS < 1260)
    return 1
  if (durationS < 1860)
    return 2
  return 3
}

function resolveTargetPlayerRank(
  targetPlayer: MatchPlayer,
  ranks: DeadlockCatalog['ranks'],
): { rank: MatchBuildAnalysis['player']['rank'], rankSource: MatchBuildAnalysis['player']['rankSource'] } {
  if (targetPlayer.rankBadge !== null) {
    return {
      rank: resolveBadgeInfo(targetPlayer.rankBadge, ranks),
      rankSource: 'match',
    }
  }
  if (targetPlayer.currentRankBadge) {
    return {
      rank: resolveBadgeInfo(targetPlayer.currentRankBadge, ranks),
      rankSource: 'current',
    }
  }
  return { rank: null, rankSource: null }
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
    abilityOrderTree = [],
    imbuedAbilityStats = [],
    buffAnalytics = null,
    metricsBenchmarks = null,
    laneMatchupBenchmark = null,
    heroCounterStats = [],
    playerBaseline = null,
    minBadgeUsed = match.averageBadge ?? DEFAULT_FALLBACK_MIN_BADGE,
    rankTierExpanded = false,
    timeWindowExpanded = false,
  } = input

  const targetPlayer = match.players.find(p => p.accountId === targetAccountId)
  if (!targetPlayer)
    throw new Error(`Player ${targetAccountId} not found in match ${match.matchId}`)

  const isBrawlMode = match.gameMode === 4
  const maxAllowedTier = isBrawlMode ? 5 : 4
  const playerHero = catalog.heroes[targetPlayer.heroId] ?? createFallbackHero(targetPlayer.heroId)
  const threatProfile = buildThreatProfile(match, targetPlayer, catalog)
  const threatIntensity = buildThreatIntensityVector(threatProfile)
  const upgradeGraph = buildUpgradeGraph(catalog.items)

  const filteredBaseStats = baselineItemStats.filter(s => isStandardShopItem(catalog.items[s.itemId], maxAllowedTier))
  const matchEnemyHeroIds = new Set(
    match.players.filter(p => p.team !== targetPlayer.team).map(p => p.heroId),
  )
  const filteredEnemyBuckets = enemyBucketStats.filter(
    s => matchEnemyHeroIds.has(s.enemyHeroId) && isStandardShopItem(catalog.items[s.itemId], maxAllowedTier),
  )
  const filteredMatchupStats = matchupItemStats.filter(s => isStandardShopItem(catalog.items[s.itemId], maxAllowedTier))
  const filteredLaneStats = laneItemStats.filter(s => isStandardShopItem(catalog.items[s.itemId], maxAllowedTier))

  const baseMap = new Map(filteredBaseStats.map(s => [s.itemId, s]))
  const matchupMap = new Map(filteredMatchupStats.map(s => [s.itemId, s]))
  const enemyBucketIndex = indexEnemyBucketStats(filteredEnemyBuckets)
  const enemyWeights = computeEnemyThreatWeights(match, targetPlayer)
  const laneMap = new Map(filteredLaneStats.map(s => [s.itemId, s]))
  const wpaMap = buildStateConditionedWpaMap({
    overallWpa: wpaStats,
    stateWpa: stateWpaStats,
    economyState: threatProfile.context.economyState,
  })

  const baselineSampleMatches = Math.max(
    flowData?.totalMatches ?? 0,
    filteredBaseStats.reduce((max, s) => Math.max(max, s.matches), 0),
  )
  const matchupSampleMatches = Math.max(
    filteredEnemyBuckets.reduce((max, s) => Math.max(max, s.matches), 0),
    filteredMatchupStats.reduce((max, s) => Math.max(max, s.matches), 0),
  )

  const flowByItem = aggregateFlowData(flowData, catalog, maxAllowedTier, resolveFlowMaxColumn(match.durationS, isBrawlMode))
  const empShare = computeEmpiricalCategoryShare(
    flowByItem,
    baseMap,
    catalog,
    baselineSampleMatches,
    playerHero,
    threatProfile,
  )
  const invScan = scanActualInventory(targetPlayer, catalog, maxAllowedTier, isBrawlMode)
  const offMetaDetection = detectOffMetaBuild({
    player: targetPlayer,
    catalog,
    outgoingDamage: threatProfile.outgoingDamage,
    empiricalShare: empShare,
  })
  const offMetaSlot = offMetaDetection && offMetaDetection.archetype !== 'melee'
    ? offMetaDetection.archetype
    : null
  const { targetShare, shareDeviationWeight } = computeContextualTargetShare(
    empShare,
    threatProfile,
    offMetaDetection?.archetype ?? null,
  )

  const actualInvestments = summarizeBuildInvestments(invScan.actualOwnedItemsList, playerHero.costBonuses)
  const { budget, targetSlots, maxT4Count, avgBudgetPerSlot } = resolveBudgetAndSlots(
    match,
    targetPlayer,
    invScan.actualInventoryCost,
    invScan.actualOwnedSet.size,
  )
  const hasStats = baselineSampleMatches > 0

  const heroCounterByEnemy = new Map(heroCounterStats.map(c => [c.enemyHeroId, c]))
  const bucketBaselines = computeEnemyBucketBaselineWr(filteredEnemyBuckets)
  const heroBaselineWr = heroCounterStats[0]?.heroWinRate
    ?? (flowData && flowData.reachedPerColumn[0] && flowData.reachedWinsPerColumn[0]
      ? flowData.reachedWinsPerColumn[0] / Math.max(1, flowData.reachedPerColumn[0])
      : bucketBaselines.heroOverallWr)

  const { searchPool, allCandidatesById } = buildCandidatePool({
    catalog,
    baseMap,
    matchupMap,
    enemyBucketIndex,
    enemyWeights,
    heroCounterByEnemy,
    enemyBucketBaselineWr: bucketBaselines.byEnemy,
    heroBaselineWr,
    laneMap,
    flowByItem,
    wpaMap,
    actualOwnedSet: invScan.actualOwnedSet,
    threatIntensity,
    baselineSampleMatches,
    hasStats,
    maxAllowedTier,
    maxT4Count,
    budget,
    avgBudgetPerSlot,
    offMetaSlot,
    offMetaSlotEmpShare: offMetaSlot
      ? empShare[offMetaSlot]
      : undefined,
  })

  const conflictMask = buildConflictMasks(searchPool, upgradeGraph)
  const synergyMatrix = buildSynergyMatrix(
    searchPool,
    conflictMask,
    pairStats,
    baselineSampleMatches,
    heroBaselineWr,
  )
  const searchPoolIds = new Set(searchPool.map(c => c.item.id))
  const extraPairBonus = buildPairBonusLookup(
    allCandidatesById,
    pairStats,
    baselineSampleMatches,
    heroBaselineWr,
    (idA, idB) => areItemsInSameUpgradeChain(upgradeGraph, idA, idB),
    searchPoolIds,
  )
  const curves = SLOT_TYPES.map(st => getCostBonusCurve(playerHero.costBonuses, st))
  const vitalityIsFlatHp = isVitalityFlatHpCurve(curves[1]!)

  const combatContext: OptimizerCombatContext = {
    baseMaxHealth: calibrateBaseMaxHealth(
      targetPlayer,
      playerHero,
      invScan.actualOwnedItemsList,
      actualInvestments.vitality.bonusValue,
      vitalityIsFlatHp,
    ),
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

  const maxVitalitySlots = targetShare[1] >= 0.34
    || (threatProfile.context.economyState === 'behind' && threatProfile.context.focusPressure >= 1.25)
    ? 6
    : 5

  // Keep reference clean; heroCounterStats is wired into heroCounterByEnemy above
  const optResult = runBuildOptimizer({
    candidates: searchPool,
    evaluationCandidatesById: allCandidatesById,
    extraPairBonus,
    conflictMask,
    synergyMatrix,
    synergyWeight: offMetaSlot
      ? 0.25
      : 0.55,
    curves,
    targetShare,
    shareDeviationWeight,
    threatIntensity,
    counterWeightMultiplier:
      threatProfile.context.economyState === 'behind' || threatProfile.context.focusPressure >= 1.25
        ? 1.18
        : 1.0,
    budget,
    maxBudget: budget + 800,
    targetSlots,
    maxVitalitySlots,
    maxT4Count,
    combatContext,
  })

  const optimizerRuntimeMs = Number((performance.now() - tStart).toFixed(2))
  const selectedCandidates = optResult.selectedIndices.map(idx => searchPool[idx]!)
  const recommendedItemsList = selectedCandidates.map(c => c.item)
  const selectedIds = new Set(recommendedItemsList.map(i => i.id))

  const investments: InvestmentComparisonSummary = {
    actual: actualInvestments,
    recommended: summarizeBuildInvestments(recommendedItemsList, playerHero.costBonuses),
    empiricalShare: empShare,
  }

  const recommendedBuild = annotateRecommendedBuild({
    selectedCandidates,
    threatIntensity,
    threatProfile,
    investments,
    upgradeGraph,
    actualOwnedSet: invScan.actualOwnedSet,
    actualBuyTimeMap: invScan.actualBuyTimeMap,
    hasStats,
    durationS: match.durationS,
  })

  const purchaseOrder = buildPurchaseOrder({
    recommendedBuild,
    catalog,
    upgradeGraph,
    flowData,
    baselineStats: baseMap,
    laneStats: laneMap,
    threatProfile,
    actualBuyTimeMap: invScan.actualBuyTimeMap,
    budget,
    targetSlots,
    isBrawlMode,
    walkerUnlockTimes: match.walkerUnlockTimesByTeam?.[targetPlayer.team],
  })

  const actualOwnedIds = invScan.actualOwnedItemsList.map(i => i.id)
  const actualBuild = evaluateActualBuild({
    targetPlayerItems: targetPlayer.items,
    catalog,
    baseMap,
    baselineSampleMatches,
    selectedIds,
    upgradeGraph,
    threatIntensity,
    actualLooImpacts: optResult.computeLeaveOneOutImpacts(actualOwnedIds),
    actualBuyTimeMap: invScan.actualBuyTimeMap,
    maxAllowedTier: 4,
    durationS: match.durationS,
    netWorth: targetPlayer.netWorth,
    offMetaArchetype: offMetaDetection?.archetype ?? null,
  })

  const rolePriority: Record<SlotRole, number> = { counter: 0, investment: 1, core: 2 }
  const missedHighImpactItems = recommendedBuild
    .filter(rec => !rec.wasBought)
    .sort((a, b) => rolePriority[a.role] - rolePriority[b.role] || b.score - a.score)
    .slice(0, 6)

  const efficiencyBreakdown = computeBuildEfficiency({
    actualBuild,
    recommendedBuild,
    actualOwnedIds,
    recommendedIds: recommendedItemsList.map(i => i.id),
    investments,
    threatIntensity,
    preMitigation: threatProfile.incomingDamage.preMitigation,
    optResult,
  })

  const insights = buildMatchInsights({
    threat: threatProfile,
    actualBuild,
    recommendedBuild,
    investments,
    heroName: playerHero.name,
    soldMidGameTags: invScan.soldMidGameTags,
    durationS: match.durationS,
    isBrawlMode,
    allCandidatesById,
  })

  const coaching = buildMatchCoachingReport({
    match,
    targetPlayer,
    catalog,
    threatProfile,
    insights,
    buildAlignmentScore: efficiencyBreakdown.overallScore,
    efficiencyBreakdown,
    recommendedBuild,
    performanceCurve,
    abilityMaxFirstStats,
    abilityOrderTree,
    imbuedAbilityStats,
    buffAnalytics,
    metricsBenchmarks,
    laneMatchupBenchmark,
    playerBaseline,
  })

  const enemies = buildEnemySummaries(match, targetPlayer, catalog)
  const offMetaFlair = buildOffMetaFlair(offMetaDetection, {
    won: targetPlayer.team === match.winningTeam,
    score: coaching.scores.overall,
    kills: targetPlayer.kills,
    deaths: targetPlayer.deaths,
  })

  const { rank: playerRank, rankSource: playerRankSource } = resolveTargetPlayerRank(targetPlayer, catalog.ranks)

  return {
    matchId: match.matchId,
    durationS: match.durationS,
    winningTeam: match.winningTeam,
    matchRank: match.averageBadge
      ? resolveBadgeInfo(match.averageBadge, catalog.ranks)
      : null,
    statsFilterRank: resolveBadgeInfo(minBadgeUsed, catalog.ranks),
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
      rank: playerRank,
      rankSource: playerRankSource,
      hero: playerHero,
    },
    enemies,
    threatProfile,
    investments,
    buildAlignmentScore: efficiencyBreakdown.overallScore,
    efficiencyBreakdown,
    offMetaFlair,
    coaching,
    actualBuild,
    specialItems: invScan.specialItems.length > 0
      ? invScan.specialItems
      : undefined,
    recommendedBuild,
    purchaseOrder,
    missedHighImpactItems,
    insights,
    statsMeta: {
      baselineSampleMatches,
      matchupSampleMatches,
      usedMatchupStats: enemyBucketStats.length > 0 || matchupSampleMatches >= MIN_MATCHES_FOR_TRUST,
      usedBucketedEnemyStats: enemyBucketStats.length > 0,
      usedFlowStats: Boolean(flowData && flowData.nodes.length > 0),
      usedSynergyStats: pairStats.length > 0,
      usedWpaStats: wpaStats.length > 0,
      usedStateWpaStats: [
        ...wpaMap.values(),
      ].some(v => v.usedStateConditioning),
      usedLaneStats: laneItemStats.some(s => s.matches >= MIN_LANE_MATCHES_FOR_TRUST),
      minBadgeUsed,
      rankTierExpanded,
      timeWindowExpanded,
      optimizerRuntimeMs,
    },
  }
}
