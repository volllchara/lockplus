import type {
  ActualBuildItem,
  BuildEfficiencyBreakdown,
  CatalogHero,
  CatalogItem,
  DeadlockCatalog,
  InvestmentComparisonSummary,
  ItemStatEntry,
  MatchPlayer,
  NormalizedMatch,
  RecommendedItem,
} from '../types/deadlock'
import type { runBuildOptimizer } from './optimizer'
import type { UpgradeGraph } from './upgrade-chains'
import {
  FALLBACK_HERO_BASE_HP,
  FALLBACK_HERO_HP_PER_LEVEL,
} from '../constants/analysis-thresholds'
import { clamp } from '../utils/math'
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
  actualVitalityBonusPct: number,
): number {
  const fallback = Math.round(
    (playerHero.kit?.baseMaxHealth ?? FALLBACK_HERO_BASE_HP)
    + targetPlayer.level * FALLBACK_HERO_HP_PER_LEVEL,
  )
  const observedMaxHp = targetPlayer.totals.maxHealth
  if (!observedMaxHp || observedMaxHp <= 0)
    return fallback

  let itemBonusHp = 0
  let itemBaseHpPct = 0
  for (const item of actualOwnedItems) {
    if (!item.stats)
      continue
    itemBonusHp += item.stats.bonusHealth
    itemBaseHpPct += item.stats.bonusBaseHealthPct
  }

  const multiplier = Math.max(1, 1 + (itemBaseHpPct + actualVitalityBonusPct) / 100)
  const inferred = Math.round((observedMaxHp - itemBonusHp) / multiplier)
  return clamp(inferred, 400, observedMaxHp)
}

function classifyActualItemVerdict(params: {
  item: CatalogItem
  inRecommended: boolean
  isComponentOfRecommended: boolean
  counterDrive: number
  marginalImpact: number | null
  pickRatePct: number | null
  metaWinRate: number | null
  durationS: number
  netWorth: number
}): { status: ActualBuildItem['status'], note: string } {
  const {
    item,
    inRecommended,
    isComponentOfRecommended,
    counterDrive,
    marginalImpact,
    pickRatePct,
    metaWinRate,
    durationS,
    netWorth,
  } = params

  if (inRecommended)
    return { status: 'keep', note: 'Хороший выбор под этот матч' }
  if (isComponentOfRecommended)
    return { status: 'replace', note: 'Стоило догрейдить до старшего тира' }
  if (counterDrive >= 0.48 && (marginalImpact === null || marginalImpact >= 0.15))
    return { status: 'keep', note: 'Оправданный ситуативный контр-слот' }
  if (item.tier === 1 && durationS >= 1800 && netWorth >= 34000)
    return { status: 'replace', note: 'T1 слот остался до лейта' }
  if (marginalImpact !== null && marginalImpact < -0.1)
    return { status: 'replace', note: 'Ослаблял синергию и баланс билда' }
  if (pickRatePct !== null && pickRatePct < 4)
    return { status: 'replace', note: `Редкий предмет на герое (${pickRatePct}% пик)` }
  if (metaWinRate !== null && metaWinRate < 47.5)
    return { status: 'replace', note: `Слабый винрейт (${metaWinRate}%)` }
  return { status: 'replace', note: 'Лучше заменить на кор или контр' }
}

function collectRecommendedAncestors(
  selectedIds: Set<number>,
  upgradeGraph: UpgradeGraph,
): Set<number> {
  const result = new Set<number>()
  for (const recId of selectedIds) {
    const ancestors = upgradeGraph.ancestorsById.get(recId)
    if (!ancestors)
      continue
    for (const ancId of ancestors)
      result.add(ancId)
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
  durationS: number
  netWorth: number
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
    durationS,
    netWorth,
  } = params

  const recommendedAncestorIds = collectRecommendedAncestors(selectedIds, upgradeGraph)

  const actualBuild: ActualBuildItem<CatalogItem>[] = []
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
    const metaWinRate = bs && bs.matches > 0
      ? Number(((bs.wins / bs.matches) * 100).toFixed(1))
      : null
    const pickRatePct = bs && baselineSampleMatches > 0
      ? Number(clamp((bs.matches / baselineSampleMatches) * 100, 0, 100).toFixed(1))
      : null

    const inRecommended = selectedIds.has(item.id)
    const isComponentOfRecommended = recommendedAncestorIds.has(item.id)
    const marginalImpact = actualLooImpacts.get(item.id) ?? null
    const counterDrive = getWeightedCounterTags(item).reduce(
      (max, w) => Math.max(max, w.weight * threatIntensity[COUNTER_INDEX[w.tag]]!),
      0,
    )
    const stage = classifyStageByTierOrTime(item.tier, entry.gameTimeS, durationS)
    const { status, note } = classifyActualItemVerdict({
      item,
      inRecommended,
      isComponentOfRecommended,
      counterDrive,
      marginalImpact,
      pickRatePct,
      metaWinRate,
      durationS,
      netWorth,
    })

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
  actualBuild: ActualBuildItem<CatalogItem>[],
  threatIntensity: Float64Array,
): number {
  let activeThreats = 0
  let coveredThreats = 0
  for (let t = 0; t < COUNTER_KEYS.length; t++) {
    if (threatIntensity[t]! < 0.55)
      continue
    activeThreats += 1
    const key = COUNTER_KEYS[t]!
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
  const exactOverlap = actualBuild.filter(a => recIds.has(a.item.id) || a.status === 'keep').length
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
