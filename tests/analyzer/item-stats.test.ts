import type { RawAbilityAssetLike } from '../../shared/analyzer/item-stats'
import type { CatalogHero, CatalogItem } from '../../shared/types/deadlock'
import { describe, expect, it } from 'vitest'
import { DEFAULT_HERO_COST_BONUSES } from '../../shared/analyzer/investments'
import {
  combineAntiHealStack,
  combineMultiplicativeResists,
  computeAdditiveShredDpsGainPct,
  computeEffectiveHp,
  computeResistIgnoreDpsGainPct,
  deriveHeroKitProfile,
  extractItemCombatStats,
} from '../../shared/analyzer/item-stats'
import {
  getItemTags,
  getWeightedCounterTags,
  isHighMobilityOrChannelHero,
  isHighSustainHero,
} from '../../shared/analyzer/item-tags'

function makeCatalogItem(className: string, rawProps: Record<string, { value: string | number, usage_flags?: string[] }>, extra?: { shopFilters?: string[], isActive?: boolean }): CatalogItem {
  const stats = extractItemCombatStats({
    class_name: className,
    is_active_item: extra?.isActive ?? false,
    shop_filters: extra?.shopFilters,
    properties: rawProps,
  })
  return {
    id: 1,
    className,
    name: className,
    slotType: 'vitality',
    tier: 4,
    cost: 6400,
    isActive: extra?.isActive ?? false,
    shopable: true,
    image: '',
    shopImage: '',
    summary: '',
    componentClasses: [],
    shopFilters: extra?.shopFilters,
    stats,
  }
}

describe('item-stats math primitives', () => {
  it('stacks resistances multiplicatively matching Deadlock diminishing returns', () => {
    expect(combineMultiplicativeResists([30, 30])).toBe(51)
    expect(combineMultiplicativeResists([35, 20])).toBe(48)
    expect(combineMultiplicativeResists([0, 0])).toBe(0)
  })

  it('stacks anti-heal multiplicatively across distinct ally sources', () => {
    expect(combineAntiHealStack([40, 40])).toBe(64)
    expect(combineAntiHealStack([70, 40])).toBe(82)
    expect(combineAntiHealStack([])).toBe(0)
  })

  it('computes EHP accurately for mixed damage profiles and barriers', () => {
    const ehp = computeEffectiveHp({
      maxHealth: 2000,
      bulletResistPct: 50,
      spiritResistPct: 0,
      barrier: 300,
      weights: { bullet: 0.5, spirit: 0.5, melee: 0 },
    })
    // effDamageMult = 0.5 * 0.5 + 0.5 * 1.0 = 0.75 -> 2000 / 0.75 + 300 = 2967
    expect(ehp).toBe(2967)
  })

  it('computes additive resist shred DPS gain accurately against high and low armor', () => {
    // Target at 50% resist (0.50x dmg) shredded by -20% -> 30% resist (0.70x dmg) -> +40% DPS
    expect(computeAdditiveShredDpsGainPct(50, 20)).toBe(40)
    // Target at 0% resist (1.00x dmg) shredded by -20% -> -20% resist (1.20x dmg) -> +20% DPS
    expect(computeAdditiveShredDpsGainPct(0, 20)).toBe(20)
  })
})

