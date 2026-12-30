import type { HeroKitProfile, ItemCombatStats } from '../types/deadlock'

interface RawItemPropertyLike {
  value?: string | number | null
  provided_property_type?: string | null
  usage_flags?: string[] | null
}

interface RawUpgradeAssetLike {
  class_name: string
  is_active_item?: boolean
  shop_filters?: string[] | null
  disabled_shop_filters?: string[] | null
  properties?: Record<string, RawItemPropertyLike> | null
}

export interface RawAbilityAssetLike {
  id: number
  class_name: string
  behaviours?: string[] | null
  properties?: Record<string, RawItemPropertyLike> | null
}

interface RawHeroAssetLike {
  class_name: string
  hero_type?: string | null
  tags?: string[] | null
  items?: Record<string, string> | null
  starting_stats?: {
    max_health?: { value?: number } | null
    bullet_armor_damage_reduction?: { value?: number } | null
    tech_armor_damage_reduction?: { value?: number } | null
    max_move_speed?: { value?: number } | null
    stamina?: { value?: number } | null
  } | null
}

function parseNumericProperty(raw: string | number | null | undefined): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw)
      ? raw
      : 0
  }
  if (typeof raw !== 'string')
    return 0
  const cleaned = raw.trim().replace(/[m%s]+$/i, '')
  const parsed = Number.parseFloat(cleaned)
  return Number.isFinite(parsed)
    ? parsed
    : 0
}

function readProp(props: Record<string, RawItemPropertyLike>, key: string): number {
  const entry = props[key]
  return entry
    ? parseNumericProperty(entry.value)
    : 0
}

function isConditionalProp(props: Record<string, RawItemPropertyLike>, key: string): boolean {
  const flags = props[key]?.usage_flags
  return Array.isArray(flags) && flags.includes('ConditionallyApplied')
}

function hasNonZeroProp(props: Record<string, RawItemPropertyLike>, keys: readonly string[]): boolean {
  return keys.some(k => Math.abs(readProp(props, k)) > 0)
}

/**
 * Pure Deadlock multiplicative resistance stacking: R_eff = 1 - prod(1 - r_i).
 * Inputs and output are percentages in [0, 95].
 */
export function combineMultiplicativeResists(resistsPct: number[]): number {
  let remaining = 1
  for (const r of resistsPct) {
    if (!Number.isFinite(r) || r === 0)
      continue
    const clamped = Math.max(-0.5, Math.min(0.85, r / 100))
    remaining *= (1 - clamped)
  }
  const combined = (1 - remaining) * 100
  return Number(Math.max(-50, Math.min(85, combined)).toFixed(2))
}

/**
 * Pure Deadlock multiplicative anti-heal stacking across distinct sources.
 * Inputs and output are percentages in [0, 95].
 */
export function combineAntiHealStack(antiHealsPct: number[]): number {
  let remainingHeal = 1
  for (const h of antiHealsPct) {
    if (!Number.isFinite(h) || h <= 0)
      continue
    const frac = Math.min(0.85, h / 100)
    remainingHeal *= (1 - frac)
  }
  return Number(((1 - remainingHeal) * 100).toFixed(1))
}

/**
 * Computes Effective Health Pool (EHP) for a damage mix (bullet/spirit/melee weights summing to 1).
 */
export function computeEffectiveHp(params: {
  maxHealth: number
  bulletResistPct: number
  spiritResistPct: number
  meleeResistPct?: number
  barrier?: number
  weights: { bullet: number, spirit: number, melee: number }
}): number {
  const { maxHealth, bulletResistPct, spiritResistPct, meleeResistPct = 0, barrier = 0, weights } = params
  const bMult = Math.max(0.15, 1 - bulletResistPct / 100)
  const sMult = Math.max(0.15, 1 - spiritResistPct / 100)
  const mMult = Math.max(0.15, 1 - meleeResistPct / 100)
  const rawWeightSum = weights.bullet + weights.spirit + weights.melee
  if (rawWeightSum <= 1e-6)
    return Math.round(maxHealth + Math.max(0, barrier))
  const effDamageMult = (weights.bullet * bMult + weights.spirit * sMult + weights.melee * mMult) / rawWeightSum
  return Math.round(maxHealth / Math.max(0.15, effDamageMult) + Math.max(0, barrier))
}

