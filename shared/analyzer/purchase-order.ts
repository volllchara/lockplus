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
import { getItemTags, getWeightedCounterTags } from './item-tags'
import { areItemsInSameUpgradeChain } from './upgrade-chains'

interface BuildPurchaseOrderParams {
  recommendedBuild: RecommendedItem[]
  catalog: DeadlockCatalog
  upgradeGraph: UpgradeGraph
  flowData: ItemFlowData | null | undefined
  baselineStats: Map<number, ItemStatEntry>
  laneStats: Map<number, ItemStatEntry>
  threatProfile: ThreatProfile
  actualBuyTimeMap: Map<number, number>
  budget: number
  targetSlots: number
}

interface DraftStep {
  item: CatalogItem
  action: PurchaseStepAction
  role: SlotRole
  prereqItem: CatalogItem | null
  upgradesInto: string | null
  timingRank: number
  laneUrgency: number
  reason: string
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
 * Recursively collects the cheapest/primary linear prerequisite chain (T1 800 -> T2 -> ... -> finalItem)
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
    if (!comp.shopable || comp.cost <= 0 || comp.cost >= finalItem.cost)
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
  const tags = getItemTags(item)
  const weighted = getWeightedCounterTags(item)
  const lt = threat.context.laneThreat

  let contextBonus = 0
  let reason = 'Сильный 800-слот на старт линии (продать позже)'

  if (lt.hasHighSustain && tags.includes('anti_heal')) {
    contextBonus += 0.9
    reason = 'Ранний антихил против сустейна на линии'
  }
  else if (lt.spiritPct >= 52 && tags.includes('spirit_defense')) {
    contextBonus += 0.75
    reason = `Защита на линии против ${lt.spiritPct}% Spirit-хараса`
  }
  else if (lt.bulletPct >= 52 && tags.includes('bullet_defense')) {
    contextBonus += 0.75
    reason = `Защита на линии против ${lt.bulletPct}% Bullet-давления`
  }
  else if (lt.meleePct >= 20 && tags.includes('melee_defense')) {
    contextBonus += 0.8
    reason = 'Против агрессивного ближнего боя на линии'
  }
  else if (tags.includes('sustain_source')) {
    contextBonus += 0.45
    reason = 'Сустейн на линии в первые 8 минут (продать позже)'
  }
  else if (weighted.length > 0 && lt.hasHighCc && tags.includes('anti_cc')) {
    contextBonus += 0.7
    reason = 'Снижает контроль врагов на линии'
  }

  const pickScore = col0Reached > 0
    ? Math.min(1, (earlyNodeMatches / col0Reached) * 2.5)
    : 0.2
  const laneBonus
    = laneStat && laneStat.matches >= 15
      ? Math.max(-0.2, Math.min(0.4, (laneStat.wins / laneStat.matches - 0.5) * 4))
      : 0