describe('extractItemCombatStats and data-driven tags', () => {
  it('guards self-penalties on Cheat Death and Golden Goose Egg from false counter tagging', () => {
    const cheatDeath = makeCatalogItem('upgrade_cheat_death', {
      BonusHealth: { value: '200' },
      BulletResist: { value: '15' },
      DeathImmunityDuration: { value: '4.5' },
      HealAmpReceivePenaltyPercent: { value: '-60' },
      HealAmpRegenPenaltyPercent: { value: '-60' },
    })
    expect(cheatDeath.stats?.antiHealPct).toBe(0)
    expect(getItemTags(cheatDeath)).not.toContain('anti_heal')

    const gooseEgg = makeCatalogItem('upgrade_goose_egg', {
      BonusGoldPerMinute: { value: '80' },
      OutgoingDamagePenaltyPercent: { value: '-12' },
    })
    expect(gooseEgg.stats?.outgoingDamageReductionPct).toBe(0)
    expect(getWeightedCounterTags(gooseEgg)).toEqual([])
  })

  it('auto-detects Spirit Burn anti-heal, Crippling Headshot triple threat, and Plated Armor deflection', () => {
    const spiritBurn = makeCatalogItem('upgrade_spirit_burn', {
      HealAmpReceivePenaltyPercent: { value: '-70' },
    })
    expect(spiritBurn.stats?.antiHealPct).toBe(70)
    expect(getWeightedCounterTags(spiritBurn)).toContainEqual({ tag: 'anti_heal', weight: 1 })

    const crippling = makeCatalogItem('upgrade_banshee_slugs', {
      BulletArmorReduction: { value: '-16' },
      TechArmorDamageReduction: { value: '-16' },
      HealAmpReceivePenaltyPercent: { value: '-40' },
    })
    const cripplingTags = getItemTags(crippling)
    expect(cripplingTags).toContain('bullet_shred')
    expect(cripplingTags).toContain('spirit_shred')
    expect(cripplingTags).toContain('anti_heal')

    const plated = makeCatalogItem('upgrade_deflecting_armor', {
      DeflectionPercent: { value: '30' },
      BonusHealth: { value: '130' },
    })
    expect(plated.stats?.bulletResist).toBe(30)
    expect(getWeightedCounterTags(plated).find(t => t.tag === 'bullet_defense')?.weight).toBeGreaterThanOrEqual(0.95)
  })

  it('discounts ConditionallyApplied active resists compared to permanent passive resists', () => {
    const warpStone = makeCatalogItem('upgrade_warp_stone', {
      BulletResist: {
        value: '30',
        usage_flags: ['ConditionallyApplied'],
      },
    }, { isActive: true })
    const bulletResilience = makeCatalogItem('upgrade_improved_bullet_armor', {
      BulletResist: {
        value: '30',
        usage_flags: ['IntrinsicallyProvidedInAbility'],
      },
    })

    expect(warpStone.stats!.bulletResist).toBeLessThan(bulletResilience.stats!.bulletResist)
    expect(getItemTags(warpStone)).not.toContain('bullet_defense')
    expect(getItemTags(bulletResilience)).toContain('bullet_defense')
  })

  it('does not falsely tag reworked Ballistic Enchantment as bullet_shred', () => {
    const ballistic = makeCatalogItem('upgrade_bulletshredimbue', {
      WeaponPowerPerStack: { value: '10' },
    })
    expect(getItemTags(ballistic)).not.toContain('bullet_shred')
    expect(getItemTags('upgrade_bulletshredimbue')).not.toContain('bullet_shred')
  })
})

