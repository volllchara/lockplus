import type {
  ActualBuildItem,
  BuildInsight,
  BuildStage,
  CatalogHero,
  CatalogItem,
  CounterThreatKey,
  DeadlockCatalog,
  InvestmentComparisonSummary,
  ItemFlowData,
  ItemPairStat,
  ItemSlotType,
  ItemStatEntry,
  MatchBuildAnalysis,
  NormalizedMatch,
  RecommendedItem,
  SlotRole,
  TacticalTag,
  ThreatProfile,
} from '../types/deadlock'
import {
  DEFAULT_HERO_COST_BONUSES,
  evaluateInvestmentBonus,
  getCostBonusCurve,
  INVESTMENT_SPIKE_4800,
  summarizeBuildInvestments,
} from './investments'
import { getItemTags, getWeightedCounterTags } from './item-tags'
import { DEFAULT_FALLBACK_MIN_BADGE, resolveBadgeInfo } from './ranks'
import { buildThreatProfile, getFinalOwnedItemIds } from './threat-profile'
import { buildUpgradeGraph, type UpgradeGraph } from './upgrade-chains'

const MAX_BUILD_SLOTS = 12
const MAX_ACTIVE_ITEMS = 4
const MAX_CANDIDATE_POOL = 44
const BEAM_WIDTH = 6
const LOCAL_SEARCH_ITERS = 15
const MIN_MATCHES_FOR_TRUST = 35
const ZERO_MASK = BigInt(0)
const ONE_BIT = BigInt(1)

const COUNTER_KEYS: CounterThreatKey[] = [
  'spirit_defense',
  'bullet_defense',
  'melee_defense',
  'anti_heal',
  'anti_cc',
  'bullet_shred',
  'spirit_shred',
  'anti_mobility',
]

const COUNTER_INDEX = Object.fromEntries(
  COUNTER_KEYS.map((k, idx) => [k, idx]),
) as Record<CounterThreatKey, number>

const SLOT_TYPES: ItemSlotType[] = ['weapon', 'vitality', 'spirit']
const SLOT_INDEX: Record<ItemSlotType, number> = { weapon: 0, vitality: 1, spirit: 2 }

/**
 * Lower bound of the Wilson score confidence interval for a binomial proportion.
 */
export function wilsonLowerBound(wins: number, total: number, z = 1.645): number {
  if (total <= 0) return 0.5
  const p = Math.min(1, Math.max(0, wins / total))
  const z2 = z * z
  const denom = 1 + z2 / total
  const center = p + z2 / (2 * total)
  const margin = z * Math.sqrt((p * (1 - p) + z2 / (4 * total)) / total)
  return Math.max(0, (center - margin) / denom)
}

export function classifyStageByTierOrTime(
  tier: number,
  timeS: number | null,
  durationS: number,
): BuildStage {
  if (timeS !== null && durationS > 0) {
    const ratio = timeS / durationS
    if (ratio <= 0.34 && tier <= 2) return 'early'
    if (ratio <= 0.68 && tier <= 3) return 'mid'
    if (tier >= 4 || ratio > 0.68) return 'late'
  }
  if (tier <= 1) return 'early'
  if (tier <= 2) return 'mid'
  return 'late'
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val))
}

function buildThreatIntensityVector(threat: ThreatProfile): Float64Array {
  const vec = new Float64Array(COUNTER_KEYS.length)

  // Continuous normalized intensities in [0, 1]
  vec[COUNTER_INDEX.spirit_defense] = clamp((threat.incomingDamage.spiritPct - 32) / 30, 0, 1)
  vec[COUNTER_INDEX.bullet_defense] = clamp((threat.incomingDamage.bulletPct - 32) / 30, 0, 1)
  vec[COUNTER_INDEX.melee_defense] = clamp((threat.incomingDamage.meleePct - 10) / 16, 0, 1)
  vec[COUNTER_INDEX.anti_heal] = clamp((threat.enemyHealingPerMin - 1600) / 2600, 0, 1)
  vec[COUNTER_INDEX.anti_cc] = clamp(
    (threat.enemyCcSeconds.hardCc + threat.enemyCcSeconds.slow * 0.2 - 10) / 22,
    0,
    1,
  )

  const enemyBulletArmor = threat.enemyDefenses.bulletResistItems
  const enemySpiritArmor = threat.enemyDefenses.spiritResistItems
  vec[COUNTER_INDEX.bullet_shred] =
    threat.outgoingDamage.dominantType === 'spirit'
      ? 0
      : clamp((enemyBulletArmor - 1) / 4, 0, 1)
  vec[COUNTER_INDEX.spirit_shred] =
    threat.outgoingDamage.dominantType === 'bullet'
      ? 0
      : clamp((enemySpiritArmor - 1) / 4, 0, 1)
  vec[COUNTER_INDEX.anti_mobility] = clamp((threat.enemyMobilityThreats - 1) / 3, 0, 1)

  return vec
}

interface CandidateItem {
  item: CatalogItem
  slotIdx: number
  pickRate: number
  retention: number
  flowDelta: number | null
  vsDelta: number
  metaWinRate: number | null
  matchupWinRate: number | null
  sampleSize: number
  avgBuyTimeS: number | null
  intrinsicValue: number
  tagVec: Float64Array
  rawTags: TacticalTag[]
  wr: number
}

interface BeamState {
  indices: number[]
  mask: bigint
  forbid: bigint
  metaSum: number
  synSum: number
  g0: number
  g1: number
  g2: number
  vitCount: number
  t4Count: number
  activeCount: number
  tMass: Float64Array
  synWithState: Float64Array
  score: number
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

export interface AnalyzeBuildInput {
  match: NormalizedMatch
  targetAccountId: number
  catalog: DeadlockCatalog
  baselineItemStats: ItemStatEntry[]
  matchupItemStats: ItemStatEntry[]
  flowData?: ItemFlowData | null
  pairStats?: ItemPairStat[]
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
  if (!flowData || flowData.nodes.length === 0) return result

