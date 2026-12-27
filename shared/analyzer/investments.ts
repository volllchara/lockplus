import type {
  CatalogItem,
  CategoryInvestmentStat,
  CostBonusStep,
  HeroCostBonuses,
  ItemSlotType,
} from '../types/deadlock'

import {
  INVESTMENT_DEAD_ZONE_MIN,
  INVESTMENT_SPIKE_4800,
} from '../constants/analysis-thresholds'

export { INVESTMENT_SPIKE_4800 }

/**
 * Default fallback Deadlock investment curves (post-Shop Rework) if hero metadata omits `cost_bonuses`.
 */
export const DEFAULT_HERO_COST_BONUSES: HeroCostBonuses = {
  weapon: [
    { goldThreshold: 800, bonus: 9 },
    { goldThreshold: 1600, bonus: 12 },
    { goldThreshold: 2400, bonus: 15 },
    { goldThreshold: 3200, bonus: 18 },
    { goldThreshold: 4800, bonus: 46 },
    { goldThreshold: 6400, bonus: 54 },
    { goldThreshold: 8000, bonus: 62 },
    { goldThreshold: 11200, bonus: 74 },
    { goldThreshold: 16000, bonus: 86 },
    { goldThreshold: 22400, bonus: 100 },
    { goldThreshold: 28800, bonus: 115 },
  ],
  vitality: [
    { goldThreshold: 800, bonus: 9 },
    { goldThreshold: 1600, bonus: 12 },
    { goldThreshold: 2400, bonus: 15 },
    { goldThreshold: 3200, bonus: 20 },
    { goldThreshold: 4800, bonus: 38 },
    { goldThreshold: 6400, bonus: 42 },
    { goldThreshold: 8000, bonus: 46 },
    { goldThreshold: 11200, bonus: 50 },
    { goldThreshold: 16000, bonus: 54 },
    { goldThreshold: 22400, bonus: 60 },
    { goldThreshold: 28800, bonus: 66 },
  ],
  spirit: [
    { goldThreshold: 800, bonus: 7 },
    { goldThreshold: 1600, bonus: 11 },
    { goldThreshold: 2400, bonus: 15 },
    { goldThreshold: 3200, bonus: 19 },
    { goldThreshold: 4800, bonus: 38 },
    { goldThreshold: 6400, bonus: 45 },
    { goldThreshold: 8000, bonus: 52 },
    { goldThreshold: 11200, bonus: 59 },
    { goldThreshold: 16000, bonus: 66 },
    { goldThreshold: 22400, bonus: 75 },
    { goldThreshold: 28800, bonus: 100 },
  ],
}

export function getCostBonusCurve(
  heroBonuses: HeroCostBonuses | undefined,
  slotType: ItemSlotType,
): CostBonusStep[] {
  const curve = heroBonuses?.[slotType]
  return curve && curve.length > 0
    ? curve
    : DEFAULT_HERO_COST_BONUSES[slotType]
}

export function evaluateInvestmentBonus(curve: CostBonusStep[], souls: number): {
  bonus: number
  currentThreshold: number
  nextThreshold: number | null
} {
  let bonus = 0
  let currentThreshold = 0
  let nextThreshold: number | null = null

  for (const step of curve) {
    if (souls >= step.goldThreshold) {
      bonus = step.bonus
      currentThreshold = step.goldThreshold
    }
    else {
      nextThreshold = step.goldThreshold
      break
    }
  }

  return { bonus, currentThreshold, nextThreshold }
}

export function summarizeBuildInvestments(
  items: CatalogItem[],
  heroBonuses: HeroCostBonuses | undefined,
): Record<ItemSlotType, CategoryInvestmentStat> {
  const totals: Record<ItemSlotType, { souls: number, count: number }> = {
    weapon: { souls: 0, count: 0 },
    vitality: { souls: 0, count: 0 },
    spirit: { souls: 0, count: 0 },
  }

  for (const item of items) {
    totals[item.slotType].souls += item.cost
    totals[item.slotType].count += 1
  }

  const buildStat = (slotType: ItemSlotType): CategoryInvestmentStat => {
    const curve = getCostBonusCurve(heroBonuses, slotType)
    const { souls, count } = totals[slotType]
    const { bonus, currentThreshold, nextThreshold } = evaluateInvestmentBonus(curve, souls)
    const { bonus: spike4800Bonus } = evaluateInvestmentBonus(curve, INVESTMENT_SPIKE_4800)

    return {
      slotType,
      souls,
      slotCount: count,
      bonusValue: bonus,
      bonusUnit: slotType === 'spirit'
        ? ''
        : '%',
      currentThreshold,
      nextThreshold,
      soulsToNextThreshold: nextThreshold !== null
        ? nextThreshold - souls
        : null,
      spike4800Bonus,
      hitSpike4800: souls >= INVESTMENT_SPIKE_4800,
      inDeadZoneBefore4800: souls >= INVESTMENT_DEAD_ZONE_MIN && souls < INVESTMENT_SPIKE_4800,
    }
  }

  return {
    weapon: buildStat('weapon'),
    vitality: buildStat('vitality'),
    spirit: buildStat('spirit'),
  }
}