describe('deriveHeroKitProfile and hero trait classification', () => {
  it('avoids false sustain match on Health properties and detects flight/sustain kits accurately', () => {
    const abilities = new Map<string, RawAbilityAssetLike>([
      [
        'citadel_ability_hornet_leap',
        {
          id: 1,
          class_name: 'citadel_ability_hornet_leap',
          behaviours: ['CITADEL_ABILITY_BEHAVIOR_CHANNELLED', 'CITADEL_ABILITY_BEHAVIOR_MOVEMENT'],
          properties: {
            MaxFlyHeight: { value: '1720' },
          },
        },
      ],
      [
        'citadel_ability_hornet_snipe',
        {
          id: 2,
          class_name: 'citadel_ability_hornet_snipe',
          behaviours: [],
          properties: {
            LowHealthEnemyDamageBonus: { value: '90' },
            LowHealthEnemyThresholdPct: { value: '50' },
          },
        },
      ],
      [
        'citadel_ability_bull_heal',
        {
          id: 3,
          class_name: 'citadel_ability_bull_heal',
          behaviours: [],
          properties: {
            HealingFactor: { value: '70' },
          },
        },
      ],
      [
        'citadel_ability_passive_beefy',
        {
          id: 4,
          class_name: 'citadel_ability_passive_beefy',
          behaviours: [],
          properties: {
            RegenIncomingDamagePercent: { value: '13' },
          },
        },
      ],
    ])

    const vindictaKit = deriveHeroKitProfile({
      class_name: 'hero_hornet',
      hero_type: 'marksman',
      tags: ['Sniper', 'Soaring'],
      items: { signature1: 'citadel_ability_hornet_leap', signature4: 'citadel_ability_hornet_snipe' },
      starting_stats: {
        max_health: { value: 650 },
      },
    }, abilities)
    expect(vindictaKit.hasHighSustainKit).toBe(false)
    expect(vindictaKit.hasHighMobilityOrChannelKit).toBe(true)

    const abramsKit = deriveHeroKitProfile({
      class_name: 'hero_atlas',
      hero_type: 'brawler',
      tags: ['Tank', 'Brawler'],
      items: { signature1: 'citadel_ability_bull_heal', signature3: 'citadel_ability_passive_beefy' },
      starting_stats: {
        max_health: { value: 850 },
        bullet_armor_damage_reduction: { value: 10 },
      },
    }, abilities)
    expect(abramsKit.hasHighSustainKit).toBe(true)
    expect(abramsKit.baseBulletResist).toBe(10)
  })

  it('recognizes real Valve hero class_names (hero_frank, hero_nano, hero_forge, hero_synth) in fallback mode', () => {
    const makeHero = (className: string): CatalogHero => ({
      id: 1,
      className,
      name: className,
      heroType: null,
      cardImage: '',
      smallImage: '',
      verticalImage: '',
      backgroundImage: '',
      nameSvg: null,
      accentColor: null,
      costBonuses: DEFAULT_HERO_COST_BONUSES,
    })

    expect(isHighSustainHero(makeHero('hero_frank'))).toBe(true)
    expect(isHighSustainHero(makeHero('hero_forge'))).toBe(true)
    expect(isHighMobilityOrChannelHero(makeHero('hero_nano'))).toBe(true)
    expect(isHighMobilityOrChannelHero(makeHero('hero_synth'))).toBe(true)
  })

  it('guards zero incoming weights in computeEffectiveHp and symmetric resist clamps in shred DPS gain', () => {
    expect(computeEffectiveHp({
      maxHealth: 1500,
      bulletResistPct: 0,
      spiritResistPct: 0,
      barrier: 200,
      weights: { bullet: 0, spirit: 0, melee: 0 },
    })).toBe(1700)

    // Extreme resist / negative resist must never produce negative DPS gain from positive shred
    expect(computeAdditiveShredDpsGainPct(95, 5)).toBeGreaterThanOrEqual(0)
    expect(computeAdditiveShredDpsGainPct(-60, 10)).toBeGreaterThanOrEqual(0)
  })

  it('does not misclassify plain max_health shopFilters as sustain_source', () => {
    const plainHpItem: CatalogItem = {
      id: 999,
      className: 'upgrade_plain_hp',
      name: 'Extra Health Test',
      image: '',
      shopImage: '',
      summary: '',
      slotType: 'vitality',
      tier: 1,
      cost: 800,
      isActive: false,
      shopable: true,
      shopFilters: ['max_health', 'health'],
      componentClasses: [],
    }
    expect(getItemTags(plainHpItem)).not.toContain('sustain_source')
  })

  it('preserves signed negative resists/HP penalties, caps multiplicative resist at 85%, and models AP Rounds resist-ignore separately', () => {
    const glassCannon = extractItemCombatStats({
      class_name: 'upgrade_glass_cannon',
      properties: {
        BonusBaseHealth: { value: '-15' },
        BulletResist: { value: '-10' },
      },
    })
    expect(glassCannon.bonusBaseHealthPct).toBe(-15)
    expect(glassCannon.bulletResist).toBe(-10)

    // Resist cap aligned with Deadlock's 85% effective ceiling
    expect(combineMultiplicativeResists([60, 60, 60])).toBeLessThanOrEqual(85)

    // Armor Piercing Rounds ignores enemy bullet resist (0% DPS gain vs 0% armor, positive vs stacked armor)
    const apRounds = extractItemCombatStats({
      class_name: 'upgrade_aprounds',
      properties: {
        ProcChance: { value: '60' },
      },
    })
    expect(apRounds.bulletShredPct).toBe(0)
    expect(apRounds.bulletResistIgnorePct).toBeGreaterThan(0)
    expect(computeResistIgnoreDpsGainPct(0, 60)).toBe(0)
    expect(computeResistIgnoreDpsGainPct(40, 60)).toBeGreaterThan(30)
  })
})