  for (const node of flowData.nodes) {
    if (node.column > maxColumn) continue
    const item = catalog.items[node.itemId]
    if (!item || !item.shopable || item.tier > maxAllowedTier || item.cost <= 0) continue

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
      if (!item) continue
      const bs = baseMap.get(itemId)
      const retention =
        bs && bs.matches > 0 ? clamp(1 - bs.sold / bs.matches, 0.1, 1) : 0.55
      gold[item.slotType] += (metric.matches / totalMatches) * item.cost * retention
    }
  } else if (baseMap.size > 0 && totalMatches > 0) {
    for (const [itemId, bs] of baseMap) {
      const item = catalog.items[itemId]
      if (!item || !item.shopable || item.tier > 4) continue
      const retention = bs.matches > 0 ? clamp(1 - bs.sold / bs.matches, 0.1, 1) : 0.55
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

  // Fallback from hero investment curve max slopes + player's outgoing damage split
  const wMax = getCostBonusCurve(hero.costBonuses, 'weapon').at(-1)?.bonus ?? 100
  const vMax = getCostBonusCurve(hero.costBonuses, 'vitality').at(-1)?.bonus ?? 66
  const sMax = getCostBonusCurve(hero.costBonuses, 'spirit').at(-1)?.bonus ?? 100

  let w = wMax
  const v = vMax * 0.9
  let s = sMax
  if (threat.outgoingDamage.dominantType === 'bullet') w *= 1.35
  else if (threat.outgoingDamage.dominantType === 'spirit') s *= 1.35
  const sum = w + v + s
  return { weapon: w / sum, vitality: v / sum, spirit: s / sum }
}

function buildSynergyMatrix(
  candidates: CandidateItem[],
  conflictMask: bigint[],
  pairStats: ItemPairStat[],
  totalMatches: number,
): Float64Array {
  const M = candidates.length
  const syn = new Float64Array(M * M)
  if (pairStats.length === 0 || totalMatches <= 0) return syn

  const idxById = new Map<number, number>(candidates.map((c, idx) => [c.item.id, idx]))

  for (const pair of pairStats) {
    const i = idxById.get(pair.itemA)
    const j = idxById.get(pair.itemB)
    if (i === undefined || j === undefined || i === j) continue
    // Never treat upgrade component pairs as final-build synergy
    if ((conflictMask[i]! & (ONE_BIT << BigInt(j))) !== ZERO_MASK) continue

    const ci = candidates[i]!
    const cj = candidates[j]!
    const pi = Math.max(1e-4, ci.pickRate)
    const pj = Math.max(1e-4, cj.pickRate)
    const pij = Math.min(pi, pj, Math.max(1e-5, pair.matches / totalMatches))
    const npmi = clamp(Math.log(pij / (pi * pj)) / -Math.log(pij), -1, 1)

    const pairWr = pair.matches > 0 ? pair.wins / pair.matches : 0.5
    const excessWr = clamp(pairWr - 0.5 * (ci.wr + cj.wr), -0.03, 0.03)
    const conf = pair.matches / (pair.matches + 150)

    const val = conf * (npmi * 0.45 + excessWr * 3.5)
    syn[i * M + j] = val
    syn[j * M + i] = val
  }

  return syn
}

export function analyzeMatchBuild(input: AnalyzeBuildInput): MatchBuildAnalysis {
  const tStart = performance.now()
  const {
    match,
    targetAccountId,
    catalog,
    baselineItemStats,
    matchupItemStats,
    flowData = null,
    pairStats = [],
    minBadgeUsed = match.averageBadge ?? DEFAULT_FALLBACK_MIN_BADGE,
  } = input

  const targetPlayer = match.players.find((p) => p.accountId === targetAccountId)
  if (!targetPlayer) {
    throw new Error(`Player ${targetAccountId} not found in match ${match.matchId}`)
  }

  const playerHero = catalog.heroes[targetPlayer.heroId] ?? buildFallbackHero(targetPlayer.heroId)
  const threatProfile = buildThreatProfile(match, targetPlayer, catalog)
  const threatIntensity = buildThreatIntensityVector(threatProfile)
  const upgradeGraph = buildUpgradeGraph(catalog.items)

  const baseMap = new Map(baselineItemStats.map((s) => [s.itemId, s]))
  const matchupMap = new Map(matchupItemStats.map((s) => [s.itemId, s]))

  const baselineSampleMatches = Math.max(
    flowData?.totalMatches ?? 0,
    baselineItemStats.reduce((max, s) => Math.max(max, s.matches), 0),
  )
  const matchupSampleMatches = matchupItemStats.reduce((max, s) => Math.max(max, s.matches), 0)
  const usedMatchupStats = matchupSampleMatches >= MIN_MATCHES_FOR_TRUST
  const usedFlowStats = Boolean(flowData && flowData.nodes.length > 0)
  const usedSynergyStats = pairStats.length > 0

  const isStreetBrawl = match.gameMode === 4
  const maxAllowedTier = isStreetBrawl ? 5 : 4
  const matchMaxColumn =
    match.durationS < 600 ? 0 : match.durationS < 1260 ? 1 : match.durationS < 1860 ? 2 : 3

  const flowByItem = aggregateFlowData(flowData, catalog, maxAllowedTier, matchMaxColumn)
  const empShare = computeEmpiricalCategoryShare(
    flowByItem,
    baseMap,
    catalog,
    baselineSampleMatches,
    playerHero,
    threatProfile,
  )

  // Map player's actual purchased items (final active + mid-game sold items)
  const actualBuyTimeMap = new Map<number, number>()
  const actualOwnedSet = new Set<number>()
  const soldMidGameTags = new Set<TacticalTag>()
  let actualInventoryCost = 0

  for (const entry of targetPlayer.items) {
    const catItem = catalog.items[entry.itemId]
    if (!catItem || !catItem.shopable) continue
    if (!actualBuyTimeMap.has(entry.itemId)) {
      actualBuyTimeMap.set(entry.itemId, entry.gameTimeS)
    }
    if (entry.soldTimeS === 0) {
      if (!actualOwnedSet.has(entry.itemId)) {
        actualOwnedSet.add(entry.itemId)
        actualInventoryCost += catItem.cost
      }
    } else if (entry.soldTimeS - entry.gameTimeS >= 360) {
      for (const tag of getItemTags(catItem.className)) {
        soldMidGameTags.add(tag)
      }
    }
  }

  // Real Deadlock inventories equal ~90-95% of net worth due to sold lane items and unspent souls.
  const realisticInventoryBudget = Math.max(
    actualInventoryCost,
    Math.round(targetPlayer.netWorth * 0.94),
  )
  const budget = Math.max(6400, realisticInventoryBudget)
  const hasStats = baselineSampleMatches > 0

  // Deadlock starts with 9 universal slots and expands up to 12 via team objectives (Flex slots).
  const expectedByDuration =
    match.durationS < 720 ? 9 : match.durationS < 1200 ? 10 : match.durationS < 1680 ? 11 : 12
  const unlockedByObjectives = match.unlockedSlotsByTeam?.[targetPlayer.team] ?? expectedByDuration
  const maxAffordableSlots = Math.max(4, Math.floor((budget + 800) / 800))
  const targetSlots = Math.min(
    MAX_BUILD_SLOTS,
    maxAffordableSlots,
    Math.max(9, actualOwnedSet.size, unlockedByObjectives),
  )

  // Realistic Tier-4 cap for the player's budget so mid-game builds fill intermediate slots instead of rushing 3-4 T4s
  const maxT4Count = Math.floor(Math.max(0, budget - targetSlots * 1700) / 4800)
  const avgBudgetPerSlot = budget / Math.max(1, targetSlots)

  // Step 1: Build and stratify hero-viable candidate pool (M <= 44) so T1/T2 intermediate slots are always available
  const candidatePool: CandidateItem[] = []
  for (const item of Object.values(catalog.items)) {
    if (!item.shopable || item.tier < 1 || item.tier > maxAllowedTier || item.cost <= 0) continue
    if (item.tier === 4 && maxT4Count === 0 && !actualOwnedSet.has(item.id)) continue

    const bs = baseMap.get(item.id)
    const vs = matchupMap.get(item.id)
    const fm = flowByItem.get(item.id)
    const weightedTags = getWeightedCounterTags(item.className)
    const rawTags = getItemTags(item.className)

    const itemMatches = bs?.matches ?? fm?.matches ?? 0
    const overallPick = hasStats ? clamp(itemMatches / Math.max(1, baselineSampleMatches), 0, 1) : 0.2
    const pickRate = hasStats ? Math.max(overallPick, fm?.phasePick ?? 0) : 0.2
    const retention =
      bs && bs.matches > 0 ? clamp(1 - bs.sold / bs.matches, 0.08, 1) : 0.55

    // Prune non-viable hero items when real rank-filtered stats exist
    if (hasStats) {
      const minPick = item.tier === 1 ? 0.025 : weightedTags.length > 0 ? 0.03 : 0.035
      if (pickRate < minPick) continue
      // Only discard sold-off T1 items in true late-game budgets (>= 38k)
      if (budget >= 38000 && item.tier === 1 && retention < 0.3) continue
    }

    const viability = hasStats ? clamp(Math.sqrt(pickRate / 0.16), 0.3, 1.0) : 0.85
    const tagVec = new Float64Array(COUNTER_KEYS.length)
    for (const entry of weightedTags) {
      tagVec[COUNTER_INDEX[entry.tag]] = entry.weight * viability
    }

    const flowDelta =
      fm && fm.matches > 0
        ? (fm.matches / (fm.matches + 300)) * clamp(fm.deltaSum / fm.matches, -0.05, 0.05)
        : bs && bs.matches > 0
          ? (bs.matches / (bs.matches + 300)) *
            clamp(wilsonLowerBound(bs.wins, bs.matches) - 0.5, -0.05, 0.05)
          : 0

    const vsDelta =
      vs && bs && vs.matches >= MIN_MATCHES_FOR_TRUST
        ? (vs.matches / (vs.matches + 300)) *
          clamp(
            wilsonLowerBound(vs.wins, vs.matches) - wilsonLowerBound(bs.wins, bs.matches),
            -0.04,
            0.04,
          )
        : 0

    // In early/mid budgets (<28k), phase pick rate matters more than endgame retention
    const effectivePick =
      budget < 28000 && fm ? Math.max(fm.phasePick, overallPick * retention) : pickRate * retention
    const corePrior = Math.log(1 + 30 * effectivePick) / Math.log(31)
    // Stats-per-soul efficiency: gently favors intermediate T1/T2/T3 items matching budget/slot
    const tierFit = -0.15 * Math.abs(Math.log2(item.cost / Math.max(800, avgBudgetPerSlot)))
    const intrinsicValue = 4.5 * flowDelta + 4.0 * vsDelta + 0.58 * corePrior + tierFit

    const metaWinRate =
      bs && bs.matches > 0 ? Number(((bs.wins / bs.matches) * 100).toFixed(1)) : null
    const matchupWinRate =
      vs && vs.matches >= MIN_MATCHES_FOR_TRUST
        ? Number(((vs.wins / vs.matches) * 100).toFixed(1))
        : null

    candidatePool.push({
      item,
      slotIdx: SLOT_INDEX[item.slotType],
      pickRate,
      retention,
      flowDelta: fm && fm.matches > 0 ? Number(((fm.deltaSum / fm.matches) * 100).toFixed(2)) : null,
      vsDelta,
      metaWinRate,
      matchupWinRate,
      sampleSize: vs?.matches ?? bs?.matches ?? fm?.matches ?? 0,
      avgBuyTimeS: bs && bs.avgBuyTimeS > 0 ? Math.round(bs.avgBuyTimeS) : null,
      intrinsicValue,
      tagVec,
      rawTags,
      wr: bs && bs.matches > 0 ? bs.wins / bs.matches : 0.5,
    })
  }

  candidatePool.sort((a, b) => b.intrinsicValue - a.intrinsicValue)

  // Stratified tier quotas guarantee affordable T1/T2 bridge items remain in C alongside T3/T4 power spikes
  const C: CandidateItem[] = []
  const pickedToPool = new Set<number>()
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
        C.push(cand)
        pickedToPool.add(cand.item.id)
        addedForTier += 1
        if (addedForTier >= quota) break
      }
    }
  }
  for (const cand of candidatePool) {
    if (C.length >= MAX_CANDIDATE_POOL) break
    if (!pickedToPool.has(cand.item.id)) {
      C.push(cand)
      pickedToPool.add(cand.item.id)
    }
  }
  const M = C.length

  // Indices sorted by ascending soul cost for exact O(K) remaining-slot feasibility lower bound
  const byCostAsc = Array.from({ length: M }, (_, idx) => idx).sort(
    (a, b) => C[a]!.item.cost - C[b]!.item.cost,
  )

  function minCostForRemaining(mask: bigint, forbid: bigint, remCount: number): number {
    if (remCount <= 0) return 0
    let sum = 0
    let taken = 0
    for (let p = 0; p < M && taken < remCount; p++) {
      const idx = byCostAsc[p]!
      const bit = ONE_BIT << BigInt(idx)
      if ((mask & bit) !== ZERO_MASK || (forbid & bit) !== ZERO_MASK) continue
      sum += C[idx]!.item.cost
      taken += 1
    }
    return taken < remCount ? 1e9 : sum
  }

  // Precompute O(1) ancestor/descendant conflict bitmasks
  const conflictMask: bigint[] = Array.from({ length: M }, () => ZERO_MASK)
  for (let i = 0; i < M; i++) {
    const idI = C[i]!.item.id
    const ancI = upgradeGraph.ancestorsById.get(idI)
    for (let j = 0; j < M; j++) {
      if (i === j) continue
      const idJ = C[j]!.item.id
      const ancJ = upgradeGraph.ancestorsById.get(idJ)
      if (ancI?.has(idJ) || ancJ?.has(idI)) {
        conflictMask[i] = conflictMask[i]! | (ONE_BIT << BigInt(j))
      }
    }
  }

  const syn = buildSynergyMatrix(C, conflictMask, pairStats, baselineSampleMatches)

  const curves = SLOT_TYPES.map((st) => getCostBonusCurve(playerHero.costBonuses, st))
  const maxBonusBySlot = curves.map((curve) => curve.at(-1)?.bonus ?? 100)
  const empVec: [number, number, number] = [empShare.weapon, empShare.vitality, empShare.spirit]
  const maxVitalitySlots = empShare.vitality < 0.34 ? 4 : 6
  const maxBudget = budget + 800

  // O(1) unified objective J(B) evaluated purely from cached state aggregates
  function scoreState(
    k: number,
    metaSum: number,
    synSum: number,
    g0: number,
    g1: number,
    g2: number,
    tMass: Float64Array,
  ): number {
    if (k === 0) return -1e9

    const synTerm = 0.55 * (synSum / k)

    const gs: [number, number, number] = [g0, g1, g2]
    let invTerm = 0
    for (let c = 0; c < 3; c++) {
      const { bonus } = evaluateInvestmentBonus(curves[c]!, gs[c]!)
      invTerm += 1.65 * empVec[c]! * (bonus / maxBonusBySlot[c]!)
      if (budget >= 14000 && gs[c]! >= INVESTMENT_SPIKE_4800) invTerm += 0.3
      if (budget >= 18000 && gs[c]! >= 3200 && gs[c]! < INVESTMENT_SPIKE_4800) invTerm -= 0.16
    }

    let ctxTerm = 0
    for (let t = 0; t < COUNTER_KEYS.length; t++) {
      const intensity = threatIntensity[t]!
      const mass = tMass[t]!
      if (intensity > 0 && mass > 0) {
        ctxTerm += 0.9 * intensity * (1 - Math.exp(-2.4 * mass))
      }
    }

    const spent = g0 + g1 + g2
    const invSpent = 1 / Math.max(1, spent)
    const shareDev =
      Math.pow(g0 * invSpent - empVec[0], 2) +
      Math.pow(g1 * invSpent - empVec[1], 2) +
      Math.pow(g2 * invSpent - empVec[2], 2)
    const underSpend = Math.max(0, (budget * 0.88 - spent) / Math.max(1, budget))
    const slotFillBonus = 0.25 * k

    return metaSum + synTerm + invTerm + ctxTerm + slotFillBonus - 1.7 * shareDev - 1.0 * underSpend
  }

  // Stage A: Incremental Bitmask Beam Search — O(W * K * M) with exact remaining-slot feasibility
  let beam: BeamState[] = [
    {
      indices: [],
      mask: ZERO_MASK,
      forbid: ZERO_MASK,
      metaSum: 0,
      synSum: 0,
      g0: 0,
      g1: 0,
      g2: 0,
      vitCount: 0,
      t4Count: 0,
      activeCount: 0,
      tMass: new Float64Array(COUNTER_KEYS.length),
      synWithState: new Float64Array(M),
      score: -1e9,
    },
  ]
  let bestState = beam[0]!

  for (let step = 0; step < targetSlots; step++) {
    interface PendingExpansion {
      parent: BeamState
      added: number
      mask: bigint
      forbid: bigint
      metaSum: number
      synSum: number
      g0: number
      g1: number
      g2: number
      vitCount: number
      t4Count: number
      activeCount: number
      tMass: Float64Array
      score: number
    }

    const nextMap = new Map<bigint, PendingExpansion>()
    const remSlots = targetSlots - step - 1

    for (const st of beam) {
      for (let i = 0; i < M; i++) {
        const bit = ONE_BIT << BigInt(i)
        if ((st.mask & bit) !== ZERO_MASK || (st.forbid & bit) !== ZERO_MASK) continue

        const ci = C[i]!
        const newSpent = st.g0 + st.g1 + st.g2 + ci.item.cost
        if (newSpent > maxBudget) continue
        if (ci.slotIdx === 1 && st.vitCount + 1 > maxVitalitySlots) continue
        if (ci.item.tier === 4 && st.t4Count + 1 > maxT4Count) continue
        if (ci.item.isActive && st.activeCount + 1 > MAX_ACTIVE_ITEMS) continue

        const newMask = st.mask | bit
        if (nextMap.has(newMask)) continue

        const newForbid = st.forbid | conflictMask[i]!
        // Exact feasibility check: guarantees remaining slots can always be filled within maxBudget!
        if (newSpent + minCostForRemaining(newMask, newForbid, remSlots) > maxBudget) continue

        const ng0 = st.g0 + (ci.slotIdx === 0 ? ci.item.cost : 0)
        const ng1 = st.g1 + (ci.slotIdx === 1 ? ci.item.cost : 0)
        const ng2 = st.g2 + (ci.slotIdx === 2 ? ci.item.cost : 0)
        const nMeta = st.metaSum + ci.intrinsicValue
        const nSyn = st.synSum + st.synWithState[i]!
        const nTMass = new Float64Array(st.tMass)
        for (let t = 0; t < COUNTER_KEYS.length; t++) {
          nTMass[t] = nTMass[t]! + ci.tagVec[t]!
        }

        const sc = scoreState(step + 1, nMeta, nSyn, ng0, ng1, ng2, nTMass)
        nextMap.set(newMask, {
          parent: st,
          added: i,
          mask: newMask,
          forbid: newForbid,
          metaSum: nMeta,
          synSum: nSyn,
          g0: ng0,
          g1: ng1,
          g2: ng2,
          vitCount: st.vitCount + (ci.slotIdx === 1 ? 1 : 0),
          t4Count: st.t4Count + (ci.item.tier === 4 ? 1 : 0),
          activeCount: st.activeCount + (ci.item.isActive ? 1 : 0),
          tMass: nTMass,
          score: sc,
        })
      }
    }

    if (nextMap.size === 0) break

    const topNext = [...nextMap.values()]
      .sort((a, b) => b.score - a.score)
      .slice(0, BEAM_WIDTH)

    beam = topNext.map((exp) => {
      const nextSynWith = new Float64Array(exp.parent.synWithState)
      const rowOffset = exp.added * M
      for (let c = 0; c < M; c++) {
        nextSynWith[c] = nextSynWith[c]! + syn[rowOffset + c]!
      }
      const nextState: BeamState = {
        indices: [...exp.parent.indices, exp.added],
        mask: exp.mask,
        forbid: exp.forbid,
        metaSum: exp.metaSum,
        synSum: exp.synSum,
        g0: exp.g0,
        g1: exp.g1,
        g2: exp.g2,
        vitCount: exp.vitCount,
        t4Count: exp.t4Count,
        activeCount: exp.activeCount,
        tMass: exp.tMass,
        synWithState: nextSynWith,
        score: exp.score,
      }
      if (
        nextState.indices.length > bestState.indices.length ||
        (nextState.indices.length === bestState.indices.length && nextState.score > bestState.score)
      ) {
        bestState = nextState
      }
      return nextState
    })
  }

  // Stage B: Incremental O(1)-Delta 1-Swap Local Search — O(I * K * M)
  let current = bestState
  for (let iter = 0; iter < LOCAL_SEARCH_ITERS; iter++) {
    const k = current.indices.length
    if (k === 0) break

    let bestSwap: {
      pos: number
      u: number
      v: number
      ng0: number
      ng1: number
      ng2: number
      nMeta: number
      nSyn: number
      nTMass: Float64Array
      nVit: number
      nT4: number
      nAct: number
      mask: bigint
      forbid: bigint
      score: number
    } | null = null

    for (let pos = 0; pos < k; pos++) {
      const u = current.indices[pos]!
      const cu = C[u]!
      const baseMask = current.mask ^ (ONE_BIT << BigInt(u))
      let baseForbid = ZERO_MASK
      for (let p2 = 0; p2 < k; p2++) {
        if (p2 !== pos) baseForbid |= conflictMask[current.indices[p2]!]!
      }

      const bg0 = current.g0 - (cu.slotIdx === 0 ? cu.item.cost : 0)
      const bg1 = current.g1 - (cu.slotIdx === 1 ? cu.item.cost : 0)
      const bg2 = current.g2 - (cu.slotIdx === 2 ? cu.item.cost : 0)
      const bMeta = current.metaSum - cu.intrinsicValue
      const bSyn = current.synSum - current.synWithState[u]!
      const bVit = current.vitCount - (cu.slotIdx === 1 ? 1 : 0)
      const bT4 = current.t4Count - (cu.item.tier === 4 ? 1 : 0)
      const bAct = current.activeCount - (cu.item.isActive ? 1 : 0)

      for (let v = 0; v < M; v++) {
        if (v === u) continue
        const vBit = ONE_BIT << BigInt(v)
        if ((baseMask & vBit) !== ZERO_MASK || (baseForbid & vBit) !== ZERO_MASK) continue

        const cv = C[v]!
        if (bg0 + bg1 + bg2 + cv.item.cost > maxBudget) continue
        if (cv.slotIdx === 1 && bVit + 1 > maxVitalitySlots) continue
        if (cv.item.tier === 4 && bT4 + 1 > maxT4Count) continue
        if (cv.item.isActive && bAct + 1 > MAX_ACTIVE_ITEMS) continue

        const ng0 = bg0 + (cv.slotIdx === 0 ? cv.item.cost : 0)
        const ng1 = bg1 + (cv.slotIdx === 1 ? cv.item.cost : 0)
        const ng2 = bg2 + (cv.slotIdx === 2 ? cv.item.cost : 0)
        const nMeta = bMeta + cv.intrinsicValue
        const nSyn = bSyn + (current.synWithState[v]! - syn[u * M + v]!)
        const nTMass = new Float64Array(COUNTER_KEYS.length)
        for (let t = 0; t < COUNTER_KEYS.length; t++) {
          nTMass[t] = current.tMass[t]! - cu.tagVec[t]! + cv.tagVec[t]!
        }

        const sc = scoreState(k, nMeta, nSyn, ng0, ng1, ng2, nTMass)
        if (sc > (bestSwap?.score ?? current.score + 1e-6)) {
          bestSwap = {
            pos,
            u,
            v,
            ng0,
            ng1,
            ng2,
            nMeta,
            nSyn,
            nTMass,
            nVit: bVit + (cv.slotIdx === 1 ? 1 : 0),
            nT4: bT4 + (cv.item.tier === 4 ? 1 : 0),
            nAct: bAct + (cv.item.isActive ? 1 : 0),
            mask: baseMask | vBit,
            forbid: baseForbid | conflictMask[v]!,
            score: sc,
          }
        }
      }
    }

    if (!bestSwap) break

    const nextIndices = [...current.indices]
    nextIndices[bestSwap.pos] = bestSwap.v
    const nextSynWith = new Float64Array(current.synWithState)
    const uRow = bestSwap.u * M
    const vRow = bestSwap.v * M
    for (let c = 0; c < M; c++) {
      nextSynWith[c] = nextSynWith[c]! - syn[uRow + c]! + syn[vRow + c]!
    }

    current = {
      indices: nextIndices,
      mask: bestSwap.mask,
      forbid: bestSwap.forbid,
      metaSum: bestSwap.nMeta,
      synSum: bestSwap.nSyn,
      g0: bestSwap.ng0,
      g1: bestSwap.ng1,
      g2: bestSwap.ng2,
      vitCount: bestSwap.nVit,
      t4Count: bestSwap.nT4,
      activeCount: bestSwap.nAct,
      tMass: bestSwap.nTMass,
      synWithState: nextSynWith,
      score: bestSwap.score,
    }
  }

  const optimizerRuntimeMs = Number((performance.now() - tStart).toFixed(2))
  const selectedCandidates = current.indices.map((idx) => C[idx]!)
  const selectedIds = new Set(selectedCandidates.map((c) => c.item.id))

  // Compute investment summaries for recommended vs actual builds
  const recommendedItemsList = selectedCandidates.map((c) => c.item)
  const actualOwnedItemsList: CatalogItem[] = []
  const seenActualIds = new Set<number>()
  for (const entry of targetPlayer.items) {
    if (entry.soldTimeS !== 0 || seenActualIds.has(entry.itemId)) continue
    const item = catalog.items[entry.itemId]
    if (!item || !item.shopable) continue
    seenActualIds.add(entry.itemId)
    actualOwnedItemsList.push(item)
  }

  const investments: InvestmentComparisonSummary = {
    actual: summarizeBuildInvestments(actualOwnedItemsList, playerHero.costBonuses),
    recommended: summarizeBuildInvestments(recommendedItemsList, playerHero.costBonuses),
    empiricalShare: empShare,
  }

  // Convert selected candidates into richly annotated RecommendedItem entries
  const recommendedBuild: RecommendedItem[] = selectedCandidates.map((cand) => {
    const role = classifySlotRole(cand, threatIntensity, investments.recommended)
    const reasons = buildItemReasons(cand, role, threatProfile, investments.recommended)
    const upgradesFrom = (upgradeGraph.directComponentsById.get(cand.item.id) ?? []).map(
      (comp) => comp.name,
    )
    const stage = classifyStageByTierOrTime(cand.item.tier, cand.avgBuyTimeS, match.durationS)

    return {
      item: cand.item,
      stage,
      role,
      score: Number(cand.intrinsicValue.toFixed(3)),
      pickRatePct: hasStats ? Number((cand.pickRate * 100).toFixed(1)) : null,
      metaWinRate: cand.metaWinRate,
      flowWinRateDelta: cand.flowDelta,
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
      stageOrder[a.stage] - stageOrder[b.stage] ||
      a.item.cost - b.item.cost ||
      b.score - a.score,
  )

  // Evaluate player's actual final build items
  const actualBuild = evaluateActualBuild({
    targetPlayerItems: targetPlayer.items,
    catalog,
    baseMap,
    baselineSampleMatches,
    selectedIds,
    upgradeGraph,
    durationS: match.durationS,
    netWorth: targetPlayer.netWorth,
  })

  const missedHighImpactItems = recommendedBuild
    .filter((rec) => !rec.wasBought)
    .sort((a, b) => {
      const rolePriority: Record<SlotRole, number> = { counter: 0, investment: 1, core: 2 }
      return rolePriority[a.role] - rolePriority[b.role] || b.score - a.score
    })
    .slice(0, 6)

  // Compute Build Alignment Score (combines slot overlap, investment alignment, and threat coverage)
  const buildAlignmentScore = computeAlignmentScore(
    actualBuild,
    recommendedBuild,
    investments,
    threatIntensity,
  )

  const insights = buildInsights(
    threatProfile,
    actualBuild,
    recommendedBuild,
    investments,
    playerHero.name,
    soldMidGameTags,
  )

  const matchRank = match.averageBadge ? resolveBadgeInfo(match.averageBadge, catalog.ranks) : null
  const statsFilterRank = resolveBadgeInfo(minBadgeUsed, catalog.ranks)

  const allies = match.players
    .filter((p) => p.team === targetPlayer.team && p.accountId !== targetPlayer.accountId)
    .map((p) => ({
      accountId: p.accountId,
      personaName: p.personaName,
      hero: catalog.heroes[p.heroId] ?? buildFallbackHero(p.heroId),
      netWorth: p.netWorth,
    }))

  const enemies = match.players
    .filter((p) => p.team !== targetPlayer.team)
    .map((p) => {
      const ownedItems = getFinalOwnedItemIds(p)
        .map((id) => catalog.items[id])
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
    isDemo: match.isDemo,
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
    actualBuild,
    recommendedBuild,
    missedHighImpactItems,
    insights,
    statsMeta: {
      baselineSampleMatches,
      matchupSampleMatches,
      usedMatchupStats,
      usedFlowStats,
      usedSynergyStats,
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
    if (drive > maxCounterDrive) maxCounterDrive = drive
  }

  // High-pickrate staples are core even if they also carry defensive tags (e.g., Counterspell 72% on Vindicta)
  if (cand.pickRate >= 0.45 && maxCounterDrive < 0.65) {
    return 'core'
  }
  if (maxCounterDrive >= 0.4) {
    return 'counter'
  }

  const slotInv = recInvestments[cand.item.slotType]
  if (
    slotInv.hitSpike4800 &&
    slotInv.souls <= 9600 &&
    slotInv.souls - cand.item.cost < INVESTMENT_SPIKE_4800
  ) {
    return 'investment'
  }

  return 'core'
}

function buildItemReasons(
  cand: CandidateItem,
  role: SlotRole,
  threat: ThreatProfile,
  recInvestments: InvestmentComparisonSummary['recommended'],
): string[] {
  const reasons: string[] = []

  if (role === 'counter') {
    if (cand.rawTags.includes('anti_heal') && threat.severities.healThreat !== 'low') {
      reasons.push(`Против хила (${threat.enemyHealingPerMin.toLocaleString('ru-RU')}/мин)`)
    }
    if (cand.rawTags.includes('anti_cc') && threat.severities.ccThreat !== 'low') {
      reasons.push(`Против контроля (${threat.enemyCcSeconds.hardCc} с)`)
    }
    if (cand.rawTags.includes('spirit_defense') && threat.severities.spiritThreat !== 'low') {
      reasons.push(`Против ${threat.incomingDamage.spiritPct}% Spirit-урона`)
    }
    if (cand.rawTags.includes('bullet_defense') && threat.severities.bulletThreat !== 'low') {
      reasons.push(`Против ${threat.incomingDamage.bulletPct}% Bullet-урона`)
    }
    if (cand.rawTags.includes('bullet_shred') && threat.enemyDefenses.bulletResistItems >= 2) {
      reasons.push(`Пробивает Bullet-броню (${threat.enemyDefenses.bulletResistItems} сл.)`)
    }
    if (cand.rawTags.includes('spirit_shred') && threat.enemyDefenses.spiritResistItems >= 2) {
      reasons.push(`Снижает Spirit-броню (${threat.enemyDefenses.spiritResistItems} сл.)`)
    }
  }

  if (role === 'investment') {
    const inv = recInvestments[cand.item.slotType]
    reasons.push(`Закрывает 4.8k ${cand.item.slotType.toUpperCase()} (+${inv.bonusValue}${inv.bonusUnit})`)
  }

  if (cand.matchupWinRate !== null && cand.metaWinRate !== null && cand.matchupWinRate - cand.metaWinRate >= 1.2) {
    reasons.push(`+${(cand.matchupWinRate - cand.metaWinRate).toFixed(1)}% WR против пика`)
  } else if (cand.flowDelta !== null && cand.flowDelta >= 1.0) {
    reasons.push(`+${cand.flowDelta.toFixed(1)}% к винрейту`)
  }

  if (reasons.length === 0) {
    const pickPct = Math.round(cand.pickRate * 100)
    reasons.push(pickPct >= 30 ? `Кор-слот (${pickPct}% пик)` : 'Усиливает основную ветку')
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
    durationS,
    netWorth,
  } = params

  const actualBuild: ActualBuildItem[] = []
  const seen = new Set<number>()
  const sorted = [...targetPlayerItems].sort((a, b) => a.gameTimeS - b.gameTimeS)

  for (const entry of sorted) {
    if (entry.soldTimeS !== 0 || seen.has(entry.itemId)) continue
    const item = catalog.items[entry.itemId]
    if (!item || !item.shopable) continue
    seen.add(entry.itemId)

    const bs = baseMap.get(item.id)
    const metaWinRate =
      bs && bs.matches > 0 ? Number(((bs.wins / bs.matches) * 100).toFixed(1)) : null
    const pickRatePct =
      bs && baselineSampleMatches > 0
        ? Number(clamp((bs.matches / baselineSampleMatches) * 100, 0, 100).toFixed(1))
        : null

    const inRecommended = selectedIds.has(item.id)
    const isComponentOfRecommended = [...selectedIds].some((recId) =>
      upgradeGraph.ancestorsById.get(recId)?.has(item.id),
    )
    const stage = classifyStageByTierOrTime(item.tier, entry.gameTimeS, durationS)

    let status: ActualBuildItem['status']
    let note: string

    if (inRecommended) {
      status = 'keep'
      note = 'Хороший выбор'
    } else if (isComponentOfRecommended) {
      status = 'replace'
      note = 'Стоило догрейдить до старшего тира'
    } else if (item.tier === 1 && durationS >= 1800 && netWorth >= 34000) {
      status = 'replace'
      note = 'T1 слот остался до лейта'
    } else if (pickRatePct !== null && pickRatePct < 4) {
      status = 'replace'
      note = `Редкий предмет на герое (${pickRatePct}% пик)`
    } else if (metaWinRate !== null && metaWinRate < 47.5) {
      status = 'replace'
      note = `Слабый винрейт (${metaWinRate}%)`
    } else {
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
      note,
    })
  }

  return actualBuild
}

function computeAlignmentScore(
  actualBuild: ActualBuildItem[],
  recommendedBuild: RecommendedItem[],
  investments: InvestmentComparisonSummary,
  threatIntensity: Float64Array,
): number {
  const recIds = new Set(recommendedBuild.map((r) => r.item.id))
  const exactOverlap = actualBuild.filter((a) => recIds.has(a.item.id)).length
  const slotOverlapRatio = exactOverlap / Math.max(1, Math.min(actualBuild.length || 1, recommendedBuild.length || 1))

  // Investment alignment: compare actual vs recommended category share
  const actualTotal = Math.max(
    1,
    investments.actual.weapon.souls + investments.actual.vitality.souls + investments.actual.spirit.souls,
  )
  const recTotal = Math.max(
    1,
    investments.recommended.weapon.souls +
      investments.recommended.vitality.souls +
      investments.recommended.spirit.souls,
  )
  const l1Dist =
    Math.abs(investments.actual.weapon.souls / actualTotal - investments.recommended.weapon.souls / recTotal) +
    Math.abs(investments.actual.vitality.souls / actualTotal - investments.recommended.vitality.souls / recTotal) +
    Math.abs(investments.actual.spirit.souls / actualTotal - investments.recommended.spirit.souls / recTotal)
  const investAlignment = clamp(1 - l1Dist / 1.4, 0, 1)

  // High threat coverage ratio
  let activeThreats = 0
  let coveredThreats = 0
  for (let t = 0; t < COUNTER_KEYS.length; t++) {
    if (threatIntensity[t]! < 0.55) continue
    activeThreats += 1
    const key = COUNTER_KEYS[t]!
    if (actualBuild.some((a) => getItemTags(a.item.className).includes(key))) {
      coveredThreats += 1
    }
  }
  const threatCoverage = activeThreats > 0 ? coveredThreats / activeThreats : 1

  return Math.round(clamp((slotOverlapRatio * 0.45 + investAlignment * 0.35 + threatCoverage * 0.2) * 100, 12, 100))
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
    actualBuild.some((i) => getItemTags(i.item.className).includes(tag))
  const hadTagInMidGame = (tag: TacticalTag) => soldMidGameTags.has(tag)
  const pickSuggested = (tag: TacticalTag) =>
    recommendedBuild
      .filter((r) => r.tags.includes(tag))
      .map((r) => r.item)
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
        detail: `У тебя ${act.souls.toLocaleString('ru-RU')} (+${act.bonusValue}${act.bonusUnit}). Спайк 4,800 дал бы +${rec.bonusValue}${rec.bonusUnit} (+${gain}${rec.bonusUnit}).`,
        suggestedItems: recommendedBuild
          .filter((r) => r.item.slotType === slot && !r.wasBought)
          .map((r) => r.item)
          .slice(0, 2),
      })
      break
    }
  }

  // 2. Primary Category Under-investment / Green Over-investment Insight
  const dominantRecSlot = SLOT_TYPES.reduce((best, s) =>
    investments.recommended[s].souls > investments.recommended[best].souls ? s : best,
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
        .filter((r) => r.item.slotType === dominantRecSlot && !r.wasBought)
        .map((r) => r.item)
        .slice(0, 3),
    })
  }

  // 3. Incoming Damage Defense Insight
  if (threat.incomingDamage.spiritPct >= 50) {
    const covered = hasTag('spirit_defense')
    insights.push({
      id: 'spirit-defense',
      severity: covered ? 'low' : threat.severities.spiritThreat,
      category: 'defense',
      iconKey: 'spiritResist',
      title: covered
        ? 'Spirit-защита на месте'
        : `${threat.incomingDamage.spiritPct}% входящего урона — Spirit`,
      detail: covered
        ? `Урон от способностей (${threat.incomingDamage.spiritPct}%) закрыт защитным слотом.`
        : `Получено ${threat.incomingDamage.spirit.toLocaleString('ru-RU')} Spirit-урона без профильного резиста.`,
      suggestedItems: covered ? [] : pickSuggested('spirit_defense'),
    })
  } else if (threat.incomingDamage.bulletPct >= 50) {
    const covered = hasTag('bullet_defense')
    insights.push({
      id: 'bullet-defense',
      severity: covered ? 'low' : threat.severities.bulletThreat,
      category: 'defense',
      iconKey: 'bulletResist',
      title: covered
        ? 'Пулевая защита на месте'
        : `${threat.incomingDamage.bulletPct}% входящего урона — Bullet`,
      detail: covered
        ? `Пулевой урон (${threat.incomingDamage.bulletPct}%) закрыт защитным слотом.`
        : `Получено ${threat.incomingDamage.bullet.toLocaleString('ru-RU')} пулевого урона без брони.`,
      suggestedItems: covered ? [] : pickSuggested('bullet_defense'),
    })
  }

  // 4. Anti-heal Insight
  if (threat.severities.healThreat !== 'low') {
    const covered = hasTag('anti_heal')
    const hadEarlier = !covered && hadTagInMidGame('anti_heal')
    insights.push({
      id: 'anti-heal',
      severity: covered || hadEarlier ? 'low' : threat.severities.healThreat,
      category: 'counter',
      iconKey: 'antiHeal',
      title: covered
        ? 'Антихил на месте'
        : hadEarlier
          ? 'Антихил был в мидгейме, но продан к лейту'
          : `Нужен антихил (${threat.enemyHealingPerMin.toLocaleString('ru-RU')} HP/мин)`,
      detail: covered
        ? `Враги хилили ~${threat.enemyHealingPerMin.toLocaleString('ru-RU')} HP/мин — антихил окупился.`
        : hadEarlier
          ? `Ты брал антихил по ходу матча, но против ${threat.enemyHealingPerMin.toLocaleString('ru-RU')} HP/мин его стоило оставить в финальном слоте.`
          : `Вражеская команда нахилила ${threat.enemyHealingTotal.toLocaleString('ru-RU')} HP.`,
      suggestedItems: covered ? [] : pickSuggested('anti_heal'),
    })
  }

  // 5. CC Insight
  if (threat.severities.ccThreat !== 'low') {
    const covered = hasTag('anti_cc')
    const topCcText = threat.enemyCcSeconds.topTypes
      .slice(0, 2)
      .map((t) => `${t.label}: ${t.seconds}с`)
      .join(', ')

    insights.push({
      id: 'anti-cc',
      severity: covered ? 'low' : threat.severities.ccThreat,
      category: 'counter',
      iconKey: 'stun',
      title: covered
        ? 'Защита от контроля на месте'
        : `${threat.enemyCcSeconds.hardCc} с в жестком контроле`,
      detail: covered
        ? `Контроль (${topCcText || `${threat.enemyCcSeconds.hardCc} с`}) закрыт защитным слотом.`
        : `Основной контроль: ${topCcText || 'оглушения и сайленс'}. Нужен снятие или иммунитет к CC.`,
      suggestedItems: covered ? [] : pickSuggested('anti_cc'),
    })
  }

  // 6. Armor Shred Insight
  if (threat.severities.armorShredNeed !== 'low') {
    const shredTag: TacticalTag =
      threat.outgoingDamage.dominantType === 'spirit' ? 'spirit_shred' : 'bullet_shred'
    const covered = hasTag(shredTag)
    const count =
      shredTag === 'spirit_shred'
        ? threat.enemyDefenses.spiritResistItems
        : threat.enemyDefenses.bulletResistItems

    insights.push({
      id: 'armor-shred',
      severity: covered ? 'low' : threat.severities.armorShredNeed,
      category: 'offense',
      iconKey: shredTag === 'spirit_shred' ? 'spiritDamage' : 'bulletDamage',
      title: covered
        ? 'Пробитие брони на месте'
        : `У врагов ${count} слота защиты от твоего урона`,
      detail: covered
        ? `Пробитие сохранило урон против ${count} слотов брони.`
        : `Стоило добавить слот пробития резистов.`,
      suggestedItems: covered ? [] : pickSuggested(shredTag),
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
        .filter((r) => !r.wasBought)
        .map((r) => r.item)
        .slice(0, 3),
    })
  }

  return insights.slice(0, 5)
}
