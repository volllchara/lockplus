import type {
  CatalogItem,
  CostBonusStep,
  CounterThreatKey,
  ItemCombatStats,
  ItemPairStat,
  ItemSlotType,
  TacticalTag,
  WpaGradeLabel,
} from '../types/deadlock'
import { INVESTMENT_DEAD_ZONE_MIN } from '../constants/analysis-thresholds'
import { clamp } from '../utils/math'
import { evaluateInvestmentBonus, INVESTMENT_SPIKE_4800, isVitalityFlatHpCurve } from './investments'
import {
  computeAdditiveShredDpsGainPct,
  computeEffectiveHp,
  computeResistIgnoreDpsGainPct,
} from './item-stats'

export const MAX_BUILD_SLOTS = 12
const MAX_ACTIVE_ITEMS = 4
const BEAM_WIDTH = 10
const LOCAL_SEARCH_ITERS = 15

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
  stateWpaLow?: number | null
  vsDelta: number
  laneDelta: number
  metaWinRate: number | null
  matchupWinRate: number | null
  topCounteredEnemy?: {
    heroId: number
    heroName: string
    liftPct: number
  } | null
  sampleSize: number
  avgBuyTimeS: number | null
  avgNetWorthAtBuy: number | null
  intrinsicValue: number
  tagVec: Float64Array
  rawTags: TacticalTag[]
  wr: number
  combatStats?: ItemCombatStats
}

export interface OptimizerCombatContext {
  baseMaxHealth: number
  baseBulletResistPct: number
  baseSpiritResistPct: number
  incomingWeights: { bullet: number, spirit: number, melee: number }
  enemyWeightedBulletResistPct: number
  enemyWeightedSpiritResistPct: number
  outgoingDominantType: 'bullet' | 'spirit' | 'hybrid'
  focusPressure: number
  economyState: 'ahead' | 'even' | 'behind'
}

interface CombatAggregates {
  logSurvB: number
  logSurvS: number
  logSurvM: number
  bonusHp: number
  bonusBaseHpPct: number
  barrier: number
  bulletShredSum: number
  bulletIgnoreMax: number
  spiritShredSum: number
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
  combat: CombatAggregates
  synWithState: Float64Array
  score: number
}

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
  combat: CombatAggregates
  score: number
}

interface SwapMove {
  pos: number
  u: number
  v: number
  ng0: number
  ng1: number
  ng2: number
  nMeta: number
  nSyn: number
  nTMass: Float64Array
  nCombat: CombatAggregates
  nVit: number
  nT4: number
  nAct: number
  mask: bigint
  forbid: bigint
  score: number
}

interface ItemCombatVectors {
  logSurvB: Float64Array
  logSurvS: Float64Array
  logSurvM: Float64Array
  bonusHp: Float64Array
  bonusBaseHpPct: Float64Array
  barrier: Float64Array
  bulletShred: Float64Array
  bulletIgnore: Float64Array
  spiritShred: Float64Array
}

interface OptimizerRuntime {
  C: CandidateItem[]
  M: number
  conflictMask: bigint[]
  syn: Float64Array
  synergyWeight: number
  curves: CostBonusStep[][]
  maxBonusBySlot: number[]
  targetShare: [number, number, number]
  shareDeviationWeight: number
  threatIntensity: Float64Array
  counterWeightMultiplier: number
  budget: number
  maxBudget: number
  targetSlots: number
  maxVitalitySlots: number
  maxT4Count: number
  byCostAsc: number[]
  combatContext?: OptimizerCombatContext
  baseCombat: CombatAggregates
  baseEhp: number
  defNeedWeight: number
  itemVec: ItemCombatVectors
}

function toLogSurvival(resistPct: number): number {
  const frac = clamp(resistPct / 100, -0.5, 0.85)
  return Math.log(Math.max(0.15, 1 - frac))
}

function buildItemCombatVectors(candidates: CandidateItem[]): ItemCombatVectors {
  const M = candidates.length
  const vec: ItemCombatVectors = {
    logSurvB: new Float64Array(M),
    logSurvS: new Float64Array(M),
    logSurvM: new Float64Array(M),
    bonusHp: new Float64Array(M),
    bonusBaseHpPct: new Float64Array(M),
    barrier: new Float64Array(M),
    bulletShred: new Float64Array(M),
    bulletIgnore: new Float64Array(M),
    spiritShred: new Float64Array(M),
  }

  for (let i = 0; i < M; i++) {
    const s = candidates[i]!.combatStats ?? candidates[i]!.item.stats
    if (!s)
      continue
    vec.logSurvB[i] = toLogSurvival(s.bulletResist)
    vec.logSurvS[i] = toLogSurvival(s.spiritResist)
    vec.logSurvM[i] = toLogSurvival(s.meleeResist)
    vec.bonusHp[i] = s.bonusHealth
    vec.bonusBaseHpPct[i] = s.bonusBaseHealthPct
    vec.barrier[i] = s.combatBarrier
    vec.bulletShred[i] = s.bulletShredPct
    vec.bulletIgnore[i] = s.bulletResistIgnorePct ?? 0
    vec.spiritShred[i] = s.spiritShredPct
  }

  return vec
}

function addCombatItem(base: CombatAggregates, vec: ItemCombatVectors, idx: number): CombatAggregates {
  return {
    logSurvB: base.logSurvB + vec.logSurvB[idx]!,
    logSurvS: base.logSurvS + vec.logSurvS[idx]!,
    logSurvM: base.logSurvM + vec.logSurvM[idx]!,
    bonusHp: base.bonusHp + vec.bonusHp[idx]!,
    bonusBaseHpPct: base.bonusBaseHpPct + vec.bonusBaseHpPct[idx]!,
    barrier: base.barrier + vec.barrier[idx]!,
    bulletShredSum: base.bulletShredSum + vec.bulletShred[idx]!,
    bulletIgnoreMax: Math.max(base.bulletIgnoreMax, vec.bulletIgnore[idx]!),
    spiritShredSum: base.spiritShredSum + vec.spiritShred[idx]!,
  }
}

