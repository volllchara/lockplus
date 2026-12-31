import type { CatalogHero, CatalogItem, CounterThreatKey, ItemCombatStats, TacticalTag } from '../types/deadlock'
import { clamp } from '../utils/math'

export interface WeightedCounterTag {
  tag: CounterThreatKey
  weight: number
}

/**
 * Fallback tactical counter weights used only when `CatalogItem.stats` is absent
 * (e.g. lightweight unit test fixtures). Keep aligned with current KV3 definitions.
 */
const LEGACY_ITEM_COUNTER_WEIGHTS: Record<string, WeightedCounterTag[]> = {
  // Anti-heal
  upgrade_healbane: [
    { tag: 'anti_heal', weight: 0.85 },
  ],
  upgrade_toxic_bullets: [
    { tag: 'anti_heal', weight: 0.88 },
  ],
  upgrade_rupture: [
    { tag: 'anti_heal', weight: 0.92 },
  ], // Decay
  upgrade_spirit_burn: [
    { tag: 'anti_heal', weight: 1.0 },
  ],
  upgrade_inhibitor: [
    { tag: 'anti_heal', weight: 0.72 },
    { tag: 'bullet_defense', weight: 0.72 },
    { tag: 'spirit_defense', weight: 0.65 },
  ],
  upgrade_banshee_slugs: [
    { tag: 'bullet_shred', weight: 0.92 },
    { tag: 'spirit_shred', weight: 0.88 },
    { tag: 'anti_heal', weight: 0.82 },
  ], // Crippling Headshot

  // Spirit Defense
  upgrade_spirit_bubble: [
    { tag: 'spirit_defense', weight: 0.65 },
  ], // Spirit Shielding
  upgrade_magic_shield: [
    { tag: 'spirit_defense', weight: 0.55 },
  ], // Enchanter's Emblem
  upgrade_tech_purge: [
    { tag: 'spirit_defense', weight: 0.92 },
  ], // Spirit Resilience
  upgrade_spellbreaker: [
    { tag: 'spirit_defense', weight: 1.0 },
    { tag: 'anti_cc', weight: 0.72 },
  ],
  upgrade_absorbing_armor: [
    { tag: 'spirit_defense', weight: 0.9 },
  ], // Witchmail
  upgrade_counterspell: [
    { tag: 'spirit_defense', weight: 0.78 },
    { tag: 'anti_cc', weight: 0.72 },
  ],
  upgrade_diviners_kevlar: [
    { tag: 'spirit_defense', weight: 0.72 },
    { tag: 'bullet_defense', weight: 0.72 },
  ],
  upgrade_divine_barrier: [
    { tag: 'spirit_defense', weight: 0.65 },
    { tag: 'bullet_defense', weight: 0.65 },
    { tag: 'anti_cc', weight: 0.7 },
  ],

  // Bullet Defense
  upgrade_weapon_shielding: [
    { tag: 'bullet_defense', weight: 0.68 },
  ],
  upgrade_regenerating_bullet_shield: [
    { tag: 'bullet_defense', weight: 0.72 },
  ], // Battle Vest
  upgrade_return_fire: [
    { tag: 'bullet_defense', weight: 0.68 },
  ],
  upgrade_improved_bullet_armor: [
    { tag: 'bullet_defense', weight: 0.92 },
  ], // Bullet Resilience
  upgrade_metal_skin: [
    { tag: 'bullet_defense', weight: 0.96 },
  ],
  upgrade_deflecting_armor: [
    { tag: 'bullet_defense', weight: 1.0 },
  ], // Plated Armor
  upgrade_reinforcing_casings: [
    { tag: 'bullet_defense', weight: 0.78 },
  ], // Escalating Resilience
  upgrade_juggernaut: [
    { tag: 'bullet_defense', weight: 0.85 },
    { tag: 'melee_defense', weight: 0.78 },
    { tag: 'anti_cc', weight: 0.62 },
  ],
  upgrade_withering_whip: [
    { tag: 'bullet_defense', weight: 0.6 },
    { tag: 'bullet_shred', weight: 0.68 },
  ], // Rusted Barrel
  upgrade_greater_withering_whip: [
    { tag: 'bullet_defense', weight: 0.82 },
    { tag: 'bullet_shred', weight: 0.82 },
    { tag: 'anti_mobility', weight: 0.75 },
  ], // Disarming Hex
  upgrade_suppressor: [
    { tag: 'bullet_defense', weight: 0.62 },
  ],
  upgrade_colossus: [
    { tag: 'bullet_defense', weight: 0.85 },
    { tag: 'spirit_defense', weight: 0.85 },
    { tag: 'melee_defense', weight: 0.75 },
  ],

  // Melee Defense
  upgrade_melee_rebuttal: [
    { tag: 'melee_defense', weight: 0.95 },
  ],

  // Anti-CC & Debuff Removal
  upgrade_debuff_reducer: [
    { tag: 'anti_cc', weight: 0.68 },
  ],
  upgrade_vex_barrier: [
    { tag: 'anti_cc', weight: 0.68 },
  ], // Reactive Barrier
  upgrade_reduce_debuff_duration: [
    { tag: 'anti_cc', weight: 0.9 },
  ], // Dispel Magic
  upgrade_unstoppable: [
    { tag: 'anti_cc', weight: 1.0 },
  ],
  upgrade_auto_cleanse: [
    { tag: 'anti_cc', weight: 0.95 },
  ], // Indomitable
  upgrade_self_bubble: [
    { tag: 'anti_cc', weight: 0.82 },
    { tag: 'spirit_defense', weight: 0.7 },
  ], // Ethereal Shift

  // Bullet Resist Shred / Armor Pierce
  upgrade_bullet_resist_shredder: [
    { tag: 'bullet_shred', weight: 0.72 },
  ],
  upgrade_bullet_armor_reduction_aura: [
    { tag: 'bullet_shred', weight: 0.82 },
  ], // Hunter's Aura
  upgrade_aprounds: [
    { tag: 'bullet_shred', weight: 1.0 },
  ], // Armor Piercer
  upgrade_headshot_booster2: [
    { tag: 'bullet_shred', weight: 0.68 },
  ], // Weakening Headshot
  upgrade_hollow_point_rounds: [
    { tag: 'bullet_shred', weight: 0.74 },
  ], // Hollow Point

  // Spirit Resist Shred
  upgrade_magic_vulnerability: [
    { tag: 'spirit_shred', weight: 0.72 },
  ],
  upgrade_tech_defense_shredders: [
    { tag: 'spirit_shred', weight: 0.78 },
  ], // Spirit Shredder
  upgrade_spellslinger_headshots: [
    { tag: 'spirit_shred', weight: 0.86 },
  ], // Spirit Rend
  upgrade_escalating_exposure: [
    { tag: 'spirit_shred', weight: 1.0 },
  ],
  upgrade_spirit_sap: [
    { tag: 'spirit_shred', weight: 0.76 },
  ],
  upgrade_spirit_snatch: [
    { tag: 'spirit_shred', weight: 0.82 },
  ],
  upgrade_focus_lens: [
    { tag: 'spirit_shred', weight: 0.75 },
    { tag: 'anti_mobility', weight: 0.82 },
  ],

  // Anti-mobility / Anti-air / Anti-channel
  upgrade_containment: [
    { tag: 'anti_mobility', weight: 0.76 },
  ], // Slowing Hex
  upgrade_target_stun: [
    { tag: 'anti_mobility', weight: 0.95 },
  ], // Knockdown
  upgrade_targeted_silence: [
    { tag: 'anti_mobility', weight: 0.86 },
  ], // Silence Wave
  upgrade_glitch: [
    { tag: 'anti_mobility', weight: 1.0 },
    { tag: 'anti_heal', weight: 0.45 },
  ], // Cursed Relic
  upgrade_phantom_strike: [
    { tag: 'anti_mobility', weight: 0.86 },
  ],
  upgrade_aoe_root: [
    { tag: 'anti_mobility', weight: 0.82 },
  ], // Vortex Web
  upgrade_proc_silence: [
    { tag: 'anti_mobility', weight: 0.86 },
  ], // Silencer
}

