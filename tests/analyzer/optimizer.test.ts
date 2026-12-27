import type { CandidateItem } from '../../shared/analyzer/optimizer'
import type { CatalogItem, ItemCombatStats, ItemPairStat } from '../../shared/types/deadlock'
import { describe, expect, it } from 'vitest'
import { DEFAULT_HERO_COST_BONUSES, getCostBonusCurve } from '../../shared/analyzer/investments'
import {
  buildPairBonusLookup,
  buildSynergyMatrix,
  COUNTER_KEYS,
  runBuildOptimizer,
  SLOT_INDEX,
  SLOT_TYPES,
} from '../../shared/analyzer/optimizer'

function makeStats(partial: Partial<ItemCombatStats> = {}): ItemCombatStats {
  return {
    bulletResist: 0,
    spiritResist: 0,
    meleeResist: 0,
    bonusHealth: 0,
    bonusBaseHealthPct: 0,
    combatBarrier: 0,
    statusResist: 0,
    slowResist: 0,
    antiHealPct: 0,
    bulletShredPct: 0,
    spiritShredPct: 0,
    fireRateSlowPct: 0,
    bulletLifestealPct: 0,
    spiritLifestealPct: 0,
    healthRegen: 0,
    oocRegen: 0,
    weaponDamagePct: 0,
    fireRatePct: 0,
    spiritPower: 0,
    cooldownReductionPct: 0,
    outgoingDamageReductionPct: 0,
    isAntiCcActive: false,
    isAntiMobilityActive: false,
    isBulletImmunity: false,
    hasSelfHealEffect: false,
    ...partial,
  }
}

function makeCandidate(
  id: number,
  slotType: CatalogItem['slotType'],
  cost: number,
  intrinsicValue: number,
  stats?: Partial<ItemCombatStats>,
): CandidateItem {
  const combatStats = stats
    ? makeStats(stats)
    : undefined
  const item: CatalogItem = {
    id,
    className: `upgrade_item_${id}`,
    name: `Item ${id}`,
    slotType,
    tier: cost >= 6400
      ? 4
      : cost >= 3200
        ? 3
        : cost >= 1600
          ? 2
          : 1,
    cost,
    isActive: false,
    shopable: true,
    image: '',
    shopImage: '',
    summary: '',
    componentClasses: [],
    stats: combatStats,
  }
  return {
    item,
    slotIdx: SLOT_INDEX[slotType],
    overallPick: 0.25,
    pickRate: 0.25,
    retention: 0.9,
    flowDelta: 0.5,
    wpaLow: null,
    wpaGrade: null,
    vsDelta: 0,
    laneDelta: 0,
    metaWinRate: 52,
    matchupWinRate: null,
    sampleSize: 500,
    avgBuyTimeS: 900,
    avgNetWorthAtBuy: 18000,
    intrinsicValue,
    tagVec: new Float64Array(COUNTER_KEYS.length),
    rawTags: [],
    wr: 0.52,
    combatStats,
  }
}

