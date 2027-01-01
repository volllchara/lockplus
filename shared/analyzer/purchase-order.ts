import type {
  CatalogItem,
  DeadlockCatalog,
  ItemFlowData,
  ItemStatEntry,
  PurchaseStep,
  PurchaseStepAction,
  PurchaseStepStage,
  RecommendedItem,
  SlotRole,
  ThreatProfile,
} from '../types/deadlock'
import type { UpgradeGraph } from './upgrade-chains'
import { translateAnalyzer } from '../i18n'
import { isStandardShopItem } from './item-eligibility'
import { getItemTags, getWeightedCounterTags } from './item-tags'

interface BuildPurchaseOrderParams {
  recommendedBuild: RecommendedItem<CatalogItem>[]
  catalog: DeadlockCatalog
  upgradeGraph: UpgradeGraph
  flowData: ItemFlowData | null | undefined
  baselineStats: Map<number, ItemStatEntry>
  laneStats: Map<number, ItemStatEntry>
  threatProfile: ThreatProfile
  actualBuyTimeMap: Map<number, number>
  budget: number
  targetSlots: number
  isBrawlMode?: boolean
  walkerUnlockTimes?: number[]
}

interface DraftStep {
  item: CatalogItem
  action: PurchaseStepAction
  role: SlotRole
  prereqItems: CatalogItem[]
  upgradesInto: string | null
  timingRank: number
  laneUrgency: number
  reason: string
}

interface FlowTimingIndex {
  flowTimingById: Map<number, number>
  col0MatchesById: Map<number, number>
  edgeWeight: Map<string, number>
}

function classifyStepStage(
  item: CatalogItem,
  action: PurchaseStepAction,
  cumulativeSouls: number,
): PurchaseStepStage {
  if (action === 'temporary' || (item.tier === 1 && cumulativeSouls <= 6400))
    return 'lane'
  if (item.tier <= 2 && cumulativeSouls <= 14400)
    return 'early_mid'
  if (item.tier <= 3 && cumulativeSouls <= 28800)
    return 'mid'
  return 'late'
}

/**
 * Recursively collects all direct & nested prerequisite links (`item -> child`)
 * from `upgradeGraph.directComponentsById`.
 */
function collectComponentChain(
  finalItem: CatalogItem,
  upgradeGraph: UpgradeGraph,
  visited = new Set<number>(),
): Array<{ item: CatalogItem, child: CatalogItem }> {
  if (visited.has(finalItem.id))
    return []
  visited.add(finalItem.id)

  const direct = upgradeGraph.directComponentsById.get(finalItem.id) ?? []
  if (direct.length === 0)
    return []

  const pairs: Array<{ item: CatalogItem, child: CatalogItem }> = []
  for (const comp of direct) {
    if (!isStandardShopItem(comp, 4) || comp.cost >= finalItem.cost)
      continue
    pairs.push(...collectComponentChain(comp, upgradeGraph, visited))
    pairs.push({ item: comp, child: finalItem })
  }
  return pairs
}

function scoreLaneBridgeItem(
  item: CatalogItem,
  threat: ThreatProfile,
  laneStat: ItemStatEntry | undefined,
  earlyNodeMatches: number,
  col0Reached: number,
): { score: number, reason: string } {
  const weighted = getWeightedCounterTags(item)
  const tags = getItemTags(item, undefined, weighted)
  const lt = threat.context.laneThreat

  let contextBonus = 0
  let reason = translateAnalyzer('purchaseOrder.tempDefault')

  if (lt.hasHighSustain && tags.includes('anti_heal')) {
    contextBonus += 0.9
    reason = translateAnalyzer('purchaseOrder.tempAntiHeal')
  }
  else if (lt.spiritPct >= 52 && tags.includes('spirit_defense')) {
    contextBonus += 0.75
    reason = translateAnalyzer('purchaseOrder.tempSpiritDef', { pct: lt.spiritPct })
  }
  else if (lt.bulletPct >= 52 && tags.includes('bullet_defense')) {
    contextBonus += 0.75
    reason = translateAnalyzer('purchaseOrder.tempBulletDef', { pct: lt.bulletPct })
  }
  else if (lt.meleePct >= 20 && tags.includes('melee_defense')) {
    contextBonus += 0.8
    reason = translateAnalyzer('purchaseOrder.tempMeleeDef')
  }
  else if (tags.includes('sustain_source')) {
    contextBonus += 0.45
    reason = translateAnalyzer('purchaseOrder.tempSustain')
  }
  else if (weighted.length > 0 && lt.hasHighCc && tags.includes('anti_cc')) {
    contextBonus += 0.7
    reason = translateAnalyzer('purchaseOrder.tempAntiCc')
  }

  const pickScore = col0Reached > 0
    ? Math.min(1, (earlyNodeMatches / col0Reached) * 2.5)
    : 0.2
  const laneBonus = laneStat && laneStat.matches >= 15
    ? Math.max(-0.2, Math.min(0.4, (laneStat.wins / laneStat.matches - 0.5) * 4))
    : 0

  return { score: pickScore + contextBonus + laneBonus, reason }
}

