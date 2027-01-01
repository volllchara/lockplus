import type {
  DeadlockCatalog,
  ItemSlotType,
  MatchPlayer,
  NormalizedMatch,
  OffMetaArchetype,
  OffMetaBuildFlair,
  OffMetaFlairKind,
} from '../types/deadlock'
import { formatSharedNumber, translateAnalyzer } from '../i18n'
import { isStandardShopItem, isStreetBrawlTier5Item } from './item-eligibility'

const MIN_OFF_META_INVENTORY_SOULS = 9600
const MELEE_OFFENSE_ITEM_PATTERN = /melee_charge|melee_lifesteal|lifestrike|spirit_strike|spirit_snatch|crushing_fists|heavy_melee|acolytes_glove|boxing_glove|runed_gauntlets|melee_rebuttal/i

export interface OffMetaDetection {
  archetype: OffMetaArchetype
  detail: string
  metaSharePct: number | null
}

export interface OutgoingDamageSplit {
  bullet: number
  spirit: number
  melee: number
}

const DAMAGE_BUCKET_BY_SOURCE: Record<string, keyof OutgoingDamageSplit> = {
  Bullet: 'bullet',
  Ability: 'spirit',
  Melee: 'melee',
}

function accumulateDealerDamage(
  sources: NormalizedMatch['damageMatrix'][number]['sources'],
  dealerTeam: 0 | 1,
  teamBySlot: Map<number, 0 | 1>,
): OutgoingDamageSplit {
  const split: OutgoingDamageSplit = { bullet: 0, spirit: 0, melee: 0 }
  for (const src of sources) {
    if (src.statType !== 0 && src.statType !== 3)
      continue
    const bucket = DAMAGE_BUCKET_BY_SOURCE[src.sourceName]
    if (!bucket)
      continue
    for (const target of src.targets) {
      const targetTeam = teamBySlot.get(target.targetSlot)
      if (targetTeam !== undefined && targetTeam !== dealerTeam)
        split[bucket] += target.finalValue
    }
  }
  return split
}

/**
 * Extracts per-slot outgoing hero damage split (`Bullet`, `Ability`, `Melee`) from `damageMatrix`.
 */
export function computePlayerOutgoingDamageMap(match: NormalizedMatch): Map<number, OutgoingDamageSplit> {
  const teamBySlot = new Map<number, 0 | 1>()
  for (const p of match.players)
    teamBySlot.set(p.playerSlot, p.team)

  const result = new Map<number, OutgoingDamageSplit>()
  for (const dealer of match.damageMatrix) {
    const dealerTeam = teamBySlot.get(dealer.dealerSlot)
    if (dealerTeam === undefined)
      continue
    const split = accumulateDealerDamage(dealer.sources, dealerTeam, teamBySlot)
    if (split.bullet + split.spirit + split.melee > 0)
      result.set(dealer.dealerSlot, split)
  }
  return result
}

function scanOwnedOffMetaSignals(
  player: MatchPlayer,
  catalog: DeadlockCatalog,
): {
  invest: Record<ItemSlotType, number>
  total: number
  meleeItemCount: number
} {
  const invest: Record<ItemSlotType, number> = { weapon: 0, vitality: 0, spirit: 0 }
  const seen = new Set<number>()
  let meleeItemCount = 0

  for (const entry of player.items) {
    if (entry.soldTimeS !== 0 || seen.has(entry.itemId))
      continue
    const item = catalog.items[entry.itemId]
    if (!isStandardShopItem(item, 4) || isStreetBrawlTier5Item(item))
      continue
    seen.add(entry.itemId)
    invest[item.slotType] += item.cost
    if (MELEE_OFFENSE_ITEM_PATTERN.test(item.className))
      meleeItemCount += 1
  }

  return {
    invest,
    total: invest.weapon + invest.vitality + invest.spirit,
    meleeItemCount,
  }
}

function detectMeleeOffMeta(
  heroType: string | null,
  heroName: string,
  meleeItemCount: number,
  outgoingDamage?: OutgoingDamageSplit | null,
): OffMetaDetection | null {
  if (heroType === 'brawler')
    return null

  const totalOutDmg = outgoingDamage
    ? outgoingDamage.bullet + outgoingDamage.spirit + outgoingDamage.melee
    : 0
  const meleeDmgShare = totalOutDmg >= 8000 && outgoingDamage
    ? outgoingDamage.melee / totalOutDmg
    : 0
  const hasStrongMeleeMix = meleeItemCount >= 1 && meleeDmgShare >= 0.3 && (outgoingDamage?.melee ?? 0) >= 5000
  const hasItemMeleeCommitment = meleeItemCount >= 2 && (totalOutDmg < 8000 || meleeDmgShare >= 0.18)

  if (!hasItemMeleeCommitment && !hasStrongMeleeMix)
    return null

  const detail = hasStrongMeleeMix
    ? translateAnalyzer('offMeta.meleeDetailShare', {
        hero: heroName,
        pct: Math.round(meleeDmgShare * 100),
      })
    : translateAnalyzer('offMeta.meleeDetailCount', {
        hero: heroName,
        count: formatSharedNumber(meleeItemCount),
      }, meleeItemCount)
  return {
    archetype: 'melee',
    detail,
    metaSharePct: null,
  }
}