function swapCombatItem(
  cur: CombatAggregates,
  vec: ItemCombatVectors,
  removedIdx: number,
  addedIdx: number,
  remainingIndices?: number[],
): CombatAggregates {
  let bulletIgnoreMax = cur.bulletIgnoreMax
  if (vec.bulletIgnore[removedIdx]! > 0 && remainingIndices) {
    bulletIgnoreMax = vec.bulletIgnore[addedIdx]!
    for (const idx of remainingIndices) {
      if (idx !== removedIdx && vec.bulletIgnore[idx]! > bulletIgnoreMax)
        bulletIgnoreMax = vec.bulletIgnore[idx]!
    }
  }
  else {
    bulletIgnoreMax = Math.max(bulletIgnoreMax, vec.bulletIgnore[addedIdx]!)
  }
  return {
    logSurvB: cur.logSurvB - vec.logSurvB[removedIdx]! + vec.logSurvB[addedIdx]!,
    logSurvS: cur.logSurvS - vec.logSurvS[removedIdx]! + vec.logSurvS[addedIdx]!,
    logSurvM: cur.logSurvM - vec.logSurvM[removedIdx]! + vec.logSurvM[addedIdx]!,
    bonusHp: cur.bonusHp - vec.bonusHp[removedIdx]! + vec.bonusHp[addedIdx]!,
    bonusBaseHpPct: cur.bonusBaseHpPct - vec.bonusBaseHpPct[removedIdx]! + vec.bonusBaseHpPct[addedIdx]!,
    barrier: cur.barrier - vec.barrier[removedIdx]! + vec.barrier[addedIdx]!,
    bulletShredSum: cur.bulletShredSum - vec.bulletShred[removedIdx]! + vec.bulletShred[addedIdx]!,
    bulletIgnoreMax,
    spiritShredSum: cur.spiritShredSum - vec.spiritShred[removedIdx]! + vec.spiritShred[addedIdx]!,
  }
}

function addCandidateCombat(base: CombatAggregates, cand: CandidateItem): CombatAggregates {
  const s = cand.combatStats ?? cand.item.stats
  if (!s)
    return base
  return {
    logSurvB: base.logSurvB + toLogSurvival(s.bulletResist),
    logSurvS: base.logSurvS + toLogSurvival(s.spiritResist),
    logSurvM: base.logSurvM + toLogSurvival(s.meleeResist),
    bonusHp: base.bonusHp + s.bonusHealth,
    bonusBaseHpPct: base.bonusBaseHpPct + s.bonusBaseHealthPct,
    barrier: base.barrier + s.combatBarrier,
    bulletShredSum: base.bulletShredSum + s.bulletShredPct,
    bulletIgnoreMax: Math.max(base.bulletIgnoreMax, s.bulletResistIgnorePct ?? 0),
    spiritShredSum: base.spiritShredSum + s.spiritShredPct,
  }
}

function evaluateCombatEhp(
  combat: CombatAggregates,
  ctx: OptimizerCombatContext,
  vitalityBonus = 0,
  vitalityIsFlatHp = false,
): number {
  const vitalityPct = vitalityIsFlatHp ? 0 : vitalityBonus
  const vitalityFlat = vitalityIsFlatHp ? vitalityBonus : 0
  const maxHealth = Math.max(
    100,
    ctx.baseMaxHealth * (1 + (combat.bonusBaseHpPct + vitalityPct) / 100) + combat.bonusHp + vitalityFlat,
  )
  const bulletResistPct = clamp((1 - Math.exp(combat.logSurvB)) * 100, -50, 85)
  const spiritResistPct = clamp((1 - Math.exp(combat.logSurvS)) * 100, -50, 85)
  const meleeResistPct = clamp((1 - Math.exp(combat.logSurvM)) * 100, -50, 85)

  return computeEffectiveHp({
    maxHealth,
    bulletResistPct,
    spiritResistPct,
    meleeResistPct,
    barrier: combat.barrier,
    weights: ctx.incomingWeights,
  })
}

function evaluateCombatPhysicsTerm(
  rt: OptimizerRuntime,
  combat: CombatAggregates,
  vitalitySouls: number,
): number {
  const ctx = rt.combatContext
  if (!ctx)
    return 0

  const vitalityCurve = rt.curves[1]!
  const vitalityIsFlatHp = isVitalityFlatHpCurve(vitalityCurve)
  const vitalityBonus = evaluateInvestmentBonus(vitalityCurve, vitalitySouls).bonus
  const buildEhp = evaluateCombatEhp(combat, ctx, vitalityBonus, vitalityIsFlatHp)
  const ehpRatio = buildEhp / Math.max(1, rt.baseEhp)
  const ehpTerm = ehpRatio > 1
    ? rt.defNeedWeight * Math.log(ehpRatio)
    : 0

  const effBulletShred = combat.bulletShredSum > 0
    ? 42 * (1 - Math.exp(-combat.bulletShredSum / 42))
    : 0
  const effSpiritShred = combat.spiritShredSum > 0
    ? 42 * (1 - Math.exp(-combat.spiritShredSum / 42))
    : 0

  const bulletShredGain = effBulletShred > 0
    ? computeAdditiveShredDpsGainPct(ctx.enemyWeightedBulletResistPct, effBulletShred) / 100
    : 0
  const residualBulletResist = Math.max(0, ctx.enemyWeightedBulletResistPct - effBulletShred)
  const bulletIgnoreGain = combat.bulletIgnoreMax > 0
    ? computeResistIgnoreDpsGainPct(residualBulletResist, combat.bulletIgnoreMax) / 100
    : 0
  const bulletGain = bulletShredGain + bulletIgnoreGain
  const spiritGain = effSpiritShred > 0
    ? computeAdditiveShredDpsGainPct(ctx.enemyWeightedSpiritResistPct, effSpiritShred) / 100
    : 0

  const wBullet = ctx.outgoingDominantType === 'bullet'
    ? 1
    : ctx.outgoingDominantType === 'spirit'
      ? 0
      : 0.5
  const wSpirit = ctx.outgoingDominantType === 'spirit'
    ? 1
    : ctx.outgoingDominantType === 'bullet'
      ? 0
      : 0.5
  const shredTerm = 0.32 * (bulletGain * wBullet + spiritGain * wSpirit)

  return ehpTerm + shredTerm
}