/**
 * Computes percentage DPS increase from Deadlock's additive resist shred against a target's current resist.
 */
export function computeAdditiveShredDpsGainPct(targetResistPct: number, shredPct: number): number {
  if (shredPct <= 0)
    return 0
  const baseMult = Math.min(1.5, Math.max(0.15, 1 - targetResistPct / 100))
  const shreddedMult = Math.min(1.5, Math.max(0.15, 1 - (targetResistPct - shredPct) / 100))
  return Number((((shreddedMult / baseMult) - 1) * 100).toFixed(2))
}

/**
 * Computes percentage DPS increase from positive-resist ignoring mechanics (e.g. Armor Piercing Rounds).
 * Unlike additive shred, ignoring resist grants 0% DPS gain against 0% or negative resist targets.
 */
export function computeResistIgnoreDpsGainPct(targetResistPct: number, ignorePct: number): number {
  if (targetResistPct <= 0 || ignorePct <= 0)
    return 0
  const clampedResist = Math.min(85, targetResistPct)
  const clampedIgnore = Math.min(100, ignorePct)
  const baseMult = Math.max(0.15, 1 - clampedResist / 100)
  const effectiveResist = clampedResist * (1 - clampedIgnore / 100)
  const ignoredMult = Math.max(0.15, 1 - effectiveResist / 100)
  return Number((((ignoredMult / baseMult) - 1) * 100).toFixed(2))
}

// Special C++-coded mechanics that aren't expressed as standard numeric modifier properties
const ANTI_CC_ACTIVE_CLASSES = new Set<string>([
  'upgrade_unstoppable',
  'upgrade_reduce_debuff_duration',
  'upgrade_auto_cleanse',
  'upgrade_self_bubble',
  'upgrade_counterspell',
  'upgrade_divine_barrier',
  'upgrade_cloak_of_opportunity',
])

const ANTI_MOBILITY_CLASSES = new Set<string>([
  'upgrade_containment',
  'upgrade_target_stun',
  'upgrade_targeted_silence',
  'upgrade_glitch',
  'upgrade_phantom_strike',
  'upgrade_aoe_root',
  'upgrade_proc_silence',
  'upgrade_greater_withering_whip',
  'upgrade_focus_lens',
  'upgrade_arctic_blast',
  'upgrade_capacitor',
])

const SELF_HEAL_PROP_KEYS = [
  'HealFromHero',
  'HealOnActivate',
  'TotalHealthRegen',
  'HealPercentAmount',
  'LifestrikeHeal',
  'LifestealHeal',
  'HealPerStack',
  'HealingPerCast',
  'HealOnVeil',
  'HealLifePercentOutOfCombat',
  'HealthStealPctHero',
  'HealPercentPerHeadshot',
  'HealAmpCastPercent',
] as const

const SELF_PENALTY_GUARD_PROPS = ['DeathImmunityDuration', 'BonusGoldPerMinute'] as const

function extractBulletResist(props: Record<string, RawItemPropertyLike>, className: string): number {
  const rawBase = readProp(props, 'BulletResist')
  const base = rawBase > 0 && isConditionalProp(props, 'BulletResist')
    ? rawBase * 0.45
    : rawBase
  const belowThreshold = Math.max(0, readProp(props, 'BulletResistBelowThreshold')) * 0.5
  const activeBuff = Math.max(0, readProp(props, 'BuffBulletResist')) * 0.55
  const perStack = Math.max(0, readProp(props, 'BulletResistPerStack'))
  const maxStacks = Math.max(0, readProp(props, 'MaxArmorStacks'))
  const stackingAvg = perStack > 0 && maxStacks > 0
    ? Math.min(40, perStack * maxStacks * 0.45)
    : 0
  const deflection = Math.max(0, readProp(props, 'DeflectionPercent'))
  const metalSkinEquiv = className === 'upgrade_metal_skin'
    ? 35
    : 0
  return combineMultiplicativeResists([
    base,
    belowThreshold,
    activeBuff,
    stackingAvg,
    deflection,
    metalSkinEquiv,
  ])
}