function isHeroOffMetaForSlot(
  slot: ItemSlotType,
  heroType: string | null,
  empiricalShare?: Record<ItemSlotType, number> | null,
): boolean {
  if (empiricalShare)
    return empiricalShare[slot] < 0.18
  // Without empirical meta stats (Match Overview), only weapon-carry on a healer is unambiguous.
  return slot === 'weapon' && heroType === 'healer'
}

function buildSlotOffMetaDetection(params: {
  archetype: ItemSlotType
  label: string
  slotLabel: string
  heroName: string
  share: number
  empiricalShare?: Record<ItemSlotType, number> | null
}): OffMetaDetection {
  const { archetype, label, slotLabel, heroName, share, empiricalShare } = params
  const metaPct = empiricalShare
    ? Math.round(empiricalShare[archetype] * 100)
    : null
  const metaSuffix = metaPct !== null
    ? translateAnalyzer('offMeta.metaSuffix', { pct: metaPct })
    : ''
  return {
    archetype,
    detail: translateAnalyzer('offMeta.slotDetail', {
      label,
      hero: heroName,
      pct: Math.round(share * 100),
      slot: slotLabel,
      metaSuffix,
    }),
    metaSharePct: metaPct,
  }
}

/**
 * Detects an unmistakable off-meta build commitment (e.g. Gun Rem, Melee Rem, Spirit Marksman).
 * Uses `empiricalShare` when available (build analysis), or strict `CatalogHero.heroType` fallback (match overview).
 */
export function detectOffMetaBuild(params: {
  player: MatchPlayer
  catalog: DeadlockCatalog
  outgoingDamage?: OutgoingDamageSplit | null
  empiricalShare?: Record<ItemSlotType, number> | null
}): OffMetaDetection | null {
  const { player, catalog, outgoingDamage, empiricalShare } = params
  const { invest, total, meleeItemCount } = scanOwnedOffMetaSignals(player, catalog)
  if (total < MIN_OFF_META_INVENTORY_SOULS)
    return null

  const hero = catalog.heroes[player.heroId]
  const heroType = hero?.heroType ?? null
  const heroName = hero?.name ?? `Hero #${player.heroId}`

  const meleeMatch = detectMeleeOffMeta(heroType, heroName, meleeItemCount, outgoingDamage)
  if (meleeMatch)
    return meleeMatch

  const wShare = invest.weapon / total
  if (
    wShare >= 0.45
    && isHeroOffMetaForSlot('weapon', heroType, empiricalShare)
    && (!outgoingDamage || outgoingDamage.bullet >= outgoingDamage.spirit)
  ) {
    return buildSlotOffMetaDetection({
      archetype: 'weapon',
      label: translateAnalyzer('offMeta.gunLabel'),
      slotLabel: 'Weapon',
      heroName,
      share: wShare,
      empiricalShare,
    })
  }

  const sShare = invest.spirit / total
  if (
    sShare >= 0.48
    && isHeroOffMetaForSlot('spirit', heroType, empiricalShare)
    && (!outgoingDamage || outgoingDamage.spirit >= outgoingDamage.bullet)
  ) {
    return buildSlotOffMetaDetection({
      archetype: 'spirit',
      label: translateAnalyzer('offMeta.spiritLabel'),
      slotLabel: 'Spirit',
      heroName,
      share: sShare,
      empiricalShare,
    })
  }

  const vShare = invest.vitality / total
  if (vShare >= 0.5 && isHeroOffMetaForSlot('vitality', heroType, empiricalShare)) {
    return buildSlotOffMetaDetection({
      archetype: 'vitality',
      label: translateAnalyzer('offMeta.tankLabel'),
      slotLabel: 'Vitality',
      heroName,
      share: vShare,
      empiricalShare,
    })
  }

  return null
}

/**
 * Maps an off-meta build detection + match outcome into `"Шеф-повар"` (when cooked)
 * or `"Эксперимент"` (neutral, shown only inside detailed dossier context, never as a negative roster tag).
 */
export function buildOffMetaFlair(
  detection: OffMetaDetection | null,
  outcome: {
    won: boolean
    score?: number | null
    isMvp?: boolean
    isSvp?: boolean
    isRuiner?: boolean
    kills?: number
    deaths?: number
  },
): OffMetaBuildFlair | null {
  if (!detection)
    return null

  let kind: OffMetaFlairKind
  if (typeof outcome.score === 'number') {
    const cooked = Boolean(
      outcome.isMvp
      || outcome.isSvp
      || (!outcome.isRuiner && (outcome.score >= 60 || (outcome.won && outcome.score >= 54))),
    )
    kind = cooked
      ? 'chef'
      : 'experimental'
  }
  else {
    const kills = outcome.kills ?? 0
    const deaths = outcome.deaths ?? 0
    const cooked = (outcome.won && kills >= deaths) || kills >= deaths + 2
    kind = cooked
      ? 'chef'
      : 'experimental'
  }

  return {
    kind,
    archetype: detection.archetype,
    label: kind === 'chef'
      ? translateAnalyzer('offMeta.chefLabel')
      : translateAnalyzer('offMeta.experimentLabel'),
    detail: detection.detail,
    metaSharePct: detection.metaSharePct,
  }
}