function minCostForRemaining(
  rt: OptimizerRuntime,
  mask: bigint,
  forbid: bigint,
  remCount: number,
): number {
  if (remCount <= 0)
    return 0
  let sum = 0
  let taken = 0
  for (let p = 0; p < rt.M && taken < remCount; p++) {
    const idx = rt.byCostAsc[p]!
    const bit = ONE_BIT << BigInt(idx)
    if ((mask & bit) !== ZERO_MASK || (forbid & bit) !== ZERO_MASK)
      continue
    sum += rt.C[idx]!.item.cost
    taken += 1
  }
  return taken < remCount
    ? 1e9
    : sum
}

function evaluateInvestmentTerm(
  rt: OptimizerRuntime,
  gs: [number, number, number],
  applyDeadZonePenalty = true,
): number {
  let invTerm = 0
  for (let c = 0; c < 3; c++) {
    const { bonus } = evaluateInvestmentBonus(rt.curves[c]!, gs[c]!)
    invTerm += 1.65 * rt.targetShare[c]! * (bonus / rt.maxBonusBySlot[c]!)
    if (rt.budget >= 14000 && gs[c]! >= INVESTMENT_SPIKE_4800) {
      const spikeScale = rt.targetShare[c]! < 0.2
        ? clamp(rt.targetShare[c]! / 0.2, 0.25, 1)
        : 1
      invTerm += 0.3 * spikeScale
    }
    if (applyDeadZonePenalty && rt.budget >= 18000 && gs[c]! >= INVESTMENT_DEAD_ZONE_MIN && gs[c]! < INVESTMENT_SPIKE_4800)
      invTerm -= 0.16
  }
  return invTerm
}

function evaluateCounterTerm(rt: OptimizerRuntime, tMass: Float64Array): number {
  let ctxTerm = 0
  for (let t = 0; t < COUNTER_KEYS.length; t++) {
    const intensity = rt.threatIntensity[t]!
    const mass = tMass[t]!
    if (intensity > 0 && mass > 0) {
      // Softer saturation (1.75) lets strong primary counters or layered defenses beat weak incidental tags
      ctxTerm += 1.15 * rt.counterWeightMultiplier * intensity * (1 - Math.exp(-1.75 * mass))
    }
  }
  return ctxTerm
}

function scoreState(
  rt: OptimizerRuntime,
  k: number,
  metaSum: number,
  synSum: number,
  g0: number,
  g1: number,
  g2: number,
  tMass: Float64Array,
  combat: CombatAggregates,
  options?: { isIntermediateBeam?: boolean, skipUnderSpend?: boolean },
): number {
  if (k === 0)
    return -1e9

  const isIntermediate = Boolean(options?.isIntermediateBeam)
  const synTerm = rt.synergyWeight * (synSum / k)
  const invTerm = evaluateInvestmentTerm(rt, [g0, g1, g2], !isIntermediate)
  const ctxTerm = evaluateCounterTerm(rt, tMass)
  const physicsTerm = evaluateCombatPhysicsTerm(rt, combat, g1)

  const spent = g0 + g1 + g2
  const invSpent = 1 / Math.max(1, spent)
  const shareDev
    = (g0 * invSpent - rt.targetShare[0]) ** 2
      + (g1 * invSpent - rt.targetShare[1]) ** 2
      + (g2 * invSpent - rt.targetShare[2]) ** 2
  const underSpend = isIntermediate || options?.skipUnderSpend
    ? 0
    : Math.max(0, (rt.budget * 0.88 - spent) / Math.max(1, rt.budget))
  const shareWeight = isIntermediate
    ? rt.shareDeviationWeight * 0.45
    : rt.shareDeviationWeight
  const slotFillBonus = 0.25 * k

  return (
    metaSum
    + synTerm
    + invTerm
    + ctxTerm
    + physicsTerm
    + slotFillBonus
    - shareWeight * shareDev
    - 1.0 * underSpend
  )
}

function canAddCandidate(
  rt: OptimizerRuntime,
  ci: CandidateItem,
  spent: number,
  vitCount: number,
  t4Count: number,
  activeCount: number,
): boolean {
  if (spent + ci.item.cost > rt.maxBudget)
    return false
  if (ci.slotIdx === 1 && vitCount + 1 > rt.maxVitalitySlots)
    return false
  if (ci.item.tier >= 4 && t4Count + 1 > rt.maxT4Count)
    return false
  if (ci.item.isActive && activeCount + 1 > MAX_ACTIVE_ITEMS)
    return false
  return true
}