function indexFlowTimings(flowData: ItemFlowData | null | undefined): FlowTimingIndex {
  const flowTimingById = new Map<number, number>()
  const col0MatchesById = new Map<number, number>()
  const edgeWeight = new Map<string, number>()

  if (!flowData)
    return { flowTimingById, col0MatchesById, edgeWeight }

  for (const node of flowData.nodes) {
    const prev = flowTimingById.get(node.itemId)
    if (node.avgNetWorthAtBuy > 0 && (prev === undefined || node.avgNetWorthAtBuy < prev))
      flowTimingById.set(node.itemId, node.avgNetWorthAtBuy)
    if (node.column === 0)
      col0MatchesById.set(node.itemId, (col0MatchesById.get(node.itemId) ?? 0) + node.matches)
  }

  const outgoingTotal = new Map<number, number>()
  for (const edge of flowData.edges ?? []) {
    if (edge.matches > 0)
      outgoingTotal.set(edge.fromItemId, (outgoingTotal.get(edge.fromItemId) ?? 0) + edge.matches)
  }

  for (const edge of flowData.edges ?? []) {
    if (edge.matches <= 0)
      continue
    const key = `${edge.fromItemId}->${edge.toItemId}`
    const totalOut = Math.max(1, outgoingTotal.get(edge.fromItemId) ?? edge.matches)
    const transitionProb = edge.matches / totalOut
    const wrFactor = 0.5 + edge.wins / edge.matches
    edgeWeight.set(key, (edgeWeight.get(key) ?? 0) + transitionProb * wrFactor)
  }

  return { flowTimingById, col0MatchesById, edgeWeight }
}

function estimateTiming(
  item: CatalogItem,
  avgBuyTimeS: number | null,
  flowTimingById: Map<number, number>,
): number {
  const flowNw = flowTimingById.get(item.id)
  if (flowNw !== undefined && flowNw > 0)
    return flowNw
  if (avgBuyTimeS !== null && avgBuyTimeS > 0)
    return avgBuyTimeS * 22
  return item.tier * 6500 + item.cost
}

function isUrgentLaneCounter(rec: RecommendedItem, threat: ThreatProfile): boolean {
  if (rec.role !== 'counter' || rec.item.tier > 2)
    return false
  const lt = threat.context.laneThreat
  return (lt.hasHighSustain && rec.tags.includes('anti_heal'))
    || (lt.spiritPct >= 52 && rec.tags.includes('spirit_defense'))
    || (lt.bulletPct >= 52 && rec.tags.includes('bullet_defense'))
}

function addPrereqLink(map: Map<number, CatalogItem[]>, childId: number, comp: CatalogItem): void {
  const list = map.get(childId) ?? []
  if (!list.some(c => c.id === comp.id))
    list.push(comp)
  map.set(childId, list)
}

