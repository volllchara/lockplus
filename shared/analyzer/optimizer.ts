import type {
  CatalogItem,
  CostBonusStep,
  CounterThreatKey,
  ItemPairStat,
  ItemSlotType,
  TacticalTag,
  WpaGradeLabel,
} from '../types/deadlock'
import { evaluateInvestmentBonus, INVESTMENT_SPIKE_4800 } from './investments'

export const MAX_BUILD_SLOTS = 12
export const MAX_ACTIVE_ITEMS = 4
export const BEAM_WIDTH = 6
export const LOCAL_SEARCH_ITERS = 15

const ZERO_MASK = BigInt(0)
const ONE_BIT = BigInt(1)

export const COUNTER_KEYS: CounterThreatKey[] = [
  'spirit_defense',
  'bullet_defense',
  'melee_defense',
  'anti_heal',
  'anti_cc',
  'bullet_shred',
  'spirit_shred',
  'anti_mobility',
]

export const COUNTER_INDEX = Object.fromEntries(
  COUNTER_KEYS.map((k, idx) => [k, idx]),
) as Record<CounterThreatKey, number>

export const SLOT_TYPES: ItemSlotType[] = ['weapon', 'vitality', 'spirit']
export const SLOT_INDEX: Record<ItemSlotType, number> = { weapon: 0, vitality: 1, spirit: 2 }

export interface CandidateItem {
  item: CatalogItem
  slotIdx: number
  overallPick: number
  pickRate: number
  retention: number
  flowDelta: number | null
  wpaLow: number | null
  wpaGrade: WpaGradeLabel | null
  vsDelta: number
  laneDelta: number
  metaWinRate: number | null
  matchupWinRate: number | null
  sampleSize: number
  avgBuyTimeS: number | null
  avgNetWorthAtBuy: number | null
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

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val))
}

/**
 * Computes pairwise item pair bonus using NPMI + excess winrate.
 * Uses `overallPick` (strictly same denominator as `pair.matches / totalMatches`) to avoid
 * downward NPMI bias on mid/late items.
 */
export function buildSynergyMatrix(
  candidates: CandidateItem[],
  conflictMask: bigint[],
  pairStats: ItemPairStat[],
  totalMatches: number,
): Float64Array {
  const M = candidates.length
  const syn = new Float64Array(M * M)
  if (pairStats.length === 0 || totalMatches <= 0)
    return syn

  const idxById = new Map<number, number>(candidates.map((c, idx) => [c.item.id, idx]))

  for (const pair of pairStats) {
    const i = idxById.get(pair.itemA)
    const j = idxById.get(pair.itemB)
    if (i === undefined || j === undefined || i === j)
      continue
    if ((conflictMask[i]! & (ONE_BIT << BigInt(j))) !== ZERO_MASK)
      continue

    const ci = candidates[i]!
    const cj = candidates[j]!
    const pi = Math.max(1e-4, ci.overallPick)
    const pj = Math.max(1e-4, cj.overallPick)
    const pij = Math.min(pi, pj, Math.max(1e-5, pair.matches / totalMatches))
    const npmi = clamp(Math.log(pij / (pi * pj)) / -Math.log(pij), -1, 1)

    const pairWr = pair.matches > 0
      ? pair.wins / pair.matches
      : 0.5
    const excessWr = clamp(pairWr - 0.5 * (ci.wr + cj.wr), -0.03, 0.03)
    const conf = pair.matches / (pair.matches + 150)

    const val = conf * (npmi * 0.45 + excessWr * 3.5)
    syn[i * M + j] = val
    syn[j * M + i] = val
  }

  return syn
}

export interface OptimizerParams {
  candidates: CandidateItem[]
  conflictMask: bigint[]
  synergyMatrix: Float64Array
  curves: CostBonusStep[][]
  targetShare: [number, number, number]
  shareDeviationWeight: number
  threatIntensity: Float64Array
  counterWeightMultiplier: number
  budget: number
  maxBudget: number
  targetSlots: number
  maxVitalitySlots: number
  maxT4Count: number
}

export interface OptimizerResult {
  selectedIndices: number[]
  bestScore: number
  computeLeaveOneOutImpacts: (itemIds: number[]) => Map<number, number>
}

