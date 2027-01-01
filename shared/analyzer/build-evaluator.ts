import type {
  ActualBuildItem,
  BuildEfficiencyBreakdown,
  CatalogHero,
  CatalogItem,
  CounterThreatKey,
  DamageSplitBreakdown,
  DeadlockCatalog,
  InvestmentComparisonSummary,
  ItemStatEntry,
  MatchPlayer,
  NormalizedMatch,
  OffMetaArchetype,
  RecommendedItem,
} from '../types/deadlock'
import type { runBuildOptimizer } from './optimizer'
import type { UpgradeGraph } from './upgrade-chains'
import {
  FALLBACK_HERO_BASE_HP,
  FALLBACK_HERO_HP_PER_LEVEL,
} from '../constants/analysis-thresholds'
import { translateAnalyzer } from '../i18n'
import { clamp } from '../utils/math'
import { isStandardShopItem } from './item-eligibility'
import { classifyStageByTierOrTime } from './item-reasons'
import { getItemTags, getWeightedCounterTags } from './item-tags'
import { COUNTER_INDEX, COUNTER_KEYS, SLOT_TYPES } from './optimizer'

/**
 * Calibrates the optimizer's `baseMaxHealth` from match telemetry (`totals.maxHealth`)
 * by backing out the player's actual item HP and Vitality investment `% Base Health` bonus,
 * so `efficiencyBreakdown.actualEhp` aligns with `threatProfile.playerCombatEhp.weightedEhp`.
 */
export function calibrateBaseMaxHealth(
  targetPlayer: MatchPlayer,
  playerHero: CatalogHero,
  actualOwnedItems: CatalogItem[],
  actualVitalityBonus: number,
  vitalityIsFlatHp = false,
): number {
  const fallback = Math.round(
    (playerHero.kit?.baseMaxHealth ?? FALLBACK_HERO_BASE_HP)
    + targetPlayer.level * FALLBACK_HERO_HP_PER_LEVEL,
  )
  const observedMaxHp = targetPlayer.totals.maxHealth
  if (!observedMaxHp || observedMaxHp <= 0)
    return fallback

  let itemBonusHp = vitalityIsFlatHp ? actualVitalityBonus : 0
  let itemBaseHpPct = 0
  for (const item of actualOwnedItems) {
    if (!item.stats)
      continue
    itemBonusHp += item.stats.bonusHealth
    itemBaseHpPct += item.stats.bonusBaseHealthPct
  }

  const vitalityPct = vitalityIsFlatHp ? 0 : actualVitalityBonus
  const multiplier = Math.max(1, 1 + (itemBaseHpPct + vitalityPct) / 100)
  const inferred = Math.round((observedMaxHp - itemBonusHp) / multiplier)
  return clamp(inferred, 400, observedMaxHp)
}

function resolveFallbackItemVerdict(params: {
  item: CatalogItem
  marginalImpact: number | null
  pickRatePct: number | null
  metaWinRate: number | null
  offMetaArchetype: OffMetaArchetype | null
}): { status: ActualBuildItem['status'], note: string } {
  const { item, marginalImpact, pickRatePct, metaWinRate, offMetaArchetype } = params
  const hasSolidWinRate = metaWinRate === null || metaWinRate >= 50.5

  if (marginalImpact !== null && marginalImpact >= 0.25 && hasSolidWinRate) {
    const isOffMetaSlot = (offMetaArchetype !== null && item.slotType === offMetaArchetype)
      || (pickRatePct !== null && pickRatePct < 8)
    return {
      status: 'keep',
      note: isOffMetaSlot
        ? translateAnalyzer('buildEvaluator.strongOffMeta')
        : translateAnalyzer('buildEvaluator.strongSlot'),
    }
  }

  if (pickRatePct !== null && pickRatePct < 4) {
    const isStrongRare = metaWinRate !== null
      && metaWinRate >= 51
      && (marginalImpact === null || marginalImpact >= 0.08)
    return isStrongRare
      ? {
          status: 'keep',
          note: translateAnalyzer('buildEvaluator.strongOffMeta'),
        }
      : {
          status: 'replace',
          note: translateAnalyzer('buildEvaluator.rareItem', { pct: pickRatePct }),
        }
  }

  if (metaWinRate !== null && metaWinRate < 47.5) {
    return {
      status: 'replace',
      note: translateAnalyzer('buildEvaluator.weakWr', { wr: metaWinRate }),
    }
  }
  return {
    status: 'replace',
    note: translateAnalyzer('buildEvaluator.replaceCoreOrCounter'),
  }
}