function registerComponentDrafts(params: {
  chain: Array<{ item: CatalogItem, child: CatalogItem }>
  role: SlotRole
  draftById: Map<number, DraftStep>
  prereqsOf: Map<number, CatalogItem[]>
  finalIds: Set<number>
  baselineStats: Map<number, ItemStatEntry>
  flowTimingById: Map<number, number>
}): void {
  const { chain, role, draftById, prereqsOf, finalIds, baselineStats, flowTimingById } = params
  for (const link of chain) {
    addPrereqLink(prereqsOf, link.child.id, link.item)
    if (draftById.has(link.item.id) || finalIds.has(link.item.id))
      continue
    const bs = baselineStats.get(link.item.id)
    draftById.set(link.item.id, {
      item: link.item,
      action: 'buy',
      role,
      prereqItems: [],
      upgradesInto: link.child.name,
      timingRank: estimateTiming(link.item, bs?.avgBuyTimeS ?? null, flowTimingById) - 1500,
      laneUrgency: link.item.tier === 1
        ? 1
        : 0,
      reason: translateAnalyzer('purchaseOrder.bridgeReason', {
        cost: link.item.cost,
        target: link.child.name,
      }),
    })
  }
}

function linkChainedPrerequisites(
  draftById: Map<number, DraftStep>,
  prereqsOf: Map<number, CatalogItem[]>,
): void {
  for (const [childId, prereqs] of prereqsOf) {
    const childDraft = draftById.get(childId)
    if (!childDraft || childDraft.prereqItems.length > 0)
      continue
    const existing = prereqs.filter(p => draftById.has(p.id))
    if (existing.length > 0) {
      childDraft.prereqItems = existing
      childDraft.action = 'upgrade'
    }
  }
}

function formatFinalStepReason(rec: RecommendedItem, directPrereqs: CatalogItem[]): string {
  if (directPrereqs.length === 0)
    return rec.reasons[0] ?? translateAnalyzer('purchaseOrder.coreFallback')
  const names = directPrereqs.map(p => p.name).join(' + ')
  const suffix = rec.reasons[0]
    ? ` · ${rec.reasons[0]}`
    : ''
  return translateAnalyzer('purchaseOrder.upgradeFrom', { names, suffix })
}

function buildRecommendedDrafts(params: {
  recommendedBuild: RecommendedItem<CatalogItem>[]
  upgradeGraph: UpgradeGraph
  baselineStats: Map<number, ItemStatEntry>
  threatProfile: ThreatProfile
  flowTimingById: Map<number, number>
}): Map<number, DraftStep> {
  const { recommendedBuild, upgradeGraph, baselineStats, threatProfile, flowTimingById } = params
  const draftById = new Map<number, DraftStep>()
  const prereqsOf = new Map<number, CatalogItem[]>()
  const finalIds = new Set(recommendedBuild.map(r => r.item.id))

  for (const rec of recommendedBuild) {
    registerComponentDrafts({
      chain: collectComponentChain(rec.item, upgradeGraph),
      role: rec.role,
      draftById,
      prereqsOf,
      finalIds,
      baselineStats,
      flowTimingById,
    })

    const directPrereqs = prereqsOf.get(rec.item.id) ?? []
    draftById.set(rec.item.id, {
      item: rec.item,
      action: directPrereqs.length > 0
        ? 'upgrade'
        : 'buy',
      role: rec.role,
      prereqItems: directPrereqs,
      upgradesInto: null,
      timingRank: estimateTiming(rec.item, rec.avgBuyTimeS, flowTimingById),
      laneUrgency: isUrgentLaneCounter(rec, threatProfile)
        ? 1
        : 0,
      reason: formatFinalStepReason(rec, directPrereqs),
    })
  }

  linkChainedPrerequisites(draftById, prereqsOf)
  return draftById
}

function collectFinalChainIds(finalIds: Set<number>, upgradeGraph: UpgradeGraph): Set<number> {
  const result = new Set<number>(finalIds)
  for (const fid of finalIds) {
    const ancestors = upgradeGraph.ancestorsById.get(fid)
    if (!ancestors)
      continue
    for (const ancId of ancestors)
      result.add(ancId)
  }
  return result
}

function isEligibleTempBridgeItem(
  item: CatalogItem,
  draftById: Map<number, DraftStep>,
  finalIds: Set<number>,
  finalChainIds: Set<number>,
  upgradeGraph: UpgradeGraph,
  activeSlotsFull: boolean,
): boolean {
  if (!isStandardShopItem(item, 1) || item.cost > 1000)
    return false
  if (activeSlotsFull && item.isActive)
    return false
  if (draftById.has(item.id) || finalChainIds.has(item.id))
    return false
  const itemAncestors = upgradeGraph.ancestorsById.get(item.id)
  return !(itemAncestors && [...finalIds].some(fid => itemAncestors.has(fid)))
}