const SUSTAIN_SOURCE_CLASSES = new Set<string>([
  'upgrade_medic_bullets',
  'upgrade_lifestrike_gauntlets',
  'upgrade_vampire',
  'upgrade_health_stealing_magic',
  'upgrade_healing_booster',
  'upgrade_restorative_locket',
  'upgrade_health_nova',
  'upgrade_rescue_beam',
  'upgrade_chonky',
  'upgrade_resonant_healing',
  'upgrade_damage_recycler',
  'upgrade_siphon_bullets',
  'upgrade_surging_power',
  'upgrade_healbuff',
  'upgrade_mystic_regeneration',
  'upgrade_infuser',
])

const HIGH_MOBILITY_OR_CHANNEL_HEROES = new Set<string>([
  'hero_hornet',
  'hero_orion',
  'hero_gigawatt',
  'hero_haze',
  'hero_lash',
  'hero_yamato',
  'hero_bebop',
  'hero_synth', // Pocket
  'hero_viscous',
  'hero_nano', // Calico
  'hero_mirage',
  'hero_dynamo',
  'hero_krill',
  'hero_viper', // Vyper
  'hero_drifter',
  'hero_vampirebat', // Mina
])

const HIGH_SUSTAIN_HEROES = new Set<string>([
  'hero_atlas',
  'hero_ghost',
  'hero_inferno',
  'hero_kelvin',
  'hero_krill',
  'hero_dynamo',
  'hero_forge', // McGinnis
  'hero_shiv',
  'hero_nurse',
  'hero_frank', // Victor
  'hero_tengu', // Ivy
  'hero_bookworm', // Paige
])

