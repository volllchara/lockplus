import type { CatalogItem } from '../../shared/types/deadlock'
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_HERO_COST_BONUSES,
  evaluateInvestmentBonus,
  summarizeBuildInvestments,
} from '../../shared/analyzer/investments'
import { computeMedianBadge, resolveBadgeInfo } from '../../shared/analyzer/ranks'
import { areItemsInSameUpgradeChain, buildUpgradeGraph } from '../../shared/analyzer/upgrade-chains'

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

describe('upgrade-chains', () => {
  it('detects transitive ancestor-descendant upgrade conflicts', () => {
    const items: Record<number, CatalogItem> = {
      1: mockItem(1, 'upgrade_improved_spirit', 'spirit', 800, []),
      2: mockItem(2, 'upgrade_soaring_spirit', 'spirit', 1600, ['upgrade_improved_spirit']),
      3: mockItem(3, 'upgrade_boundless_spirit', 'spirit', 6400, ['upgrade_soaring_spirit']),
      4: mockItem(4, 'upgrade_extra_charge', 'spirit', 800, []),
    }

    const graph = buildUpgradeGraph(items)

    expect(areItemsInSameUpgradeChain(graph, 1, 2)).toBe(true)
    expect(areItemsInSameUpgradeChain(graph, 1, 3)).toBe(true)
    expect(areItemsInSameUpgradeChain(graph, 2, 3)).toBe(true)
    expect(areItemsInSameUpgradeChain(graph, 3, 4)).toBe(false)
  })
})

describe('ranks', () => {
  it('computes median match badge and resolves human-readable label', () => {
    const median = computeMedianBadge([84, 86, 85, 85, 83, null, 0])
    expect(median).toBe(85)

    const resolved = resolveBadgeInfo(85, {
      8: {
        tier: 8,
        name: 'Oracle',
        color: '#955138',
        images: { subrank5_webp: 'https://cdn.example/oracle5.webp' },
      },
    })
    expect(resolved.tier).toBe(8)
    expect(resolved.subrank).toBe(5)
    expect(resolved.label).toBe('Oracle V')
    expect(resolved.imageUrl).toBe('https://cdn.example/oracle5.webp')
  })
})