function buildBeamExpansion(
  rt: OptimizerRuntime,
  st: BeamState,
  i: number,
  step: number,
  remSlots: number,
  nextMap: Map<bigint, PendingExpansion>,
): PendingExpansion | null {
  const bit = ONE_BIT << BigInt(i)
  if ((st.mask & bit) !== ZERO_MASK || (st.forbid & bit) !== ZERO_MASK)
    return null

  const ci = rt.C[i]!
  const baseSpent = st.g0 + st.g1 + st.g2
  if (!canAddCandidate(rt, ci, baseSpent, st.vitCount, st.t4Count, st.activeCount))
    return null

  const newMask = st.mask | bit
  if (nextMap.has(newMask))
    return null

  const newForbid = st.forbid | rt.conflictMask[i]!
  if (baseSpent + ci.item.cost + minCostForRemaining(rt, newMask, newForbid, remSlots) > rt.maxBudget)
    return null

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
  const nCombat = addCombatItem(st.combat, rt.itemVec, i)
  const sc = scoreState(rt, step + 1, nMeta, nSyn, ng0, ng1, ng2, nTMass, nCombat, {
    isIntermediateBeam: remSlots > 1,
  })

  return {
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
    t4Count: st.t4Count + (ci.item.tier >= 4
      ? 1
      : 0),
    activeCount: st.activeCount + (ci.item.isActive
      ? 1
      : 0),
    tMass: nTMass,
    combat: nCombat,
    score: sc,
  }
}

function expandBeamLayer(
  rt: OptimizerRuntime,
  beam: BeamState[],
  step: number,
): Map<bigint, PendingExpansion> {
  const nextMap = new Map<bigint, PendingExpansion>()
  const remSlots = rt.targetSlots - step - 1

  for (const st of beam) {
    for (let i = 0; i < rt.M; i++) {
      const exp = buildBeamExpansion(rt, st, i, step, remSlots, nextMap)
      if (exp)
        nextMap.set(exp.mask, exp)
    }
  }

  return nextMap
}

function materializeBeamState(rt: OptimizerRuntime, exp: PendingExpansion): BeamState {
  const nextSynWith = new Float64Array(exp.parent.synWithState)
  const rowOffset = exp.added * rt.M
  for (let c = 0; c < rt.M; c++) {
    nextSynWith[c] = nextSynWith[c]! + rt.syn[rowOffset + c]!
  }
  return {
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
    combat: exp.combat,
    synWithState: nextSynWith,
    score: exp.score,
  }
}

function runBeamSearchForSlotCount(rt: OptimizerRuntime, slotCount: number): BeamState {
  const effectiveRt = slotCount === rt.targetSlots
    ? rt
    : { ...rt, targetSlots: slotCount }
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
      combat: { ...effectiveRt.baseCombat },
      synWithState: new Float64Array(effectiveRt.M),
      score: -1e9,
    },
  ]
  let bestState = beam[0]!

  for (let step = 0; step < effectiveRt.targetSlots; step++) {
    const nextMap = expandBeamLayer(effectiveRt, beam, step)
    if (nextMap.size === 0)
      break

    const topNext = [
      ...nextMap.values(),
    ]
      .sort((a, b) => b.score - a.score)
      .slice(0, BEAM_WIDTH)

    beam = topNext.map((exp) => {
      const nextState = materializeBeamState(effectiveRt, exp)
      if (
        nextState.indices.length > bestState.indices.length
        || (nextState.indices.length === bestState.indices.length && nextState.score > bestState.score)
      ) {
        bestState = nextState
      }
      return nextState
    })
  }

  return bestState
}

function runBeamSearch(rt: OptimizerRuntime): BeamState {
  let best = runBeamSearchForSlotCount(rt, rt.targetSlots)
  // If hard minCostForRemaining pruned all branches at targetSlots, gracefully step down to largest feasible build
  for (let slots = rt.targetSlots - 1; best.indices.length === 0 && slots >= 1; slots--)
    best = runBeamSearchForSlotCount(rt, slots)
  return best
}

interface SwapBaseContext {
  pos: number
  u: number
  cu: CandidateItem
  baseMask: bigint
  baseForbid: bigint
  bg0: number
  bg1: number
  bg2: number
  bMeta: number
  bSyn: number
  bVit: number
  bT4: number
  bAct: number
}

function buildSwapBaseContext(rt: OptimizerRuntime, current: BeamState, pos: number): SwapBaseContext {
  const k = current.indices.length
  const u = current.indices[pos]!
  const cu = rt.C[u]!
  let baseForbid = ZERO_MASK
  for (let p2 = 0; p2 < k; p2++) {
    if (p2 !== pos)
      baseForbid |= rt.conflictMask[current.indices[p2]!]!
  }
  return {
    pos,
    u,
    cu,
    baseMask: current.mask ^ (ONE_BIT << BigInt(u)),
    baseForbid,
    bg0: current.g0 - (cu.slotIdx === 0
      ? cu.item.cost
      : 0),
    bg1: current.g1 - (cu.slotIdx === 1
      ? cu.item.cost
      : 0),
    bg2: current.g2 - (cu.slotIdx === 2
      ? cu.item.cost
      : 0),
    bMeta: current.metaSum - cu.intrinsicValue,
    bSyn: current.synSum - current.synWithState[u]!,
    bVit: current.vitCount - (cu.slotIdx === 1
      ? 1
      : 0),
    bT4: current.t4Count - (cu.item.tier >= 4
      ? 1
      : 0),
    bAct: current.activeCount - (cu.item.isActive
      ? 1
      : 0),
  }
}