const SHOP_FILTER_RULES: Array<{ match: RegExp, tag: CounterThreatKey, weight: number }> = [
  { match: /anti_heal|healing_reduc|heal_reduc/i, tag: 'anti_heal', weight: 0.72 },
  { match: /spirit_resist|spirit_armor|tech_resist/i, tag: 'spirit_defense', weight: 0.68 },
  { match: /bullet_resist|bullet_armor|weapon_resist/i, tag: 'bullet_defense', weight: 0.68 },
  { match: /melee_resist|melee_parry/i, tag: 'melee_defense', weight: 0.75 },
  { match: /debuff|cleanse|unstoppable|cc_resist|anti_cc/i, tag: 'anti_cc', weight: 0.72 },
  { match: /bullet_shred|armor_pierce|bullet_resist_shred/i, tag: 'bullet_shred', weight: 0.7 },
  { match: /spirit_shred|spirit_resist_shred/i, tag: 'spirit_shred', weight: 0.7 },
  { match: /silence|stun|grounded|disarm|knockdown|root|curse|immobilize/i, tag: 'anti_mobility', weight: 0.72 },
]

const SUSTAIN_FILTER_RE = /lifesteal|heal(?!th)|regen|sustain/i

const ACTIVE_ANTI_CC_WEIGHTS: Record<string, number> = {
  upgrade_unstoppable: 1.0,
  upgrade_auto_cleanse: 0.95,
  upgrade_reduce_debuff_duration: 0.9,
  upgrade_self_bubble: 0.82,
  upgrade_counterspell: 0.75,
  upgrade_divine_barrier: 0.72,
  upgrade_vex_barrier: 0.68,
  upgrade_cloak_of_opportunity: 0.72,
}

const ACTIVE_ANTI_MOBILITY_WEIGHTS: Record<string, number> = {
  upgrade_glitch: 1.0,
  upgrade_target_stun: 0.95,
  upgrade_targeted_silence: 0.88,
  upgrade_proc_silence: 0.86,
  upgrade_phantom_strike: 0.86,
  upgrade_focus_lens: 0.82,
  upgrade_aoe_root: 0.82,
  upgrade_greater_withering_whip: 0.78,
  upgrade_containment: 0.76,
  upgrade_arctic_blast: 0.72,
  upgrade_capacitor: 0.72,
}

export const ACTIVE_ANTI_CC_CLASSES: ReadonlySet<string> = new Set(Object.keys(ACTIVE_ANTI_CC_WEIGHTS))