export function runBuildOptimizer(params: OptimizerParams): OptimizerResult {
  const {
    candidates: C,
    conflictMask,
    synergyMatrix: syn,
    curves,
    targetShare,
    shareDeviationWeight,
    threatIntensity,
    counterWeightMultiplier,
    budget,
    maxBudget,
    targetSlots,
    maxVitalitySlots,
    maxT4Count,
  } = params

  const M = C.length
  const maxBonusBySlot = curves.map(curve => curve.at(-1)?.bonus ?? 100)

  const byCostAsc = Array.from({ length: M }, (_, idx) => idx).sort(
    (a, b) => C[a]!.item.cost - C[b]!.item.cost,
  )

  function minCostForRemaining(mask: bigint, forbid: bigint, remCount: number): number {
    if (remCount <= 0)
      return 0
    let sum = 0
    let taken = 0
    for (let p = 0; p < M && taken < remCount; p++) {
      const idx = byCostAsc[p]!
      const bit = ONE_BIT << BigInt(idx)
      if ((mask & bit) !== ZERO_MASK || (forbid & bit) !== ZERO_MASK)
        continue
      sum += C[idx]!.item.cost
      taken += 1
    }
    return taken < remCount
      ? 1e9
      : sum
  }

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
    if (k === 0)
      return -1e9

    const synTerm = 0.55 * (synSum / k)

    const gs: [number, number, number] = [g0, g1, g2]
    let invTerm = 0
    for (let c = 0; c < 3; c++) {
      const { bonus } = evaluateInvestmentBonus(curves[c]!, gs[c]!)
      invTerm += 1.65 * targetShare[c]! * (bonus / maxBonusBySlot[c]!)
      if (budget >= 14000 && gs[c]! >= INVESTMENT_SPIKE_4800)
        invTerm += 0.3
      if (budget >= 18000 && gs[c]! >= 3200 && gs[c]! < INVESTMENT_SPIKE_4800)
        invTerm -= 0.16
    }

    let ctxTerm = 0
    for (let t = 0; t < COUNTER_KEYS.length; t++) {
      const intensity = threatIntensity[t]!
      const mass = tMass[t]!
      if (intensity > 0 && mass > 0) {
        ctxTerm += 1.05 * counterWeightMultiplier * intensity * (1 - Math.exp(-2.4 * mass))
      }
    }

    const spent = g0 + g1 + g2
    const invSpent = 1 / Math.max(1, spent)
    const shareDev
      = (g0 * invSpent - targetShare[0]) ** 2
        + (g1 * invSpent - targetShare[1]) ** 2
        + (g2 * invSpent - targetShare[2]) ** 2
    const underSpend = Math.max(0, (budget * 0.88 - spent) / Math.max(1, budget))
    const slotFillBonus = 0.25 * k

    return (
      metaSum
      + synTerm
      + invTerm
      + ctxTerm
      + slotFillBonus
      - shareDeviationWeight * shareDev
      - 1.0 * underSpend
    )
  }

  // Stage A: Incremental Bitmask Beam Search - O(W * K * M) with exact remaining-slot feasibility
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
        if ((st.mask & bit) !== ZERO_MASK || (st.forbid & bit) !== ZERO_MASK)
          continue

        const ci = C[i]!
        const newSpent = st.g0 + st.g1 + st.g2 + ci.item.cost
        if (newSpent > maxBudget)
          continue
        if (ci.slotIdx === 1 && st.vitCount + 1 > maxVitalitySlots)
          continue
        if (ci.item.tier === 4 && st.t4Count + 1 > maxT4Count)
          continue
        if (ci.item.isActive && st.activeCount + 1 > MAX_ACTIVE_ITEMS)
          continue

        const newMask = st.mask | bit
        if (nextMap.has(newMask))
          continue

        const newForbid = st.forbid | conflictMask[i]!
        if (newSpent + minCostForRemaining(newMask, newForbid, remSlots) > maxBudget)
          continue

        const ng0 = st.g0 + (ci.slotIdx === 0
          ? ci.item.cost
          : 0)
        const ng1 = st.g1 + (ci.slotIdx === 1
          ? ci.item.cost
          : 0)
        const ng2 = st.g2 + (ci.slotIdx === 2
          ? ci.item.cost
          : 0)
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
          vitCount: st.vitCount + (ci.slotIdx === 1
            ? 1
            : 0),
          t4Count: st.t4Count + (ci.item.tier === 4
            ? 1
            : 0),
          activeCount: st.activeCount + (ci.item.isActive ? 1 : 0),
          tMass: nTMass,
          score: sc,
        })
      }
    }

    if (nextMap.size === 0)
      break

    const topNext = [
      ...nextMap.values(),
    ]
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
        nextState.indices.length > bestState.indices.length
        || (nextState.indices.length === bestState.indices.length && nextState.score > bestState.score)
      ) {
        bestState = nextState
      }
      return nextState
    })
  }

  // Stage B: Incremental O(1)-Delta 1-Swap Local Search - O(I * K * M)
  let current = bestState
  for (let iter = 0; iter < LOCAL_SEARCH_ITERS; iter++) {
    const k = current.indices.length
    if (k === 0)
      break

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
        if (p2 !== pos)
          baseForbid |= conflictMask[current.indices[p2]!]!
      }

      const bg0 = current.g0 - (cu.slotIdx === 0
        ? cu.item.cost
        : 0)
      const bg1 = current.g1 - (cu.slotIdx === 1
        ? cu.item.cost
        : 0)
      const bg2 = current.g2 - (cu.slotIdx === 2
        ? cu.item.cost
        : 0)
      const bMeta = current.metaSum - cu.intrinsicValue
      const bSyn = current.synSum - current.synWithState[u]!
      const bVit = current.vitCount - (cu.slotIdx === 1
        ? 1
        : 0)
      const bT4 = current.t4Count - (cu.item.tier === 4
        ? 1
        : 0)
      const bAct = current.activeCount - (cu.item.isActive ? 1 : 0)

      for (let v = 0; v < M; v++) {
        if (v === u)
          continue
        const vBit = ONE_BIT << BigInt(v)
        if ((baseMask & vBit) !== ZERO_MASK || (baseForbid & vBit) !== ZERO_MASK)
          continue

        const cv = C[v]!
        if (bg0 + bg1 + bg2 + cv.item.cost > maxBudget)
          continue
        if (cv.slotIdx === 1 && bVit + 1 > maxVitalitySlots)
          continue
        if (cv.item.tier === 4 && bT4 + 1 > maxT4Count)
          continue
        if (cv.item.isActive && bAct + 1 > MAX_ACTIVE_ITEMS)
          continue

        const ng0 = bg0 + (cv.slotIdx === 0
          ? cv.item.cost
          : 0)
        const ng1 = bg1 + (cv.slotIdx === 1
          ? cv.item.cost
          : 0)
        const ng2 = bg2 + (cv.slotIdx === 2
          ? cv.item.cost
          : 0)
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
            nVit: bVit + (cv.slotIdx === 1
              ? 1
              : 0),
            nT4: bT4 + (cv.item.tier === 4
              ? 1
              : 0),
            nAct: bAct + (cv.item.isActive ? 1 : 0),
            mask: baseMask | vBit,
            forbid: baseForbid | conflictMask[v]!,
            score: sc,
          }
        }
      }
    }

    if (!bestSwap)
      break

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

  /**
   * Local Leave-One-Out marginal impact: evaluates J(B) - J(B \ {i}) in O(K^2) with 0 API calls.
   */
  const idxById = new Map<number, number>(C.map((c, idx) => [c.item.id, idx]))

  function scoreIndexSubset(indices: number[]): number {
    const k = indices.length
    if (k === 0)
      return 0
    let metaSum = 0
    let synSum = 0
    let g0 = 0
    let g1 = 0
    let g2 = 0
    const tMass = new Float64Array(COUNTER_KEYS.length)

    for (let a = 0; a < k; a++) {
      const idxA = indices[a]!
      const ca = C[idxA]!
      metaSum += ca.intrinsicValue
      if (ca.slotIdx === 0)
        g0 += ca.item.cost
      else if (ca.slotIdx === 1)
        g1 += ca.item.cost
      else g2 += ca.item.cost
      for (let t = 0; t < COUNTER_KEYS.length; t++) {
        tMass[t] = tMass[t]! + ca.tagVec[t]!
      }
      for (let b = a + 1; b < k; b++) {
        synSum += syn[idxA * M + indices[b]!]!
      }
    }

    return scoreState(k, metaSum, synSum, g0, g1, g2, tMass)
  }

  function computeLeaveOneOutImpacts(itemIds: number[]): Map<number, number> {
    const indices: number[] = []
    for (const id of itemIds) {
      const idx = idxById.get(id)
      if (idx !== undefined && !indices.includes(idx)) {
        indices.push(idx)
      }
    }

    const impacts = new Map<number, number>()
    if (indices.length < 2)
      return impacts

    const fullScore = scoreIndexSubset(indices)
    for (let i = 0; i < indices.length; i++) {
      const removedIdx = indices[i]!
      const subset = indices.filter((_, pos) => pos !== i)
      const withoutScore = scoreIndexSubset(subset)
      // Remove the constant +0.25 slotFillBonus so marginal impact reflects true item contribution
      const delta = Number((fullScore - withoutScore - 0.25).toFixed(2))
      impacts.set(C[removedIdx]!.item.id, delta)
    }
    return impacts
  }

  return {
    selectedIndices: current.indices,
    bestScore: current.score,
    computeLeaveOneOutImpacts,
  }
}
