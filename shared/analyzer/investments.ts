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
import { isStandardShopItem, isStreetBrawlTier5Item } from './item-eligibility'

export { INVESTMENT_SPIKE_4800 }

/**
 * Default fallback Deadlock investment curves (post-Shop Rework) if hero metadata omits `cost_bonuses`.
 */
export const DEFAULT_HERO_COST_BONUSES: HeroCostBonuses = {
  weapon: [
    { goldThreshold: 800, bonus: 7 },
    { goldThreshold: 1600, bonus: 9 },
    { goldThreshold: 2400, bonus: 13 },
    { goldThreshold: 3200, bonus: 20 },
    { goldThreshold: 4800, bonus: 49 },
    { goldThreshold: 7200, bonus: 60 },
    { goldThreshold: 9600, bonus: 80 },
    { goldThreshold: 16000, bonus: 95 },
    { goldThreshold: 22400, bonus: 115 },
    { goldThreshold: 28800, bonus: 135 },
  ],
  vitality: [
    { goldThreshold: 800, bonus: 9 },
    { goldThreshold: 1600, bonus: 12 },
    { goldThreshold: 2400, bonus: 15 },
    { goldThreshold: 3200, bonus: 20 },
    { goldThreshold: 4800, bonus: 38 },
    { goldThreshold: 7200, bonus: 44 },
    { goldThreshold: 9600, bonus: 50 },
    { goldThreshold: 16000, bonus: 56 },
    { goldThreshold: 22400, bonus: 62 },
    { goldThreshold: 28800, bonus: 68 },
  ],
  spirit: [
    { goldThreshold: 800, bonus: 7 },
    { goldThreshold: 1600, bonus: 11 },
    { goldThreshold: 2400, bonus: 15 },
    { goldThreshold: 3200, bonus: 19 },
    { goldThreshold: 4800, bonus: 38 },
    { goldThreshold: 7200, bonus: 52 },
    { goldThreshold: 9600, bonus: 64 },
    { goldThreshold: 16000, bonus: 76 },
    { goldThreshold: 22400, bonus: 89 },
    { goldThreshold: 28800, bonus: 101 },
  ],
}

/**
 * Detects whether a Vitality investment curve stores flat HP bonuses (e.g. +525..+1400 HP)
 * rather than `% Base Health` bonuses (e.g. +9%..+68%).
 */
export function isVitalityFlatHpCurve(curve: CostBonusStep[]): boolean {
  const maxBonus = curve.reduce((m, s) => Math.max(m, s.bonus), 0)
  return maxBonus > 120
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

  const seenIds = new Set<number>()
  for (const item of items) {
    if (seenIds.has(item.id) || !isStandardShopItem(item, 4) || isStreetBrawlTier5Item(item))
      continue
    seenIds.add(item.id)
    totals[item.slotType].souls += item.cost
    totals[item.slotType].count += 1
  }

  const buildStat = (slotType: ItemSlotType): CategoryInvestmentStat => {
    const curve = getCostBonusCurve(heroBonuses, slotType)
    const { souls, count } = totals[slotType]
    const { bonus, currentThreshold, nextThreshold } = evaluateInvestmentBonus(curve, souls)
    const { bonus: spike4800Bonus } = evaluateInvestmentBonus(curve, INVESTMENT_SPIKE_4800)
    const bonusUnit = slotType === 'spirit'
      ? ''
      : slotType === 'vitality' && isVitalityFlatHpCurve(curve)
        ? ' HP'
        : '%'

    return {
      slotType,
      souls,
      slotCount: count,
      bonusValue: bonus,
      bonusUnit,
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