function classifyActualItemVerdict(params: {
  item: CatalogItem
  inRecommended: boolean
  upgradeTargetName: string | null
  counterDrive: number
  marginalImpact: number | null
  pickRatePct: number | null
  metaWinRate: number | null
  durationS: number
  netWorth: number
  offMetaArchetype?: OffMetaArchetype | null
}): { status: ActualBuildItem['status'], note: string } {
  const {
    item,
    inRecommended,
    upgradeTargetName,
    counterDrive,
    marginalImpact,
    pickRatePct,
    metaWinRate,
    durationS,
    netWorth,
    offMetaArchetype = null,
  } = params

  if (inRecommended) {
    return {
      status: 'keep',
      note: translateAnalyzer('buildEvaluator.goodChoice'),
    }
  }
  if (upgradeTargetName) {
    return {
      status: 'replace',
      note: translateAnalyzer('buildEvaluator.shouldUpgrade', { target: upgradeTargetName }),
    }
  }
  if (counterDrive >= 0.48 && (marginalImpact === null || marginalImpact >= 0.15)) {
    return {
      status: 'keep',
      note: translateAnalyzer('buildEvaluator.situationalCounter'),
    }
  }
  if (item.tier === 1 && durationS >= 1800 && netWorth >= 34000) {
    return {
      status: 'replace',
      note: translateAnalyzer('buildEvaluator.t1InLate'),
    }
  }
  if (marginalImpact !== null && marginalImpact < -0.1) {
    return {
      status: 'replace',
      note: translateAnalyzer('buildEvaluator.weakenedSynergy'),
    }
  }
  return resolveFallbackItemVerdict({
    item,
    marginalImpact,
    pickRatePct,
    metaWinRate,
    offMetaArchetype,
  })
}

function collectRecommendedUpgradeTargets(
  selectedIds: Set<number>,
  upgradeGraph: UpgradeGraph,
  itemsById: Record<number, CatalogItem>,
): Map<number, string> {
  const result = new Map<number, string>()
  for (const recId of selectedIds) {
    const targetName = itemsById[recId]?.name
    const ancestors = upgradeGraph.ancestorsById.get(recId)
    if (!ancestors || !targetName)
      continue
    for (const ancId of ancestors) {
      if (!result.has(ancId))
        result.set(ancId, targetName)
    }
  }
  return result
}

export function evaluateActualBuild(params: {
  targetPlayerItems: NormalizedMatch['players'][number]['items']
  catalog: DeadlockCatalog
  baseMap: Map<number, ItemStatEntry>
  baselineSampleMatches: number
  selectedIds: Set<number>
  upgradeGraph: UpgradeGraph
  threatIntensity: Float64Array
  actualLooImpacts: Map<number, number>
  actualBuyTimeMap?: Map<number, number>
  maxAllowedTier?: number
  durationS: number
  netWorth: number
  offMetaArchetype?: OffMetaArchetype | null
}): ActualBuildItem<CatalogItem>[] {
  const {
    targetPlayerItems,
    catalog,
    baseMap,
    baselineSampleMatches,
    selectedIds,
    upgradeGraph,
    threatIntensity,
    actualLooImpacts,
    actualBuyTimeMap,
    maxAllowedTier = 4,
    durationS,
    netWorth,
    offMetaArchetype = null,
  } = params

  const recommendedUpgradeTargets = collectRecommendedUpgradeTargets(selectedIds, upgradeGraph, catalog.items)

  const actualBuild: ActualBuildItem<CatalogItem>[] = []
  const seen = new Set<number>()
  const sorted = [...targetPlayerItems].sort((a, b) => a.gameTimeS - b.gameTimeS)

  for (const entry of sorted) {
    if (entry.soldTimeS !== 0 || seen.has(entry.itemId))
      continue
    const item = catalog.items[entry.itemId]
    if (!isStandardShopItem(item, maxAllowedTier))
      continue
    seen.add(entry.itemId)

    const bs = baseMap.get(item.id)
    const metaWinRate = bs && bs.matches > 0
      ? Number(((bs.wins / bs.matches) * 100).toFixed(1))
      : null
    const pickRatePct = bs && baselineSampleMatches > 0
      ? Number(clamp((bs.matches / baselineSampleMatches) * 100, 0, 100).toFixed(1))
      : null

    const inRecommended = selectedIds.has(item.id)
    const upgradeTargetName = recommendedUpgradeTargets.get(item.id) ?? null
    const marginalImpact = actualLooImpacts.get(item.id) ?? null
    const counterDrive = getWeightedCounterTags(item).reduce(
      (max, w) => Math.max(max, w.weight * threatIntensity[COUNTER_INDEX[w.tag]]!),
      0,
    )
    // Preserve original purchase timestamp for Broker-corrupted items (avoid false "late buy" warnings)
    const boughtAtS = actualBuyTimeMap?.get(item.id) ?? entry.gameTimeS
    const stage = classifyStageByTierOrTime(item.tier, boughtAtS, durationS)
    const { status, note } = classifyActualItemVerdict({
      item,
      inRecommended,
      upgradeTargetName,
      counterDrive,
      marginalImpact,
      pickRatePct,
      metaWinRate,
      durationS,
      netWorth,
      offMetaArchetype,
    })

    actualBuild.push({
      item,
      boughtAtS,
      soldAtS: null,
      stage,
      status,
      isCorrupted: Boolean(entry.isCorrupted),
      metaWinRate,
      pickRatePct,
      marginalImpact,
      note,
    })
  }

  return actualBuild
}

