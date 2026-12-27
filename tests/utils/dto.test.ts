import type { CatalogHero, CatalogItem } from '../../shared/types/deadlock'
import { describe, expect, it } from 'vitest'
import { toHeroSummary, toItemSummary } from '../../server/utils/dto'
import { DEFAULT_HERO_COST_BONUSES } from '../../shared/analyzer/investments'

describe('hTTP DTO projection', () => {
  it('strips internal analyzer fields from CatalogHero', () => {
    const hero: CatalogHero = {
      id: 1,
      className: 'hero_atlas',
      name: 'Abrams',
      heroType: 'brawler',
      cardImage: '/card.webp',
      smallImage: '/small.webp',
      verticalImage: '/vert.webp',
      backgroundImage: '/bg.webp',
      nameSvg: '/name.svg',
      accentColor: '#ffffff',
      costBonuses: DEFAULT_HERO_COST_BONUSES,
      tags: ['Tank'],
      popularItems: { early: [], mid: [], late: [] },
    }

    const dto = toHeroSummary(hero)
    expect(dto).toEqual({
      id: 1,
      name: 'Abrams',
      cardImage: '/card.webp',
      smallImage: '/small.webp',
      backgroundImage: '/bg.webp',
      accentColor: '#ffffff',
    })
    expect('costBonuses' in dto).toBe(false)
    expect('kit' in dto).toBe(false)
    expect('popularItems' in dto).toBe(false)
  })

  it('strips internal analyzer fields from CatalogItem', () => {
    const item: CatalogItem = {
      id: 10,
      className: 'upgrade_healbane',
      name: 'Healbane',
      slotType: 'vitality',
      tier: 2,
      cost: 1600,
      isActive: false,
      shopable: true,
      image: '/img.webp',
      shopImage: '/shop.webp',
      summary: 'Anti-heal',
      componentClasses: ['upgrade_extra_health'],
      shopFilters: ['anti_heal'],
    }

    const dto = toItemSummary(item)
    expect(dto).toEqual({
      id: 10,
      name: 'Healbane',
      slotType: 'vitality',
      tier: 2,
      cost: 1600,
      isActive: false,
      image: '/img.webp',
      shopImage: '/shop.webp',
      summary: 'Anti-heal',
    })
    expect('stats' in dto).toBe(false)
    expect('componentClasses' in dto).toBe(false)
    expect('shopFilters' in dto).toBe(false)
  })
})