function extractSpiritResist(props: Record<string, RawItemPropertyLike>, className: string): number {
  const rawBase = readProp(props, 'TechResist')
  const isTempActiveResist = rawBase > 0 && (isConditionalProp(props, 'TechResist') || className === 'upgrade_fury_trance')
  const base = isTempActiveResist
    ? rawBase * 0.45
    : rawBase
  const belowThreshold = Math.max(0, readProp(props, 'TechResistBelowThreshold')) * 0.5
  const activeBuff = Math.max(0, readProp(props, 'BuffTechResist')) * 0.55
  const gainOnHit = Math.max(0, readProp(props, 'TechArmorGain')) * 0.6
  const spellbreakerProc = Math.max(0, readProp(props, 'SpiritDamageReductionProc')) * 0.45
  const counterspellEquiv = className === 'upgrade_counterspell'
    ? 22
    : 0
  return combineMultiplicativeResists([
    base,
    belowThreshold,
    activeBuff,
    gainOnHit,
    spellbreakerProc,
    counterspellEquiv,
  ])
}

function extractShreds(
  props: Record<string, RawItemPropertyLike>,
  className: string,
): { bullet: number, bulletIgnore: number, spirit: number } {
  const bulletShred = Math.max(
    Math.abs(Math.min(0, readProp(props, 'BulletArmorReduction'))),
    Math.abs(Math.min(0, readProp(props, 'BulletResistReduction'))),
  )
  const bulletIgnore = className === 'upgrade_aprounds'
    ? Math.round(readProp(props, 'ProcChance') * 0.45)
    : 0
  const spiritBaseShred = Math.max(
    Math.abs(Math.min(0, readProp(props, 'TechArmorDamageReduction'))),
    Math.abs(Math.min(0, readProp(props, 'MagicResistReduction'))),
  )
  const escalatingStack = Math.max(0, readProp(props, 'MagicIncreasePerStack'))
  const escalatingExtra = escalatingStack > 0
    ? Math.min(28, escalatingStack * 5)
    : 0
  return {
    bullet: Number(bulletShred.toFixed(1)),
    bulletIgnore: Number(bulletIgnore.toFixed(1)),
    spirit: Number((spiritBaseShred + escalatingExtra).toFixed(1)),
  }
}

/**
 * Extracts structured, data-driven combat stats directly from Deadlock KV3 upgrade `properties`
 * and `shop_filters` (respecting `disabled_shop_filters` and excluding self-penalties like Cheat Death).
 */