export const ACTIVE_ANTI_MOBILITY_CLASSES: ReadonlySet<string> = new Set(Object.keys(ACTIVE_ANTI_MOBILITY_WEIGHTS))

const BARRIER_DEFENSE_EXTRAS: Record<string, { bullet?: number, spirit?: number }> = {
  upgrade_weapon_shielding: { bullet: 0.68 },
  upgrade_spirit_bubble: { spirit: 0.68 },
  upgrade_divine_barrier: { bullet: 0.65, spirit: 0.65 },
  upgrade_diviners_kevlar: { bullet: 0.72, spirit: 0.72 },
  upgrade_return_fire: { bullet: 0.68 },
  upgrade_self_bubble: { spirit: 0.72 },
  upgrade_counterspell: { spirit: 0.78 },
  upgrade_colossus: { bullet: 0.85, spirit: 0.85 },
  upgrade_greater_withering_whip: { bullet: 0.82 },
}

function addWeight(map: Map<CounterThreatKey, number>, tag: CounterThreatKey, weight: number): void {
  const prev = map.get(tag) ?? 0
  if (weight > prev)
    map.set(tag, Number(clamp(weight, 0, 1).toFixed(2)))
}

function deriveDefensiveTagsFromStats(
  className: string,
  stats: ItemCombatStats,
  weights: Map<CounterThreatKey, number>,
): void {
  const bulletScore = stats.bulletResist
    + stats.fireRateSlowPct * 0.45
    + stats.outgoingDamageReductionPct * 0.5
    + (stats.isBulletImmunity ? 28 : 0)
  // Exclude Cursed Relic's generic outgoing debuff from masquerading as a pure bullet/spirit armor slot
  const isPureDefensiveReduction = stats.outgoingDamageReductionPct >= 25 && className !== 'upgrade_glitch'
  if (stats.bulletResist >= 18 || stats.fireRateSlowPct >= 20 || isPureDefensiveReduction || stats.isBulletImmunity) {
    addWeight(weights, 'bullet_defense', clamp(0.42 + bulletScore / 52, 0.55, 1.0))
  }

  const spiritScore = stats.spiritResist + stats.outgoingDamageReductionPct * 0.5
  if (stats.spiritResist >= 18 || isPureDefensiveReduction) {
    addWeight(weights, 'spirit_defense', clamp(0.42 + spiritScore / 52, 0.55, 1.0))
  }

  const barrierExtra = BARRIER_DEFENSE_EXTRAS[className]
  if (barrierExtra?.bullet)
    addWeight(weights, 'bullet_defense', barrierExtra.bullet)
  if (barrierExtra?.spirit)
    addWeight(weights, 'spirit_defense', barrierExtra.spirit)

  if (className === 'upgrade_melee_rebuttal') {
    addWeight(weights, 'melee_defense', 0.95)
  }
  else if (stats.meleeResist >= 14) {
    addWeight(weights, 'melee_defense', clamp(0.48 + stats.meleeResist / 50, 0.58, 0.95))
  }
}

function deriveUtilityTagsFromStats(
  className: string,
  stats: ItemCombatStats,
  weights: Map<CounterThreatKey, number>,
): void {
  if (stats.antiHealPct >= 15) {
    addWeight(weights, 'anti_heal', clamp(0.45 + stats.antiHealPct / 85, 0.58, 1.0))
  }
  if (className === 'upgrade_glitch') {
    addWeight(weights, 'anti_heal', 0.45)
  }

  const activeAntiCc = ACTIVE_ANTI_CC_WEIGHTS[className]
  if (activeAntiCc !== undefined) {
    addWeight(weights, 'anti_cc', activeAntiCc)
  }
  else if (stats.isAntiCcActive) {
    addWeight(weights, 'anti_cc', 0.78)
  }
  if (stats.statusResist >= 15) {
    addWeight(weights, 'anti_cc', clamp(0.48 + stats.statusResist / 65, 0.58, 0.92))
  }

  const effectiveBulletShred = Math.max(stats.bulletShredPct, stats.bulletResistIgnorePct ?? 0)
  if (effectiveBulletShred >= 6) {
    addWeight(weights, 'bullet_shred', clamp(0.52 + effectiveBulletShred / 28, 0.6, 1.0))
  }
  if (stats.spiritShredPct >= 6) {
    addWeight(weights, 'spirit_shred', clamp(0.52 + stats.spiritShredPct / 28, 0.6, 1.0))
  }

  const activeMobility = ACTIVE_ANTI_MOBILITY_WEIGHTS[className]
  if (activeMobility !== undefined) {
    addWeight(weights, 'anti_mobility', activeMobility)
  }
  else if (stats.isAntiMobilityActive) {
    addWeight(weights, 'anti_mobility', 0.74)
  }
}