  return { score: pickScore + contextBonus + laneBonus, reason }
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
  } = params

  if (recommendedBuild.length === 0)
    return []

  const draftById = new Map<number, DraftStep>()
  const prereqOf = new Map<number, number>() // itemId -> prerequisite itemId (must be bought before)
  const finalIds = new Set(recommendedBuild.map(r => r.item.id))

  // Index flow timing (avgNetWorthAtBuy) and transition weights from `flowData.edges`
  const flowTimingById = new Map<number, number>()
  const col0MatchesById = new Map<number, number>()
  const edgeWeight = new Map<string, number>()

  if (flowData) {
    for (const node of flowData.nodes) {
      const prev = flowTimingById.get(node.itemId)
      if (node.avgNetWorthAtBuy > 0 && (prev === undefined || node.avgNetWorthAtBuy < prev)) {
        flowTimingById.set(node.itemId, node.avgNetWorthAtBuy)
      }
      if (node.column === 0) {
        col0MatchesById.set(node.itemId, (col0MatchesById.get(node.itemId) ?? 0) + node.matches)
      }
    }
    for (const edge of flowData.edges ?? []) {
      const key = `${edge.fromItemId}->${edge.toItemId}`
      const wrFactor = edge.matches > 0
        ? 0.5 + edge.wins / edge.matches
        : 1
      edgeWeight.set(key, (edgeWeight.get(key) ?? 0) + edge.matches * wrFactor)
    }
  }

  function estimateTiming(item: CatalogItem, avgBuyTimeS: number | null): number {
    const flowNw = flowTimingById.get(item.id)
    if (flowNw !== undefined && flowNw > 0)
      return flowNw
    if (avgBuyTimeS !== null && avgBuyTimeS > 0)
      return avgBuyTimeS * 22
    return item.tier * 6500 + item.cost
  }

  // 1. Insert all final recommended items + expand their T1/T2 upgrade prerequisites
  for (const rec of recommendedBuild) {
    const chain = collectComponentChain(rec.item, upgradeGraph)
    let directPrereq: CatalogItem | null = null

    for (const link of chain) {
      if (link.child.id === rec.item.id) {
        directPrereq = link.item
      }
      if (!draftById.has(link.item.id) && !finalIds.has(link.item.id)) {
        const bs = baselineStats.get(link.item.id)
        draftById.set(link.item.id, {
          item: link.item,
          action: 'buy',
          role: rec.role,
          prereqItem: null,
          upgradesInto: rec.item.name,
          timingRank: estimateTiming(link.item, bs?.avgBuyTimeS ?? null) - 1500,
          laneUrgency: link.item.tier === 1
            ? 1
            : 0,
          reason: `Старт за ${link.item.cost} → апгрейд в ${rec.item.name}`,
        })
      }
      if (!prereqOf.has(link.child.id)) {
        prereqOf.set(link.child.id, link.item.id)
      }
    }

    const isLaneCounter
      = rec.role === 'counter'
        && rec.item.tier <= 2
        && ((threatProfile.context.laneThreat.hasHighSustain && rec.tags.includes('anti_heal'))
          || (threatProfile.context.laneThreat.spiritPct >= 52 && rec.tags.includes('spirit_defense'))
          || (threatProfile.context.laneThreat.bulletPct >= 52 && rec.tags.includes('bullet_defense')))

    draftById.set(rec.item.id, {
      item: rec.item,
      action: directPrereq ? 'upgrade' : 'buy',
      role: rec.role,
      prereqItem: directPrereq,
      upgradesInto: null,
      timingRank: estimateTiming(rec.item, rec.avgBuyTimeS),
      laneUrgency: isLaneCounter ? 1 : 0,
      reason: directPrereq
        ? `Апгрейд из ${directPrereq.name}${rec.reasons[0]
          ? ` · ${rec.reasons[0]}`
          : ''}`
        : rec.reasons[0] ?? 'Ключевой слот билда',
    })
  }

  // Link chained prerequisites (e.g. T1 -> T2 -> T3) inside draftById
  for (const [childId, parentId] of prereqOf) {
    const childDraft = draftById.get(childId)
    const parentDraft = draftById.get(parentId)
    if (childDraft && parentDraft && !childDraft.prereqItem) {
      childDraft.prereqItem = parentDraft.item
      childDraft.action = 'upgrade'
    }
  }

  // 2. Ensure authentic 800-soul lane start: add up to 2 temporary T1 bridge items if fewer than 3 T1s exist
  const existingT1Count = [
    ...draftById.values(),
  ].filter(d => d.item.tier === 1).length
  const neededTempT1 = budget >= 16000
    ? Math.max(0, Math.min(2, 3 - existingT1Count))
    : 0

  if (neededTempT1 > 0) {
    const col0Reached = flowData?.reachedPerColumn[0] ?? 0
    const tempCandidates: Array<{ item: CatalogItem, score: number, reason: string }> = []

    for (const item of Object.values(catalog.items)) {
      if (!item.shopable || item.tier !== 1 || item.cost <= 0 || item.cost > 1000)
        continue
      if (draftById.has(item.id))
        continue
      const conflictsWithFinal = [...finalIds].some(fid =>
        areItemsInSameUpgradeChain(upgradeGraph, item.id, fid),
      )
      if (conflictsWithFinal)
        continue

      const earlyMatches = col0MatchesById.get(item.id) ?? baselineStats.get(item.id)?.matches ?? 0
      if (col0Reached > 0 && earlyMatches === 0 && !laneStats.has(item.id))
        continue

      const scored = scoreLaneBridgeItem(
        item,
        threatProfile,
        laneStats.get(item.id),
        earlyMatches,
        col0Reached,
      )
      tempCandidates.push({ item, score: scored.score, reason: scored.reason })
    }

    tempCandidates.sort((a, b) => b.score - a.score)
    for (const cand of tempCandidates.slice(0, neededTempT1)) {
      draftById.set(cand.item.id, {
        item: cand.item,
        action: 'temporary',
        role: 'core',
        prereqItem: null,
        upgradesInto: null,
        timingRank: 1200 + cand.item.cost,
        laneUrgency: 1,
        reason: cand.reason,
      })
    }
  }

  // 3. Topological priority ordering respecting `component -> upgrade` + `flowData.edges`
  const remaining = new Map<number, DraftStep>(draftById)
  const completed = new Set<number>()
  const ordered: DraftStep[] = []
  let lastPickedId: number | null = null

  while (remaining.size > 0) {
    const ready: DraftStep[] = []
    for (const draft of remaining.values()) {
      const reqId = draft.prereqItem?.id
      if (!reqId || completed.has(reqId) || !draftById.has(reqId)) {
        ready.push(draft)
      }
    }

    if (ready.length === 0) {
      // Safety fallback if any cycle existed in malformed data
      ready.push(...remaining.values())
    }

    ready.sort((a, b) => {
      // 1) Temporary T1 and T1 prerequisites come earliest (800-soul lane phase)
      const aLaneTier = a.action === 'temporary'
        ? 0
        : a.item.tier
      const bLaneTier = b.action === 'temporary'
        ? 0
        : b.item.tier
      if (aLaneTier <= 1 && bLaneTier > 1)
        return -1
      if (bLaneTier <= 1 && aLaneTier > 1)
        return 1

      // 2) Flow edge transition affinity from previous purchase
      const edgeA = lastPickedId !== null
        ? (edgeWeight.get(`${lastPickedId}->${a.item.id}`) ?? 0)
        : 0
      const edgeB = lastPickedId !== null
        ? (edgeWeight.get(`${lastPickedId}->${b.item.id}`) ?? 0)
        : 0
      const scoreA = a.timingRank - a.laneUrgency * 2500 - Math.min(3000, edgeA * 2)
      const scoreB = b.timingRank - b.laneUrgency * 2500 - Math.min(3000, edgeB * 2)

      return scoreA - scoreB || a.item.cost - b.item.cost
    })

    const next = ready[0]!
    ordered.push(next)
    completed.add(next.item.id)
    remaining.delete(next.item.id)
    lastPickedId = next.item.id
  }

  // 4. Compute cumulative souls, incremental upgrade cost, and temporary-slot replacement
  const steps: PurchaseStep[] = []
  let cumulativeSouls = 0
  let activeSlotCount = 0
  const tempQueue: CatalogItem[] = []

  const stageOrder: PurchaseStepStage[] = ['lane', 'early_mid', 'mid', 'late']
  let maxStageIdx = 0

  for (let i = 0; i < ordered.length; i++) {
    const d = ordered[i]!
    const incrementalCost
      = d.action === 'upgrade' && d.prereqItem
        ? Math.max(0, d.item.cost - d.prereqItem.cost)
        : d.item.cost

    let replacesTempItem: string | null = null
    if (d.action === 'upgrade') {
      // Upgrades replace their prerequisite in-place (0 extra inventory slots)
    }
    else {
      if (activeSlotCount >= targetSlots && tempQueue.length > 0) {
        const soldTemp = tempQueue.shift()!
        replacesTempItem = soldTemp.name
      }
      else {
        activeSlotCount += 1
      }
      if (d.action === 'temporary') {
        tempQueue.push(d.item)
      }
    }

    cumulativeSouls += incrementalCost
    const rawStage = classifyStepStage(d.item, d.action, cumulativeSouls)
    const rawStageIdx = stageOrder.indexOf(rawStage)
    // Keep stage progression monotonic so step numbers (#1..#N) never jump backwards between stage panels
    const stageIdx = Math.max(maxStageIdx, rawStageIdx)
    maxStageIdx = stageIdx
    const stage = stageOrder[stageIdx]!
    const boughtAtS = actualBuyTimeMap.get(d.item.id) ?? null

    steps.push({
      step: i + 1,
      item: d.item,
      stage,
      action: d.action,
      role: d.role,
      incrementalCost,
      cumulativeSouls,
      upgradesFrom: d.action === 'upgrade'
        ? d.prereqItem
        : null,
      upgradesInto: d.upgradesInto,
      replacesTempItem,
      wasBought: boughtAtS !== null,
      boughtAtS,
      reason: replacesTempItem
        ? `${d.reason} (вместо ${replacesTempItem})`
        : d.reason,
    })
  }

  return steps
}