export function extractItemCombatStats(raw: RawUpgradeAssetLike): ItemCombatStats {
  const props = raw.properties ?? {}
  const disabledSet = new Set(raw.disabled_shop_filters ?? [])
  const activeFilters = (raw.shop_filters ?? []).filter(f => !disabledSet.has(f))
  const hasSelfPenaltyGuard = hasNonZeroProp(props, SELF_PENALTY_GUARD_PROPS)

  const bulletResist = extractBulletResist(props, raw.class_name)
  const spiritResist = extractSpiritResist(props, raw.class_name)
  const meleeResist = readProp(props, 'MeleeResistPercent')

  // Preserve signed HP/base-HP modifiers (e.g. Glass Cannon / Broker downsides)
  const bonusHealth = readProp(props, 'BonusHealth')
  const bonusBaseHealthPct = readProp(props, 'BonusBaseHealth')
  const combatBarrier = Math.max(
    0,
    readProp(props, 'CombatBarrier'),
    readProp(props, 'VexBarrierCombatBarrier'),
    readProp(props, 'GuardianWardCombatBarrier'),
  )

  const statusResist = combineMultiplicativeResists([
    Math.max(0, readProp(props, 'StatusResistancePercent')),
    Math.max(0, readProp(props, 'InnateStatusResistancePercent')),
    Math.max(0, readProp(props, 'FervorStatusResistancePercent')) * 0.5,
  ])
  const slowResist = Math.max(0, readProp(props, 'SlowResistancePercent'))

  const rawAntiHeal = Math.max(
    Math.abs(Math.min(0, readProp(props, 'HealAmpReceivePenaltyPercent'))),
    Math.abs(Math.min(0, readProp(props, 'HealAmpRegenPenaltyPercent'))),
  )
  const antiHealPct = hasSelfPenaltyGuard ? 0 : rawAntiHeal

  const shreds = extractShreds(props, raw.class_name)
  const fireRateSlowPct = Math.max(0, readProp(props, 'FireRateSlow'))
  const outgoingDamageReductionPct = hasSelfPenaltyGuard
    ? 0
    : Math.max(
        Math.abs(Math.min(0, readProp(props, 'OutgoingDamagePenaltyPercent'))),
        Math.abs(Math.min(0, readProp(props, 'TechDamageReduction'))),
      )

  const bulletLifestealPct = Math.max(
    0,
    readProp(props, 'BulletLifestealPercent'),
    readProp(props, 'ActiveBonusLifesteal') * 0.4,
  )
  const spiritLifestealPct = Math.max(
    0,
    readProp(props, 'AbilityLifestealPercentHero'),
    readProp(props, 'AbilityLifestealPercentHeroPassive'),
    readProp(props, 'BonusSpiritLifesteal'),
    readProp(props, 'ImbueAbilityLifesteal'),
  )

  const healthRegen = Math.max(0, readProp(props, 'BonusHealthRegen'))
  const oocRegen = Math.max(0, readProp(props, 'OutOfCombatHealthRegen'))
  const weaponDamagePct = Math.max(0, readProp(props, 'BaseAttackDamagePercent'))
  const fireRatePct = Math.max(0, readProp(props, 'BonusFireRate'))
  const spiritPower = Math.max(
    0,
    readProp(props, 'TechPower'),
    readProp(props, 'SpiritPower'),
    readProp(props, 'BonusSpirit'),
  )
  const cooldownReductionPct = Math.max(0, readProp(props, 'CooldownReduction'))

  const isAntiCcActive = ANTI_CC_ACTIVE_CLASSES.has(raw.class_name)
    || activeFilters.includes('anti_cc')
    || activeFilters.includes('debuff_resist')
    || readProp(props, 'StatusImmuneDuration') > 0

  const isAntiMobilityActive = ANTI_MOBILITY_CLASSES.has(raw.class_name)
    || activeFilters.some(f => [
      'status_grounded',
      'status_curse',
      'status_stun',
      'status_immobilize',
      'mobility_reduction',
    ].includes(f))
    || readProp(props, 'SilenceDuration') > 0
    || readProp(props, 'StunDuration') > 0

  const hasSelfHealEffect = bulletLifestealPct >= 10
    || spiritLifestealPct >= 10
    || healthRegen >= 2.5
    || hasNonZeroProp(props, SELF_HEAL_PROP_KEYS)
    || activeFilters.includes('healing')

  return {
    bulletResist,
    spiritResist,
    meleeResist,
    bonusHealth,
    bonusBaseHealthPct,
    combatBarrier,
    statusResist,
    slowResist,
    antiHealPct,
    bulletShredPct: shreds.bullet,
    bulletResistIgnorePct: shreds.bulletIgnore,
    spiritShredPct: shreds.spirit,
    fireRateSlowPct,
    bulletLifestealPct,
    spiritLifestealPct,
    healthRegen,
    oocRegen,
    weaponDamagePct,
    fireRatePct,
    spiritPower,
    cooldownReductionPct,
    outgoingDamageReductionPct,
    isAntiCcActive,
    isAntiMobilityActive,
    isBulletImmunity: raw.class_name === 'upgrade_metal_skin',
    hasSelfHealEffect,
  }
}

// Notice: avoid matching "Health" (which contains "heal"!) by requiring word/suffix boundaries
const SUSTAIN_ABILITY_PROP_RE = /lifesteal|healing|heal(?!th)|lifedrain|healthsteal|healthregen|regenincoming/i
const SUSTAIN_EXCLUDE_PROP_RE = /penalty|nonhero|trooper|reduc|prevent|anti/i
const MOBILITY_ABILITY_PROP_RE = /maxflyheight|flyheight|grappling|fullinvisdistance|invisfade|teleport/i
const HARD_CC_ABILITY_PROP_RE = /stunduration|silenceduration|rootduration|sleepduration|tetherduration|fearduration|disarm/i
const MOBILITY_HERO_TAGS = new Set([
  'Soaring',
  'High-Flying',
  'Slippery',
  'Stealthy',
  'Evasive',
  'Acrobatics',
  'Burrower',
])
const SUSTAIN_HERO_TAGS = new Set([
  'Lifesteal',
  'Healer',
  'Vampiric',
  'Sustain',
])