function evaluateSwapCandidate(
  rt: OptimizerRuntime,
  current: BeamState,
  base: SwapBaseContext,
  v: number,
  thresholdScore: number,
  scratchTMass: Float64Array,
): SwapMove | null {
  if (v === base.u)
    return null
  const vBit = ONE_BIT << BigInt(v)
  if ((base.baseMask & vBit) !== ZERO_MASK || (base.baseForbid & vBit) !== ZERO_MASK)
    return null

  const cv = rt.C[v]!
  const baseSpent = base.bg0 + base.bg1 + base.bg2
  if (!canAddCandidate(rt, cv, baseSpent, base.bVit, base.bT4, base.bAct))
    return null

  const ng0 = base.bg0 + (cv.slotIdx === 0
    ? cv.item.cost
    : 0)
  const ng1 = base.bg1 + (cv.slotIdx === 1
    ? cv.item.cost
    : 0)
  const ng2 = base.bg2 + (cv.slotIdx === 2
    ? cv.item.cost
    : 0)
  const nMeta = base.bMeta + cv.intrinsicValue
  const nSyn = base.bSyn + (current.synWithState[v]! - rt.syn[base.u * rt.M + v]!)
  for (let t = 0; t < COUNTER_KEYS.length; t++) {
    scratchTMass[t] = current.tMass[t]! - base.cu.tagVec[t]! + cv.tagVec[t]!
  }
  const nCombat = swapCombatItem(current.combat, rt.itemVec, base.u, v, current.indices)
  const sc = scoreState(rt, current.indices.length, nMeta, nSyn, ng0, ng1, ng2, scratchTMass, nCombat)
  if (sc <= thresholdScore)
    return null

  return {
    pos: base.pos,
    u: base.u,
    v,
    ng0,
    ng1,
    ng2,
    nMeta,
    nSyn,
    nTMass: new Float64Array(scratchTMass),
    nCombat,
    nVit: base.bVit + (cv.slotIdx === 1
      ? 1
      : 0),
    nT4: base.bT4 + (cv.item.tier >= 4
      ? 1
      : 0),
    nAct: base.bAct + (cv.item.isActive
      ? 1
      : 0),
    mask: base.baseMask | vBit,
    forbid: base.baseForbid | rt.conflictMask[v]!,
    score: sc,
  }
}

function findBestSwapForSlot(
  rt: OptimizerRuntime,
  current: BeamState,
  pos: number,
  thresholdScore: number,
  scratchTMass: Float64Array,
): SwapMove | null {
  const base = buildSwapBaseContext(rt, current, pos)
  let best: SwapMove | null = null
  let bestScore = thresholdScore

  for (let v = 0; v < rt.M; v++) {
    const move = evaluateSwapCandidate(rt, current, base, v, bestScore, scratchTMass)
    if (move) {
      best = move
      bestScore = move.score
    }
  }

  return best
}

function applySwapMove(rt: OptimizerRuntime, current: BeamState, move: SwapMove): BeamState {
  const nextIndices = [...current.indices]
  nextIndices[move.pos] = move.v
  const nextSynWith = new Float64Array(current.synWithState)
  const uRow = move.u * rt.M
  const vRow = move.v * rt.M
  for (let c = 0; c < rt.M; c++) {
    nextSynWith[c] = nextSynWith[c]! - rt.syn[uRow + c]! + rt.syn[vRow + c]!
  }
  return {
    indices: nextIndices,
    mask: move.mask,
    forbid: move.forbid,
    metaSum: move.nMeta,
    synSum: move.nSyn,
    g0: move.ng0,
    g1: move.ng1,
    g2: move.ng2,
    vitCount: move.nVit,
    t4Count: move.nT4,
    activeCount: move.nAct,
    tMass: move.nTMass,
    combat: move.nCombat,
    synWithState: nextSynWith,
    score: move.score,
  }
}

interface TwoOptPairBase {
  baseMask: bigint
  baseForbid: bigint
  g: [number, number, number]
  baseSpent: number
  vitCount: number
  t4Count: number
  activeCount: number
}

function buildTwoOptPairBase(
  rt: OptimizerRuntime,
  current: BeamState,
  p1: number,
  p2: number,
): TwoOptPairBase {
  const u1 = current.indices[p1]!
  const u2 = current.indices[p2]!
  const cu1 = rt.C[u1]!
  const cu2 = rt.C[u2]!
  let baseForbid = ZERO_MASK
  for (let q = 0; q < current.indices.length; q++) {
    if (q !== p1 && q !== p2)
      baseForbid |= rt.conflictMask[current.indices[q]!]!
  }
  const g: [number, number, number] = [current.g0, current.g1, current.g2]
  g[cu1.slotIdx] = g[cu1.slotIdx]! - cu1.item.cost
  g[cu2.slotIdx] = g[cu2.slotIdx]! - cu2.item.cost
  const vitDrop = Number(cu1.slotIdx === 1) + Number(cu2.slotIdx === 1)
  const t4Drop = Number(cu1.item.tier >= 4) + Number(cu2.item.tier >= 4)
  const actDrop = Number(cu1.item.isActive) + Number(cu2.item.isActive)

  return {
    baseMask: current.mask ^ (ONE_BIT << BigInt(u1)) ^ (ONE_BIT << BigInt(u2)),
    baseForbid,
    g,
    baseSpent: g[0] + g[1] + g[2],
    vitCount: current.vitCount - vitDrop,
    t4Count: current.t4Count - t4Drop,
    activeCount: current.activeCount - actDrop,
  }
}

function materializeFullBeamState(
  rt: OptimizerRuntime,
  indices: number[],
  mask: bigint,
  forbid: bigint,
  g: [number, number, number],
  counts: { vitCount: number, t4Count: number, activeCount: number },
  minScore: number,
): BeamState | null {
  const k = indices.length
  let nMeta = 0
  let nSyn = 0
  const nTMass = new Float64Array(COUNTER_KEYS.length)
  let nCombat: CombatAggregates = { ...rt.baseCombat }

  for (let i = 0; i < k; i++) {
    const idxI = indices[i]!
    const ci = rt.C[idxI]!
    nMeta += ci.intrinsicValue
    for (let t = 0; t < COUNTER_KEYS.length; t++)
      nTMass[t] = nTMass[t]! + ci.tagVec[t]!
    nCombat = addCombatItem(nCombat, rt.itemVec, idxI)
    for (let j = i + 1; j < k; j++)
      nSyn += rt.syn[idxI * rt.M + indices[j]!]!
  }

  const score = scoreState(rt, k, nMeta, nSyn, g[0], g[1], g[2], nTMass, nCombat)
  if (score <= minScore)
    return null

  const nextSynWith = new Float64Array(rt.M)
  for (const idxI of indices) {
    const row = idxI * rt.M
    for (let c = 0; c < rt.M; c++)
      nextSynWith[c] = nextSynWith[c]! + rt.syn[row + c]!
  }

  return {
    indices,
    mask,
    forbid,
    metaSum: nMeta,
    synSum: nSyn,
    g0: g[0],
    g1: g[1],
    g2: g[2],
    vitCount: counts.vitCount,
    t4Count: counts.t4Count,
    activeCount: counts.activeCount,
    tMass: nTMass,
    combat: nCombat,
    synWithState: nextSynWith,
    score,
  }
}