function collectTempBridgeCandidates(params: {
  draftById: Map<number, DraftStep>
  finalIds: Set<number>
  finalChainIds: Set<number>
  catalog: DeadlockCatalog
  upgradeGraph: UpgradeGraph
  col0Reached: number
  col0MatchesById: Map<number, number>
  baselineStats: Map<number, ItemStatEntry>
  laneStats: Map<number, ItemStatEntry>
  threatProfile: ThreatProfile
  activeSlotsFull: boolean
}): Array<{ item: CatalogItem, score: number, reason: string }> {
  const {
    draftById,
    finalIds,
    finalChainIds,
    catalog,
    upgradeGraph,
    col0Reached,
    col0MatchesById,
    baselineStats,
    laneStats,
    threatProfile,
    activeSlotsFull,
  } = params
  const tempCandidates: Array<{ item: CatalogItem, score: number, reason: string }> = []

  for (const item of Object.values(catalog.items)) {
    if (!isEligibleTempBridgeItem(item, draftById, finalIds, finalChainIds, upgradeGraph, activeSlotsFull))
      continue
    const earlyMatches = col0Reached > 0
      ? (col0MatchesById.get(item.id) ?? 0)
      : (baselineStats.get(item.id)?.matches ?? 0)
    if (col0Reached > 0 && earlyMatches === 0 && !laneStats.has(item.id))
      continue

    const scored = scoreLaneBridgeItem(item, threatProfile, laneStats.get(item.id), earlyMatches, col0Reached)
    tempCandidates.push({ item, score: scored.score, reason: scored.reason })
  }

  return tempCandidates.sort((a, b) => b.score - a.score)
}

function appendTemporaryLaneBridgeItems(params: {
  draftById: Map<number, DraftStep>
  finalIds: Set<number>
  catalog: DeadlockCatalog
  upgradeGraph: UpgradeGraph
  flowData: ItemFlowData | null | undefined
  col0MatchesById: Map<number, number>
  baselineStats: Map<number, ItemStatEntry>
  laneStats: Map<number, ItemStatEntry>
  threatProfile: ThreatProfile
  budget: number
}): void {
  const {
    draftById,
    finalIds,
    catalog,
    upgradeGraph,
    flowData,
    col0MatchesById,
    baselineStats,
    laneStats,
    threatProfile,
    budget,
  } = params

  const existingT1Count = [
    ...draftById.values(),
  ].filter(d => d.item.tier === 1).length
  const neededTempT1 = budget >= 16000
    ? Math.max(0, Math.min(2, 3 - existingT1Count))
    : 0
  if (neededTempT1 === 0)
    return

  const finalChainIds = collectFinalChainIds(finalIds, upgradeGraph)
  let currentActiveCount = [
    ...draftById.values(),
  ].filter(d => d.item.isActive).length
  const tempCandidates = collectTempBridgeCandidates({
    draftById,
    finalIds,
    finalChainIds,
    catalog,
    upgradeGraph,
    col0Reached: flowData?.reachedPerColumn[0] ?? 0,
    col0MatchesById,
    baselineStats,
    laneStats,
    threatProfile,
    activeSlotsFull: currentActiveCount >= 4,
  })

  let added = 0
  for (const cand of tempCandidates) {
    if (added >= neededTempT1)
      break
    if (cand.item.isActive && currentActiveCount >= 4)
      continue
    draftById.set(cand.item.id, {
      item: cand.item,
      action: 'temporary',
      role: 'core',
      prereqItems: [],
      upgradesInto: null,
      timingRank: 1200 + cand.item.cost,
      laneUrgency: 1,
      reason: cand.reason,
    })
    if (cand.item.isActive)
      currentActiveCount += 1
    added += 1
  }
}

