import type { CounterThreatKey, TacticalTag } from '../types/deadlock'

export interface WeightedCounterTag {
  tag: CounterThreatKey
  weight: number
}

/**
 * Weighted tactical counter effectiveness per Deadlock upgrade `class_name`.
 * Verified against live `/v1/assets/items/by-type/upgrade` catalog.
 */
export const ITEM_COUNTER_WEIGHTS: Record<string, WeightedCounterTag[]> = {
  // Anti-heal
  upgrade_healbane: [{ tag: 'anti_heal', weight: 0.9 }],
  upgrade_toxic_bullets: [{ tag: 'anti_heal', weight: 0.95 }],
  upgrade_rupture: [{ tag: 'anti_heal', weight: 1.0 }], // Decay
  upgrade_inhibitor: [
    { tag: 'anti_heal', weight: 0.55 },
    { tag: 'bullet_defense', weight: 0.7 },
  ],

  // Spirit Defense
  upgrade_spirit_bubble: [{ tag: 'spirit_defense', weight: 0.65 }], // Spirit Shielding
  upgrade_magic_shield: [{ tag: 'spirit_defense', weight: 0.55 }], // Enchanter's Emblem
  upgrade_tech_purge: [{ tag: 'spirit_defense', weight: 0.92 }], // Spirit Resilience
  upgrade_spellbreaker: [{ tag: 'spirit_defense', weight: 1.0 }],
  upgrade_absorbing_armor: [{ tag: 'spirit_defense', weight: 0.9 }], // Witchmail
  upgrade_counterspell: [
    { tag: 'spirit_defense', weight: 0.75 },
    { tag: 'anti_cc', weight: 0.65 },
  ],
  upgrade_diviners_kevlar: [
    { tag: 'spirit_defense', weight: 0.7 },
    { tag: 'bullet_defense', weight: 0.7 },
  ],
  upgrade_divine_barrier: [
    { tag: 'spirit_defense', weight: 0.6 },
    { tag: 'bullet_defense', weight: 0.6 },
  ],

  // Bullet Defense
  upgrade_weapon_shielding: [{ tag: 'bullet_defense', weight: 0.65 }],
  upgrade_regenerating_bullet_shield: [{ tag: 'bullet_defense', weight: 0.7 }], // Battle Vest
  upgrade_return_fire: [{ tag: 'bullet_defense', weight: 0.65 }],
  upgrade_improved_bullet_armor: [{ tag: 'bullet_defense', weight: 0.92 }], // Bullet Resilience
  upgrade_metal_skin: [{ tag: 'bullet_defense', weight: 0.95 }],
  upgrade_deflecting_armor: [{ tag: 'bullet_defense', weight: 1.0 }], // Plated Armor
  upgrade_juggernaut: [
    { tag: 'bullet_defense', weight: 0.85 },
    { tag: 'anti_cc', weight: 0.6 },
  ],
  upgrade_withering_whip: [{ tag: 'bullet_defense', weight: 0.55 }], // Rusted Barrel
  upgrade_greater_withering_whip: [
    { tag: 'bullet_defense', weight: 0.8 },
    { tag: 'anti_mobility', weight: 0.6 },
  ], // Disarming Hex
  upgrade_suppressor: [{ tag: 'bullet_defense', weight: 0.6 }],
  upgrade_colossus: [
    { tag: 'bullet_defense', weight: 0.8 },
    { tag: 'spirit_defense', weight: 0.8 },
  ],

  // Melee Defense
  upgrade_melee_rebuttal: [{ tag: 'melee_defense', weight: 0.95 }],

  // Anti-CC & Debuff Removal
  upgrade_debuff_reducer: [{ tag: 'anti_cc', weight: 0.65 }],
  upgrade_vex_barrier: [{ tag: 'anti_cc', weight: 0.6 }], // Reactive Barrier
  upgrade_reduce_debuff_duration: [{ tag: 'anti_cc', weight: 0.9 }], // Dispel Magic
  upgrade_unstoppable: [{ tag: 'anti_cc', weight: 1.0 }],
  upgrade_auto_cleanse: [{ tag: 'anti_cc', weight: 0.95 }], // Indomitable
  upgrade_self_bubble: [
    { tag: 'anti_cc', weight: 0.8 },
    { tag: 'spirit_defense', weight: 0.7 },
  ], // Ethereal Shift

  // Bullet Resist Shred / Armor Pierce
  upgrade_bullet_resist_shredder: [{ tag: 'bullet_shred', weight: 0.7 }],
  upgrade_bullet_armor_reduction_aura: [{ tag: 'bullet_shred', weight: 0.8 }], // Hunter's Aura
  upgrade_aprounds: [{ tag: 'bullet_shred', weight: 1.0 }], // Armor Piercer
  upgrade_bulletshredimbue: [{ tag: 'bullet_shred', weight: 0.8 }], // Ballistic Enchantment
  upgrade_headshot_booster2: [{ tag: 'bullet_shred', weight: 0.65 }], // Weakening Headshot
  upgrade_banshee_slugs: [
    { tag: 'bullet_shred', weight: 0.85 },
    { tag: 'spirit_shred', weight: 0.75 },
  ], // Crippling Headshot

  // Spirit Resist Shred
  upgrade_magic_vulnerability: [{ tag: 'spirit_shred', weight: 0.7 }],
  upgrade_tech_defense_shredders: [{ tag: 'spirit_shred', weight: 0.75 }], // Spirit Shredder
  upgrade_spellslinger_headshots: [{ tag: 'spirit_shred', weight: 0.85 }], // Spirit Rend
  upgrade_escalating_exposure: [{ tag: 'spirit_shred', weight: 1.0 }],
  upgrade_focus_lens: [
    { tag: 'spirit_shred', weight: 0.75 },
    { tag: 'anti_mobility', weight: 0.8 },
  ],

  // Anti-mobility / Anti-air / Anti-channel
  upgrade_containment: [{ tag: 'anti_mobility', weight: 0.75 }], // Slowing Hex
  upgrade_target_stun: [{ tag: 'anti_mobility', weight: 0.95 }], // Knockdown
  upgrade_targeted_silence: [{ tag: 'anti_mobility', weight: 0.85 }], // Silence Wave
  upgrade_glitch: [
    { tag: 'anti_mobility', weight: 1.0 },
    { tag: 'anti_heal', weight: 0.45 },
  ], // Cursed Relic
  upgrade_phantom_strike: [{ tag: 'anti_mobility', weight: 0.85 }],
  upgrade_aoe_root: [{ tag: 'anti_mobility', weight: 0.8 }], // Vortex Web
  upgrade_proc_silence: [{ tag: 'anti_mobility', weight: 0.85 }], // Silencer
}

