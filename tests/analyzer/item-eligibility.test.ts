import type { CatalogItem, MatchPlayerItem } from '../../shared/types/deadlock'
import { describe, expect, it } from 'vitest'
import {
  isCorruptedReplacementPair,
  isEventOrBrokerItem,
  isHolidayOrEventClassName,
  isStandardShopItem,
  isStreetBrawlTier5Item,
} from '../../shared/analyzer/item-eligibility'

function makeItem(overrides: Partial<CatalogItem> = {}): CatalogItem {
  return {
    id: 1,
    className: 'upgrade_bullet_armor',
    name: 'Bullet Armor',
    slotType: 'vitality',
    tier: 2,
    cost: 1600,
    isActive: false,
    shopable: true,
    image: '',
    shopImage: '',
    summary: '',
    componentClasses: [],
    ...overrides,
  }
}

describe('item-eligibility (Holiday Broker, disabled, Street Brawl T5, corrupted pairs)', () => {
  it('identifies Holiday / Christmas Broker items and excludes them from standard shop eligibility', () => {
    expect(isHolidayOrEventClassName('upgrade_christmas_present_base')).toBe(true)
    expect(isHolidayOrEventClassName('upgrade_mistletoe')).toBe(true)
    expect(isHolidayOrEventClassName('upgrade_lump_of_coal')).toBe(true)
    expect(isHolidayOrEventClassName('upgrade_bullet_armor')).toBe(false)

    const holidayGift = makeItem({
      id: 901,
      className: 'upgrade_mistletoe',
      name: 'Mistletoe',
      cost: 0,
      shopable: true,
      isEventItem: true,
    })
    const freeNonShop = makeItem({
      id: 902,
      className: 'upgrade_custom_event',
      cost: 0,
      shopable: true,
    })
    const disabledItem = makeItem({
      id: 903,
      className: 'upgrade_old_removed',
      cost: 1600,
      disabled: true,
      shopable: true,
    })
    const heroRestricted = makeItem({
      id: 904,
      className: 'upgrade_hero_exclusive',
      cost: 1600,
      isHeroRestricted: true,
    })

    expect(isEventOrBrokerItem(holidayGift)).toBe(true)
    expect(isStandardShopItem(holidayGift, 4)).toBe(false)
    expect(isStandardShopItem(freeNonShop, 4)).toBe(false)
    expect(isStandardShopItem(disabledItem, 4)).toBe(false)
    expect(isStandardShopItem(heroRestricted, 4)).toBe(false)
  })

  it('distinguishes Street Brawl Tier 5 items (tier 5 / cost 9999) from normal Tier 1-4 shop items', () => {
    const brawlT5 = makeItem({
      id: 950,
      className: 'upgrade_brawl_legendary',
      tier: 5,
      cost: 9999,
    })
    const normalT4 = makeItem({
      id: 951,
      className: 'upgrade_lucky_shot',
      tier: 4,
      cost: 6400,
    })

    expect(isStreetBrawlTier5Item(brawlT5)).toBe(true)
    expect(isStreetBrawlTier5Item(normalT4)).toBe(false)
    expect(isStandardShopItem(brawlT5, 4)).toBe(false)
    expect(isStandardShopItem(brawlT5, 5)).toBe(true)
    expect(isStandardShopItem(normalT4, 4)).toBe(true)
  })

  it('detects Broker corrupted replacement pairs within 5s and ignores unrelated sells', () => {
    const original: MatchPlayerItem = {
      itemId: 33,
      gameTimeS: 600,
      soldTimeS: 1400,
      isUpgraded: false,
    }
    const corrupted: MatchPlayerItem = {
      itemId: 33,
      gameTimeS: 1401,
      soldTimeS: 0,
      isCorrupted: true,
    }
    const normalRebuy: MatchPlayerItem = {
      itemId: 33,
      gameTimeS: 1401,
      soldTimeS: 0,
      isCorrupted: false,
    }

    expect(isCorruptedReplacementPair(original, [original, corrupted])).toBe(true)
    expect(isCorruptedReplacementPair(original, [original, normalRebuy])).toBe(false)
  })
})