function compareReadyDrafts(
  a: DraftStep,
  b: DraftStep,
  lastPickedId: number | null,
  edgeWeight: Map<string, number>,
  boughtT1Count: number,
): number {
  const isLanePriority = (d: DraftStep): boolean =>
    d.action === 'temporary'
    || d.item.tier <= 1
    || (boughtT1Count >= 2 && d.laneUrgency > 0 && d.item.tier === 2)

  const aLane = isLanePriority(a)
  const bLane = isLanePriority(b)
  if (aLane && !bLane)
    return -1
  if (bLane && !aLane)
    return 1

  const edgeA = lastPickedId !== null
    ? (edgeWeight.get(`${lastPickedId}->${a.item.id}`) ?? 0)
    : 0
  const edgeB = lastPickedId !== null
    ? (edgeWeight.get(`${lastPickedId}->${b.item.id}`) ?? 0)
    : 0
  const scoreA = a.timingRank - a.laneUrgency * 2500 - Math.min(2800, edgeA * 2200)
  const scoreB = b.timingRank - b.laneUrgency * 2500 - Math.min(2800, edgeB * 2200)
  return scoreA - scoreB || a.item.cost - b.item.cost
}

function sortDraftsTopologically(
  draftById: Map<number, DraftStep>,
  edgeWeight: Map<string, number>,
): DraftStep[] {
  const remaining = new Map<number, DraftStep>(draftById)
  const completed = new Set<number>()
  const ordered: DraftStep[] = []
  let lastPickedId: number | null = null
  let boughtT1Count = 0

  while (remaining.size > 0) {
    const ready: DraftStep[] = []
    for (const draft of remaining.values()) {
      const allPrereqsDone = draft.prereqItems.every(req => completed.has(req.id) || !draftById.has(req.id))
      if (allPrereqsDone)
        ready.push(draft)
    }

    if (ready.length === 0)
      ready.push(...remaining.values())

    ready.sort((a, b) => compareReadyDrafts(a, b, lastPickedId, edgeWeight, boughtT1Count))
    const next = ready[0]!
    ordered.push(next)
    completed.add(next.item.id)
    remaining.delete(next.item.id)
    if (next.item.tier <= 1)
      boughtT1Count += 1
    lastPickedId = next.item.id
  }

  return ordered
}

interface SlotTracker {
  activeSlotCount: number
  tempQueue: CatalogItem[]
  availablePrereqIds: Set<number>
}

function resolveCurrentSlotLimit(
  targetSlots: number,
  cumulativeSouls: number,
  walkerUnlockSouls: number[],
): number {
  if (walkerUnlockSouls.length === 0)
    return targetSlots
  const unlocked = walkerUnlockSouls.filter(s => cumulativeSouls >= s).length
  return Math.min(targetSlots, Math.max(9, Math.min(targetSlots, 9) + unlocked))
}

function advanceSlotTracker(
  draft: DraftStep,
  consumedPrereqs: CatalogItem[],
  tracker: SlotTracker,
  slotLimit: number,
): CatalogItem | null {
  if (draft.action === 'upgrade' && consumedPrereqs.length > 0) {
    for (const p of consumedPrereqs)
      tracker.availablePrereqIds.delete(p.id)
    tracker.activeSlotCount = Math.max(1, tracker.activeSlotCount - Math.max(0, consumedPrereqs.length - 1))
    tracker.availablePrereqIds.add(draft.item.id)
    return null
  }
  let replacedTempItem: CatalogItem | null = null
  if (tracker.activeSlotCount >= slotLimit && tracker.tempQueue.length > 0)
    replacedTempItem = tracker.tempQueue.shift()!
  else
    tracker.activeSlotCount += 1

  if (draft.action === 'temporary')
    tracker.tempQueue.push(draft.item)
  tracker.availablePrereqIds.add(draft.item.id)
  return replacedTempItem
}

function computeIncrementalStepCost(draft: DraftStep, consumedPrereqs: CatalogItem[]): number {
  if (draft.action !== 'upgrade' || consumedPrereqs.length === 0)
    return draft.item.cost
  const prereqCostSum = consumedPrereqs.reduce((sum, p) => sum + p.cost, 0)
  return Math.max(0, draft.item.cost - prereqCostSum)
}