function tryTwoOptSecondCandidate(params: {
  rt: OptimizerRuntime
  current: BeamState
  base: TwoOptPairBase
  p1: number
  p2: number
  v1: number
  v1Bit: bigint
  v2: number
  forbid1: bigint
  spent1: number
  vit1: number
  t41: number
  act1: number
  minScore: number
}): BeamState | null {
  const { rt, current, base, p1, p2, v1, v1Bit, v2, forbid1, spent1, vit1, t41, act1, minScore } = params
  const v2Bit = ONE_BIT << BigInt(v2)
  if ((forbid1 & v2Bit) !== ZERO_MASK)
    return null
  const cv1 = rt.C[v1]!
  const cv2 = rt.C[v2]!
  if (!canAddCandidate(rt, cv2, spent1, vit1, t41, act1))
    return null

  const nextIndices = [...current.indices]
  nextIndices[p1] = v1
  nextIndices[p2] = v2
  const g: [number, number, number] = [base.g[0], base.g[1], base.g[2]]
  g[cv1.slotIdx] = g[cv1.slotIdx]! + cv1.item.cost
  g[cv2.slotIdx] = g[cv2.slotIdx]! + cv2.item.cost
  return materializeFullBeamState(
    rt,
    nextIndices,
    base.baseMask | v1Bit | v2Bit,
    forbid1 | rt.conflictMask[v2]!,
    g,
    {
      vitCount: vit1 + Number(cv2.slotIdx === 1),
      t4Count: t41 + Number(cv2.item.tier >= 4),
      activeCount: act1 + Number(cv2.item.isActive),
    },
    minScore,
  )
}

function findBestReplacementPairForSlots(params: {
  rt: OptimizerRuntime
  current: BeamState
  base: TwoOptPairBase
  p1: number
  p2: number
  replacements: number[]
  minScore: number
}): BeamState | null {
  const { rt, current, base, p1, p2, replacements } = params
  let best: BeamState | null = null
  let bestScore = params.minScore

  for (let a = 0; a < replacements.length; a++) {
    const v1 = replacements[a]!
    const v1Bit = ONE_BIT << BigInt(v1)
    const cv1 = rt.C[v1]!
    if ((base.baseForbid & v1Bit) !== ZERO_MASK || !canAddCandidate(rt, cv1, base.baseSpent, base.vitCount, base.t4Count, base.activeCount))
      continue

    const forbid1 = base.baseForbid | rt.conflictMask[v1]!
    const spent1 = base.baseSpent + cv1.item.cost
    const vit1 = base.vitCount + Number(cv1.slotIdx === 1)
    const t41 = base.t4Count + Number(cv1.item.tier >= 4)
    const act1 = base.activeCount + Number(cv1.item.isActive)

    for (let b = a + 1; b < replacements.length; b++) {
      const candidateState = tryTwoOptSecondCandidate({
        rt,
        current,
        base,
        p1,
        p2,
        v1,
        v1Bit,
        v2: replacements[b]!,
        forbid1,
        spent1,
        vit1,
        t41,
        act1,
        minScore: bestScore,
      })
      if (candidateState) {
        best = candidateState
        bestScore = candidateState.score
      }
    }
  }
  return best
}

function tryBudgetPairedTwoOptSwap(rt: OptimizerRuntime, current: BeamState): BeamState | null {
  const k = current.indices.length
  if (k < 2 || rt.M < 4)
    return null

  const replacements = Array.from({ length: rt.M }, (_, i) => i)
    .filter(i => (current.mask & (ONE_BIT << BigInt(i))) === ZERO_MASK && rt.C[i]!.item.tier >= 2 && rt.C[i]!.item.tier <= 3)
    .sort((a, b) => rt.C[b]!.intrinsicValue - rt.C[a]!.intrinsicValue)
    .slice(0, 12)
  if (replacements.length < 2)
    return null

  let bestPairState: BeamState | null = null
  let bestScore = current.score + 1e-4

  for (let p1 = 0; p1 < k; p1++) {
    if (rt.C[current.indices[p1]!]!.item.tier < 3)
      continue
    for (let p2 = p1 + 1; p2 < k; p2++) {
      const base = buildTwoOptPairBase(rt, current, p1, p2)
      const better = findBestReplacementPairForSlots({
        rt,
        current,
        base,
        p1,
        p2,
        replacements,
        minScore: bestScore,
      })
      if (better) {
        bestPairState = better
        bestScore = better.score
      }
    }
  }
  return bestPairState
}