function analyzeSignatureAbility(ab: RawAbilityAssetLike): {
  hasSustainProp: boolean
  isInterruptibleChannel: boolean
  isMovement: boolean
  hasMobilityProp: boolean
  hasHardCc: boolean
} {
  const behaviours = ab.behaviours ?? []
  const isInterruptibleChannel = behaviours.includes('CITADEL_ABILITY_BEHAVIOR_CHANNELLED')
    && !behaviours.includes('CITADEL_ABILITY_BEHAVIOR_CANNOT_CANCEL_DURING_CHANNEL')
  const isMovement = behaviours.includes('CITADEL_ABILITY_BEHAVIOR_MOVEMENT')

  let hasSustainProp = false
  let hasMobilityProp = false
  let hasHardCc = false

  for (const [propName, prop] of Object.entries(ab.properties ?? {})) {
    if (parseNumericProperty(prop?.value) === 0)
      continue
    if (SUSTAIN_ABILITY_PROP_RE.test(propName) && !SUSTAIN_EXCLUDE_PROP_RE.test(propName))
      hasSustainProp = true
    if (MOBILITY_ABILITY_PROP_RE.test(propName))
      hasMobilityProp = true
    if (HARD_CC_ABILITY_PROP_RE.test(propName))
      hasHardCc = true
  }

  return {
    hasSustainProp,
    isInterruptibleChannel,
    isMovement,
    hasMobilityProp,
    hasHardCc,
  }
}

/**
 * Automatically derives a hero's combat kit traits from Valve's KV3 hero + signature ability definitions
 * (eliminating brittle hardcoded hero name lists).
 */
export function deriveHeroKitProfile(
  hero: RawHeroAssetLike,
  abilitiesByClass: Map<string, RawAbilityAssetLike>,
): HeroKitProfile {
  const sigClasses = [
    'signature1',
    'signature2',
    'signature3',
    'signature4',
  ]
    .map(slot => hero.items?.[slot])
    .filter((cn): cn is string => typeof cn === 'string' && cn.length > 0)

  const signatureAbilities = sigClasses
    .map(cn => abilitiesByClass.get(cn))
    .filter((ab): ab is RawAbilityAssetLike => Boolean(ab))

  const heroTags = hero.tags ?? []
  let sustainAbilities = 0
  let movementAbilities = 0
  let interruptibleChannels = 0
  let mobilityProps = 0
  let hasHardCcKit = false

  for (const ab of signatureAbilities) {
    const info = analyzeSignatureAbility(ab)
    if (info.hasSustainProp)
      sustainAbilities += 1
    if (info.isMovement)
      movementAbilities += 1
    if (info.isInterruptibleChannel)
      interruptibleChannels += 1
    if (info.hasMobilityProp)
      mobilityProps += 1
    if (info.hasHardCc)
      hasHardCcKit = true
  }

  const hasHighSustainKit = hero.hero_type === 'healer'
    || heroTags.some(t => SUSTAIN_HERO_TAGS.has(t))
    || sustainAbilities >= 2

  const hasMobilityTag = heroTags.some(t => MOBILITY_HERO_TAGS.has(t))
  const hasHighMobilityOrChannelKit = hero.hero_type === 'assassin'
    || hasMobilityTag
    || interruptibleChannels >= 1
    || mobilityProps >= 1
    || movementAbilities >= 2

  return {
    baseMaxHealth: hero.starting_stats?.max_health?.value ?? 650,
    baseBulletResist: hero.starting_stats?.bullet_armor_damage_reduction?.value ?? 0,
    baseSpiritResist: hero.starting_stats?.tech_armor_damage_reduction?.value ?? 0,
    baseMoveSpeed: hero.starting_stats?.max_move_speed?.value ?? 7,
    baseStamina: hero.starting_stats?.stamina?.value ?? 3,
    signatureAbilityIds: signatureAbilities.map(a => a.id),
    hasHighSustainKit,
    hasHighMobilityOrChannelKit,
    hasHardCcKit,
  }
}