function materializePurchaseSteps(
  ordered: DraftStep[],
  actualBuyTimeMap: Map<number, number>,
  targetSlots: number,
  walkerUnlockTimes: number[] = [],
): PurchaseStep[] {
  const steps: PurchaseStep[] = []
  const stageOrder: PurchaseStepStage[] = ['lane', 'early_mid', 'mid', 'late']
  // Approximate team net worth milestone for each Walker unlock (~18 souls/sec individual pace)
  const walkerUnlockSouls = [...walkerUnlockTimes]
    .filter(t => t > 0)
    .sort((a, b) => a - b)
    .slice(0, 3)
    .map(t => Math.round(t * 18))

  const tracker: SlotTracker = {
    activeSlotCount: 0,
    tempQueue: [],
    availablePrereqIds: new Set(),
  }
  let cumulativeSouls = 0
  let maxStageIdx = 0

  for (let i = 0; i < ordered.length; i++) {
    const d = ordered[i]!
    const consumedPrereqs = d.action === 'upgrade'
      ? d.prereqItems.filter(p => tracker.availablePrereqIds.has(p.id))
      : []
    const effectiveAction: PurchaseStepAction = d.action === 'upgrade' && consumedPrereqs.length === 0
      ? 'buy'
      : d.action
    const incrementalCost = computeIncrementalStepCost(d, consumedPrereqs)
    const slotLimit = resolveCurrentSlotLimit(targetSlots, cumulativeSouls + incrementalCost, walkerUnlockSouls)
    const replacedTemp = advanceSlotTracker(d, consumedPrereqs, tracker, slotLimit)
    // Selling a temporary lane item refunds 50% of its cost in Deadlock
    const sellRefund = replacedTemp
      ? Math.round(replacedTemp.cost * 0.5)
      : 0

    cumulativeSouls = Math.max(0, cumulativeSouls + incrementalCost - sellRefund)
    const stageIdx = Math.max(maxStageIdx, stageOrder.indexOf(classifyStepStage(d.item, effectiveAction, cumulativeSouls)))
    maxStageIdx = stageIdx
    const boughtAtS = actualBuyTimeMap.get(d.item.id) ?? null

    steps.push({
      step: i + 1,
      item: d.item,
      stage: stageOrder[stageIdx]!,
      action: effectiveAction,
      role: d.role,
      incrementalCost,
      cumulativeSouls,
      upgradesFrom: effectiveAction === 'upgrade'
        ? (consumedPrereqs[0] ?? null)
        : null,
      upgradesInto: d.upgradesInto,
      replacesTempItem: replacedTemp?.name ?? null,
      wasBought: boughtAtS !== null,
      boughtAtS,
      reason: replacedTemp
        ? translateAnalyzer('purchaseOrder.replaceTemp', {
            reason: d.reason,
            temp: replacedTemp.name,
            refund: sellRefund,
          })
        : d.reason,
    })
  }

  return steps
}

/**
 * Synthesizes a step-by-step Deadlock purchase timeline starting from 800-soul lane items
 * up to final T4 upgrades, using `flowData.edges`, `UpgradeGraph`, and lane context.
 * Zero extra API calls.
 */
export function buildPurchaseOrder(params: BuildPurchaseOrderParams): PurchaseStep[] {
  const {
    recommendedBuild,
    catalog,
    upgradeGraph,
    flowData,
    baselineStats,
    laneStats,
    threatProfile,
    actualBuyTimeMap,
    budget,
    targetSlots,
    isBrawlMode = false,
    walkerUnlockTimes = [],
  } = params

  if (recommendedBuild.length === 0)
    return []

  const { flowTimingById, col0MatchesById, edgeWeight } = indexFlowTimings(flowData)
  const draftById = buildRecommendedDrafts({
    recommendedBuild,
    upgradeGraph,
    baselineStats,
    threatProfile,
    flowTimingById,
  })

  if (!isBrawlMode) {
    appendTemporaryLaneBridgeItems({
      draftById,
      finalIds: new Set(recommendedBuild.map(r => r.item.id)),
      catalog,
      upgradeGraph,
      flowData,
      col0MatchesById,
      baselineStats,
      laneStats,
      threatProfile,
      budget,
    })
  }

  const ordered = sortDraftsTopologically(draftById, edgeWeight)
  return materializePurchaseSteps(
    ordered,
    actualBuyTimeMap,
    targetSlots,
    isBrawlMode
      ? []
      : walkerUnlockTimes,
  )
}