function computeInvestmentEfficiency(investments: InvestmentComparisonSummary): number {
  const rawActualTotal
    = investments.actual.weapon.souls
      + investments.actual.vitality.souls
      + investments.actual.spirit.souls
  if (rawActualTotal <= 0)
    return 0
  const actualTotal = rawActualTotal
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

function resolveCoverageThreatIntensity(
  key: CounterThreatKey,
  baseIntensity: number,
  preMitigation?: DamageSplitBreakdown,
): number {
  if (!preMitigation || preMitigation.total <= 0)
    return baseIntensity
  if (key === 'bullet_defense')
    return Math.max(baseIntensity, clamp((preMitigation.bulletPct - 32) / 30, 0, 1))
  if (key === 'spirit_defense')
    return Math.max(baseIntensity, clamp((preMitigation.spiritPct - 32) / 30, 0, 1))
  return baseIntensity
}

function computeThreatCoverageRatio(
  actualBuild: ActualBuildItem<CatalogItem>[],
  threatIntensity: Float64Array,
  preMitigation?: DamageSplitBreakdown,
): number {
  let activeThreats = 0
  let coveredThreats = 0
  for (let t = 0; t < COUNTER_KEYS.length; t++) {
    const key = COUNTER_KEYS[t]!
    if (resolveCoverageThreatIntensity(key, threatIntensity[t]!, preMitigation) < 0.55)
      continue
    activeThreats += 1
    if (actualBuild.some(a => getItemTags(a.item).includes(key)))
      coveredThreats += 1
  }
  return activeThreats > 0
    ? coveredThreats / activeThreats
    : 1
}

export function computeBuildEfficiency(params: {
  actualBuild: ActualBuildItem<CatalogItem>[]
  recommendedBuild: RecommendedItem[]
  actualOwnedIds: number[]
  recommendedIds: number[]
  investments: InvestmentComparisonSummary
  threatIntensity: Float64Array
  preMitigation?: DamageSplitBreakdown
  optResult: ReturnType<typeof runBuildOptimizer>
}): BuildEfficiencyBreakdown {
  const {
    actualBuild,
    recommendedBuild,
    actualOwnedIds,
    recommendedIds,
    investments,
    threatIntensity,
    preMitigation,
    optResult,
  } = params

  const recIds = new Set(recommendedIds)
  const exactOverlap = actualBuild.filter(a => recIds.has(a.item.id) || a.status === 'keep').length
  const slotOverlapRatio = recommendedBuild.length > 0
    ? clamp(exactOverlap / recommendedBuild.length, 0, 1)
    : 0

  const investEfficiency = computeInvestmentEfficiency(investments)
  const threatCoverage = computeThreatCoverageRatio(actualBuild, threatIntensity, preMitigation)

  const recScore = optResult.bestScore
  const actualScore = actualOwnedIds.length > 0
    ? optResult.scoreItemSubset(actualOwnedIds)
    : Number.NEGATIVE_INFINITY
  const baselineFloor = Math.min(0, recScore - Math.max(4, Math.abs(recScore) * 0.85))
  const utilityRatio = recommendedIds.length > 0 && actualOwnedIds.length > 0 && recScore > baselineFloor
    ? clamp((actualScore - baselineFloor) / (recScore - baselineFloor), 0, 1)
    : actualOwnedIds.length > 0
      ? slotOverlapRatio
      : 0

  const actualEhp = optResult.computeSubsetEhp(actualOwnedIds)
  const recommendedEhp = optResult.computeSubsetEhp(recommendedIds)
  const ehpRatio = recommendedEhp > 0
    ? clamp(actualEhp / recommendedEhp, 0, 1.05)
    : 1

  const composite
    = utilityRatio * 0.42
      + investEfficiency * 0.2
      + threatCoverage * 0.2
      + Math.min(1, ehpRatio) * 0.1
      + slotOverlapRatio * 0.08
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