function deriveWeightsFromStats(className: string, stats: ItemCombatStats): WeightedCounterTag[] {
  const weights = new Map<CounterThreatKey, number>()
  deriveDefensiveTagsFromStats(className, stats, weights)
  deriveUtilityTagsFromStats(className, stats, weights)
  return [
    ...weights.entries(),
  ].map(([tag, weight]) => ({ tag, weight }))
}

function deriveWeightsFromFilters(shopFilters?: string[]): WeightedCounterTag[] {
  if (!shopFilters || shopFilters.length === 0)
    return []
  const derived = new Map<CounterThreatKey, number>()
  for (const filter of shopFilters) {
    for (const rule of SHOP_FILTER_RULES) {
      if (rule.match.test(filter)) {
        addWeight(derived, rule.tag, rule.weight)
      }
    }
  }
  return [
    ...derived.entries(),
  ].map(([tag, weight]) => ({ tag, weight }))
}

/**
 * Returns weighted tactical counter tags for a Deadlock item.
 * Primary source: KV3-derived `item.stats` (auto-adapts to patches).
 * Fallback: cleaned legacy map + `shopFilters` for synthetic fixtures without `stats`.
 */
export function getWeightedCounterTags(
  itemOrClassName: CatalogItem | string,
  shopFilters?: string[],
): WeightedCounterTag[] {
  if (typeof itemOrClassName !== 'string') {
    if (itemOrClassName.stats) {
      return deriveWeightsFromStats(itemOrClassName.className, itemOrClassName.stats)
    }
    return getWeightedCounterTags(itemOrClassName.className, itemOrClassName.shopFilters)
  }

  const manual = LEGACY_ITEM_COUNTER_WEIGHTS[itemOrClassName]
  if (manual && manual.length > 0)
    return manual
  return deriveWeightsFromFilters(shopFilters)
}

export function getItemTags(
  itemOrClassName: CatalogItem | string,
  shopFilters?: string[],
  precomputedWeighted?: WeightedCounterTag[],
): TacticalTag[] {
  const weighted = precomputedWeighted ?? getWeightedCounterTags(itemOrClassName, shopFilters)
  const tags: TacticalTag[] = weighted.map(entry => entry.tag)

  if (typeof itemOrClassName !== 'string' && itemOrClassName.stats) {
    const { hasSelfHealEffect, antiHealPct } = itemOrClassName.stats
    if (hasSelfHealEffect && antiHealPct < 30) {
      tags.push('sustain_source')
    }
    return tags
  }

  const className = typeof itemOrClassName === 'string'
    ? itemOrClassName
    : itemOrClassName.className
  const filters = typeof itemOrClassName === 'string'
    ? shopFilters
    : itemOrClassName.shopFilters
  const isSustainByFilter
    = Boolean(filters?.some(f => SUSTAIN_FILTER_RE.test(f)))
      && !tags.includes('anti_heal')
  if (SUSTAIN_SOURCE_CLASSES.has(className) || isSustainByFilter) {
    tags.push('sustain_source')
  }
  return tags
}

export function isHighSustainHero(hero: CatalogHero | undefined): boolean {
  if (!hero)
    return false
  return Boolean(hero.kit?.hasHighSustainKit) || HIGH_SUSTAIN_HEROES.has(hero.className)
}

export function isHighMobilityOrChannelHero(hero: CatalogHero | undefined): boolean {
  if (!hero)
    return false
  if (hero.kit)
    return hero.kit.hasHighMobilityOrChannelKit
  return HIGH_MOBILITY_OR_CHANNEL_HEROES.has(hero.className)
}