function runLocalSearch(rt: OptimizerRuntime, initial: BeamState): BeamState {
  let current = initial
  // Re-evaluate final beam state with exact final-step score before local search
  if (current.indices.length > 0) {
    current = {
      ...current,
      score: scoreState(
        rt,
        current.indices.length,
        current.metaSum,
        current.synSum,
        current.g0,
        current.g1,
        current.g2,
        current.tMass,
        current.combat,
      ),
    }
  }
  const scratchTMass = new Float64Array(COUNTER_KEYS.length)
  for (let iter = 0; iter < LOCAL_SEARCH_ITERS; iter++) {
    const k = current.indices.length
    if (k === 0)
      break

    let bestMove: SwapMove | null = null
    let bestScore = current.score + 1e-6

    for (let pos = 0; pos < k; pos++) {
      const candidate = findBestSwapForSlot(rt, current, pos, bestScore, scratchTMass)
      if (candidate) {
        bestMove = candidate
        bestScore = candidate.score
      }
    }

    if (bestMove) {
      current = applySwapMove(rt, current, bestMove)
      continue
    }

    const paired = tryBudgetPairedTwoOptSwap(rt, current)
    if (!paired)
      break
    current = paired
  }
  return current
}

function pairLookupKey(idA: number, idB: number): string {
  return idA < idB
    ? `${idA}:${idB}`
    : `${idB}:${idA}`
}

function logit(p: number): number {
  const safe = clamp(p, 0.05, 0.95)
  return Math.log(safe / (1 - safe))
}

function sigmoid(x: number): number {
  return 1 / (1 + Math.exp(-x))
}

function computePairSynergyValue(
  ci: CandidateItem,
  cj: CandidateItem,
  pair: ItemPairStat,
  totalMatches: number,
  heroBaselineWr = 0.5,
): number {
  const pi = Math.max(1e-4, ci.overallPick)
  const pj = Math.max(1e-4, cj.overallPick)
  const pij = Math.min(pi, pj, Math.max(1e-5, pair.matches / totalMatches))
  const npmi = pij >= 0.9999
    ? (pi >= 0.9999 && pj >= 0.9999
        ? 0
        : 1)
    : clamp(Math.log(pij / (pi * pj)) / -Math.log(pij), -1, 1)

  const pairWr = pair.matches > 0
    ? pair.wins / pair.matches
    : heroBaselineWr
  // Log-odds independence centered on hero's baseline winrate (eliminates 0.5 bias on 45%/55% WR heroes)
  const expectedIndependentWr = sigmoid(logit(ci.wr) + logit(cj.wr) - logit(heroBaselineWr))
  const excessWr = clamp(pairWr - expectedIndependentWr, -0.03, 0.03)
  const conf = pair.matches / (pair.matches + 150)

  return conf * (npmi * 0.45 + excessWr * 3.5)
}

function lookupSubsetPairSynergy(
  rt: OptimizerRuntime,
  idA: number,
  idB: number,
  idxA: number | undefined,
  idxB: number | undefined,
  extraPairBonus: Map<string, number>,
): number {
  if (idxA !== undefined && idxB !== undefined)
    return rt.syn[idxA * rt.M + idxB]!
  return extraPairBonus.get(pairLookupKey(idA, idB)) ?? 0
}

function evaluateCandidateSubset(
  rt: OptimizerRuntime,
  subset: CandidateItem[],
  idxById: Map<number, number>,
  extraPairBonus: Map<string, number>,
  options?: { skipUnderSpend?: boolean },
): { score: number, combat: CombatAggregates, vitalitySouls: number } {
  const k = subset.length
  if (k === 0) {
    return {
      score: 0,
      combat: { ...rt.baseCombat },
      vitalitySouls: 0,
    }
  }

  let metaSum = 0
  let synSum = 0
  const slotSouls: [number, number, number] = [0, 0, 0]
  const tMass = new Float64Array(COUNTER_KEYS.length)
  let combat: CombatAggregates = { ...rt.baseCombat }

  for (let a = 0; a < k; a++) {
    const ca = subset[a]!
    const idxA = idxById.get(ca.item.id)
    metaSum += ca.intrinsicValue
    slotSouls[ca.slotIdx]! += ca.item.cost

    for (let t = 0; t < COUNTER_KEYS.length; t++)
      tMass[t] = tMass[t]! + ca.tagVec[t]!

    combat = idxA !== undefined
      ? addCombatItem(combat, rt.itemVec, idxA)
      : addCandidateCombat(combat, ca)

    for (let b = a + 1; b < k; b++) {
      const cb = subset[b]!
      synSum += lookupSubsetPairSynergy(rt, ca.item.id, cb.item.id, idxA, idxById.get(cb.item.id), extraPairBonus)
    }
  }

  return {
    score: scoreState(rt, k, metaSum, synSum, slotSouls[0], slotSouls[1], slotSouls[2], tMass, combat, options),
    combat,
    vitalitySouls: slotSouls[1],
  }
}

/**
 * Computes pairwise item pair bonus using NPMI + log-odds excess winrate.
 * Uses `overallPick` (strictly same denominator as `pair.matches / totalMatches`) to avoid
 * downward NPMI bias on mid/late items.
 */
export function buildSynergyMatrix(
  candidates: CandidateItem[],
  conflictMask: bigint[],
  pairStats: ItemPairStat[],
  totalMatches: number,
  heroBaselineWr = 0.5,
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

    const val = computePairSynergyValue(candidates[i]!, candidates[j]!, pair, totalMatches, heroBaselineWr)
    syn[i * M + j] = val
    syn[j * M + i] = val
  }

  return syn
}

export function buildPairBonusLookup(
  candidatesById: Map<number, CandidateItem>,
  pairStats: ItemPairStat[],
  totalMatches: number,
  heroBaselineWr = 0.5,
  areConflicting?: (idA: number, idB: number) => boolean,
  skipInPoolIds?: ReadonlySet<number>,
): Map<string, number> {
  const lookup = new Map<string, number>()
  if (pairStats.length === 0 || totalMatches <= 0)
    return lookup

  for (const pair of pairStats) {
    if (pair.itemA === pair.itemB)
      continue
    if (skipInPoolIds && skipInPoolIds.has(pair.itemA) && skipInPoolIds.has(pair.itemB))
      continue
    if (areConflicting?.(pair.itemA, pair.itemB))
      continue
    const ci = candidatesById.get(pair.itemA)
    const cj = candidatesById.get(pair.itemB)
    if (!ci || !cj)
      continue
    lookup.set(
      pairLookupKey(pair.itemA, pair.itemB),
      computePairSynergyValue(ci, cj, pair, totalMatches, heroBaselineWr),
    )
  }

  return lookup
}

