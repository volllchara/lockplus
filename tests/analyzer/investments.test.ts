import type { CatalogItem } from '../../shared/types/deadlock'
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_HERO_COST_BONUSES,
  evaluateInvestmentBonus,
  summarizeBuildInvestments,
} from '../../shared/analyzer/investments'

function mockItem(
  id: number,
  className: string,
  slotType: CatalogItem['slotType'],
  cost: number,
  componentClasses: string[] = [],
): CatalogItem {
  return {
    id,
    className,
    name: className,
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
    componentClasses,
  }
}

describe('investments', () => {
  it('detects the 4,800 spike jump and dead-zone right before 4,800', () => {
    const at3200 = evaluateInvestmentBonus(DEFAULT_HERO_COST_BONUSES.weapon, 3200)
    const at4800 = evaluateInvestmentBonus(DEFAULT_HERO_COST_BONUSES.weapon, 4800)

    expect(at3200.bonus).toBe(18)
    expect(at4800.bonus).toBe(46)
    expect(at4800.bonus - at3200.bonus).toBe(28)

    const summary = summarizeBuildInvestments(
      [
        mockItem(1, 'w1', 'weapon', 3200),
        mockItem(2, 'w2', 'weapon', 1600),
        mockItem(3, 's1', 'spirit', 3200),
      ],
      DEFAULT_HERO_COST_BONUSES,
    )

    expect(summary.weapon.hitSpike4800).toBe(true)
    expect(summary.weapon.inDeadZoneBefore4800).toBe(false)
    expect(summary.weapon.spike4800Bonus).toBe(46)
    expect(summary.vitality.spike4800Bonus).toBe(38)
    expect(summary.spirit.hitSpike4800).toBe(false)
    expect(summary.spirit.inDeadZoneBefore4800).toBe(true)
    expect(summary.spirit.spike4800Bonus).toBe(38)
    expect(summary.spirit.soulsToNextThreshold).toBe(1600)
  })
})