export const SUSTAIN_SOURCE_CLASSES = new Set<string>([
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
])

export const HIGH_MOBILITY_OR_CHANNEL_HEROES = new Set<string>([
  'hero_hornet',
  'hero_orion',
  'hero_gigawatt',
  'hero_haze',
  'hero_lash',
  'hero_yamato',
  'hero_bebop',
  'hero_pocket',
  'hero_synth',
  'hero_viscous',
  'hero_calico',
  'hero_mirage',
  'hero_dynamo',
  'hero_krill',
])

export const HIGH_SUSTAIN_HEROES = new Set<string>([
  'hero_atlas',
  'hero_ghost',
  'hero_inferno',
  'hero_kelvin',
  'hero_krill',
  'hero_dynamo',
  'hero_mcginnis',
  'hero_forge',
  'hero_shiv',
  'hero_nurse',
  'hero_victor',
])

export function getWeightedCounterTags(className: string): WeightedCounterTag[] {
  return ITEM_COUNTER_WEIGHTS[className] ?? []
}

export function getItemTags(className: string): TacticalTag[] {
  const tags: TacticalTag[] = (ITEM_COUNTER_WEIGHTS[className] ?? []).map((entry) => entry.tag)
  if (SUSTAIN_SOURCE_CLASSES.has(className)) {
    tags.push('sustain_source')
  }
  return tags
}