describe('optimizer', () => {
  it('scores off-meta owned items via evaluationCandidatesById even when excluded from the search pool', () => {
    const searchPool = [
      makeCandidate(1, 'weapon', 3200, 0.9),
      makeCandidate(2, 'weapon', 1600, 0.8),
      makeCandidate(3, 'vitality', 3200, 0.85, { bulletResist: 25, bonusHealth: 150 }),
      makeCandidate(4, 'spirit', 1600, 0.7),
    ]
    const offMetaOwned = makeCandidate(999, 'vitality', 3200, 0.4, {
      spiritResist: 30,
      bonusHealth: 200,
    })

    const allById = new Map<number, CandidateItem>([
      ...searchPool.map(c => [c.item.id, c] as const),
      [offMetaOwned.item.id, offMetaOwned],
    ])
    const pairs: ItemPairStat[] = [
      {
        itemA: 1,
        itemB: 999,
        wins: 320,
        losses: 200,
        matches: 520,
      },
    ]
    const conflictMask = searchPool.map(() => BigInt(0))
    const curves = SLOT_TYPES.map(st => getCostBonusCurve(DEFAULT_HERO_COST_BONUSES, st))

    const opt = runBuildOptimizer({
      candidates: searchPool,
      evaluationCandidatesById: allById,
      extraPairBonus: buildPairBonusLookup(allById, pairs, 2000),
      conflictMask,
      synergyMatrix: buildSynergyMatrix(searchPool, conflictMask, pairs, 2000),
      curves,
      targetShare: [0.4, 0.35, 0.25],
      shareDeviationWeight: 1.2,
      threatIntensity: new Float64Array(COUNTER_KEYS.length),
      counterWeightMultiplier: 1,
      budget: 9600,
      maxBudget: 10400,
      targetSlots: 4,
      maxVitalitySlots: 4,
      maxT4Count: 0,
      combatContext: {
        baseMaxHealth: 1500,
        baseBulletResistPct: 0,
        baseSpiritResistPct: 0,
        incomingWeights: { bullet: 0.4, spirit: 0.6, melee: 0 },
        enemyWeightedBulletResistPct: 10,
        enemyWeightedSpiritResistPct: 10,
        outgoingDominantType: 'bullet',
        focusPressure: 1,
        economyState: 'even',
      },
    })

    const ehpWithoutOffMeta = opt.computeSubsetEhp([1, 2])
    const ehpWithOffMeta = opt.computeSubsetEhp([1, 2, 999])
    expect(ehpWithOffMeta).toBeGreaterThan(ehpWithoutOffMeta + 400)

    const loo = opt.computeLeaveOneOutImpacts([1, 2, 999])
    expect(loo.has(999)).toBe(true)
    expect(opt.scoreItemSubset([1, 2, 999])).toBeGreaterThan(opt.scoreItemSubset([1, 2]))
  })

  it('includes Vitality investment Base Health % spike in computeSubsetEhp', () => {
    const vit3200 = makeCandidate(10, 'vitality', 3200, 0.8)
    const vit1600 = makeCandidate(11, 'vitality', 1600, 0.8)
    const pool = [vit3200, vit1600]
    const conflictMask = pool.map(() => BigInt(0))
    const curves = SLOT_TYPES.map(st => getCostBonusCurve(DEFAULT_HERO_COST_BONUSES, st))

    const opt = runBuildOptimizer({
      candidates: pool,
      conflictMask,
      synergyMatrix: new Float64Array(4),
      curves,
      targetShare: [0.3, 0.4, 0.3],
      shareDeviationWeight: 1,
      threatIntensity: new Float64Array(COUNTER_KEYS.length),
      counterWeightMultiplier: 1,
      budget: 6400,
      maxBudget: 7200,
      targetSlots: 2,
      maxVitalitySlots: 4,
      maxT4Count: 0,
      combatContext: {
        baseMaxHealth: 1000,
        baseBulletResistPct: 0,
        baseSpiritResistPct: 0,
        incomingWeights: { bullet: 0.5, spirit: 0.5, melee: 0 },
        enemyWeightedBulletResistPct: 0,
        enemyWeightedSpiritResistPct: 0,
        outgoingDominantType: 'bullet',
        focusPressure: 1,
        economyState: 'even',
      },
    })

    // 3200 Vitality -> +20% Base Health = 1200 EHP; 4800 Vitality -> +38% Base Health = 1380 EHP
    expect(opt.computeSubsetEhp([10])).toBe(1200)
    expect(opt.computeSubsetEhp([10, 11])).toBe(1380)
  })

  it('handles zero-bonus curves, extreme NPMI pair probability, and empty candidate pools without NaN', () => {
    const c1 = makeCandidate(1, 'weapon', 1600, 0.8)
    const c2 = makeCandidate(2, 'spirit', 1600, 0.7)
    const pool = [c1, c2]
    const conflictMask = pool.map(() => BigInt(0))
    const zeroCurves = [
      [
        { goldThreshold: 0, bonus: 0 },
      ],
      [
        { goldThreshold: 0, bonus: 0 },
      ],
      [
        { goldThreshold: 0, bonus: 0 },
      ],
    ]
    // Pair matches === totalMatches -> pij = 1.0 (must NOT divide by 0 in -Math.log(pij))
    const extremePairs: ItemPairStat[] = [
      {
        itemA: 1,
        itemB: 2,
        wins: 500,
        losses: 500,
        matches: 1000,
      },
    ]
    const syn = buildSynergyMatrix(pool, conflictMask, extremePairs, 1000)
    for (const val of syn)
      expect(Number.isFinite(val)).toBe(true)

    const extraPairs = buildPairBonusLookup(
      new Map([
        [1, c1],
        [2, c2],
      ]),
      extremePairs,
      1000,
    )
    for (const val of extraPairs.values())
      expect(Number.isFinite(val)).toBe(true)

    const optZeroCurve = runBuildOptimizer({
      candidates: pool,
      conflictMask,
      synergyMatrix: syn,
      curves: zeroCurves,
      targetShare: [0.5, 0, 0.5],
      shareDeviationWeight: 1,
      threatIntensity: new Float64Array(COUNTER_KEYS.length),
      counterWeightMultiplier: 1,
      budget: 3200,
      maxBudget: 4000,
      targetSlots: 2,
      maxVitalitySlots: 2,
      maxT4Count: 0,
    })
    expect(Number.isFinite(optZeroCurve.bestScore)).toBe(true)
    expect(optZeroCurve.selectedIndices.length).toBeGreaterThan(0)

    const optEmpty = runBuildOptimizer({
      candidates: [],
      conflictMask: [],
      synergyMatrix: new Float64Array(0),
      curves: zeroCurves,
      targetShare: [0.4, 0.3, 0.3],
      shareDeviationWeight: 1,
      threatIntensity: new Float64Array(COUNTER_KEYS.length),
      counterWeightMultiplier: 1,
      budget: 8000,
      maxBudget: 9600,
      targetSlots: 4,
      maxVitalitySlots: 4,
      maxT4Count: 1,
    })
    expect(optEmpty.selectedIndices).toEqual([])
    expect(optEmpty.bestScore).toBe(0)
  })
})