interface OptimizerParams {
  candidates: CandidateItem[]
  evaluationCandidatesById?: Map<number, CandidateItem>
  extraPairBonus?: Map<string, number>
  conflictMask: bigint[]
  synergyMatrix: Float64Array
  synergyWeight?: number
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
  combatContext?: OptimizerCombatContext
}

interface OptimizerResult {
  selectedIndices: number[]
  bestScore: number
  computeLeaveOneOutImpacts: (itemIds: number[]) => Map<number, number>
  scoreItemSubset: (itemIds: number[]) => number
  computeSubsetEhp: (itemIds: number[]) => number
}

export function runBuildOptimizer(params: OptimizerParams): OptimizerResult {
  const M = params.candidates.length
  const ctx = params.combatContext
  const baseCombat: CombatAggregates = {
    logSurvB: toLogSurvival(ctx?.baseBulletResistPct ?? 0),
    logSurvS: toLogSurvival(ctx?.baseSpiritResistPct ?? 0),
    logSurvM: 0,
    bonusHp: 0,
    bonusBaseHpPct: 0,
    barrier: 0,
    bulletShredSum: 0,
    bulletIgnoreMax: 0,
    spiritShredSum: 0,
  }
  const baseEhp = ctx
    ? evaluateCombatEhp(baseCombat, ctx, 0, isVitalityFlatHpCurve(params.curves[1]!))
    : 1000
  const defNeedWeight = ctx
    ? clamp(
        0.18
        + (ctx.focusPressure - 1) * 0.14
        + (ctx.economyState === 'behind'
          ? 0.08
          : 0),
        0.12,
        0.42,
      )
    : 0

  const rt: OptimizerRuntime = {
    C: params.candidates,
    M,
    conflictMask: params.conflictMask,
    syn: params.synergyMatrix,
    synergyWeight: params.synergyWeight ?? 0.55,
    curves: params.curves,
    maxBonusBySlot: params.curves.map(curve => Math.max(1, curve.at(-1)?.bonus ?? 100)),
    targetShare: params.targetShare,
    shareDeviationWeight: params.shareDeviationWeight,
    threatIntensity: params.threatIntensity,
    counterWeightMultiplier: params.counterWeightMultiplier,
    budget: params.budget,
    maxBudget: params.maxBudget,
    targetSlots: params.targetSlots,
    maxVitalitySlots: params.maxVitalitySlots,
    maxT4Count: params.maxT4Count,
    byCostAsc: Array.from({ length: M }, (_, idx) => idx).sort(
      (a, b) => params.candidates[a]!.item.cost - params.candidates[b]!.item.cost,
    ),
    combatContext: ctx,
    baseCombat,
    baseEhp,
    defNeedWeight,
    itemVec: buildItemCombatVectors(params.candidates),
  }

  const beamBest = runBeamSearch(rt)
  const finalState = runLocalSearch(rt, beamBest)
  const idxById = new Map<number, number>(rt.C.map((c, idx) => [c.item.id, idx]))
  const extraPairBonus = params.extraPairBonus ?? new Map<string, number>()

  function resolveUniqueCandidates(itemIds: number[]): CandidateItem[] {
    const seen = new Set<number>()
    const subset: CandidateItem[] = []
    for (const id of itemIds) {
      if (seen.has(id))
        continue
      seen.add(id)
      const idx = idxById.get(id)
      const cand = idx !== undefined
        ? rt.C[idx]
        : params.evaluationCandidatesById?.get(id)
      if (cand)
        subset.push(cand)
    }
    return subset
  }

  function computeLeaveOneOutImpacts(itemIds: number[]): Map<number, number> {
    const subset = resolveUniqueCandidates(itemIds)
    const impacts = new Map<number, number>()
    if (subset.length < 2)
      return impacts

    // Evaluate both full and leave-one-out without underSpend so removing a mediocre T4 is not inflated by budget drop
    const fullScore = evaluateCandidateSubset(rt, subset, idxById, extraPairBonus, { skipUnderSpend: true }).score
    for (let i = 0; i < subset.length; i++) {
      const removed = subset[i]!
      const without = subset.filter((_, pos) => pos !== i)
      const withoutScore = evaluateCandidateSubset(rt, without, idxById, extraPairBonus, { skipUnderSpend: true }).score
      const delta = Number((fullScore - withoutScore - 0.25).toFixed(2))
      impacts.set(removed.item.id, delta)
    }
    return impacts
  }

  function scoreItemSubset(itemIds: number[]): number {
    const subset = resolveUniqueCandidates(itemIds)
    return evaluateCandidateSubset(rt, subset, idxById, extraPairBonus).score
  }

  function computeSubsetEhp(itemIds: number[]): number {
    if (!rt.combatContext)
      return 0
    const subset = resolveUniqueCandidates(itemIds)
    const { combat, vitalitySouls } = evaluateCandidateSubset(rt, subset, idxById, extraPairBonus)
    const vitalityCurve = rt.curves[1]!
    const vitalityBonus = evaluateInvestmentBonus(vitalityCurve, vitalitySouls).bonus
    return evaluateCombatEhp(combat, rt.combatContext, vitalityBonus, isVitalityFlatHpCurve(vitalityCurve))
  }

  return {
    selectedIndices: finalState.indices,
    bestScore: finalState.indices.length > 0
      ? finalState.score
      : 0,
    computeLeaveOneOutImpacts,
    scoreItemSubset,
    computeSubsetEhp,
  }
}
