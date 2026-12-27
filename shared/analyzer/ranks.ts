import type { RankFilterOption, RankTierInfo, ResolvedBadgeInfo } from '../types/deadlock'

export const DEFAULT_FALLBACK_MIN_BADGE = 71
export const DEFAULT_FALLBACK_RANK_LABEL = 'Tier 7 I'
export const DEFAULT_RANK_COLOR = '#948f84'

/**
 * Quantizes a Deadlock rank badge (11..116) to its tier start (11, 21, ..., 111).
 */
export function quantizeBadgeToTier(badge: number): number {
  const clamped = Math.max(11, Math.min(116, Math.round(badge || DEFAULT_FALLBACK_MIN_BADGE)))
  return Math.floor(clamped / 10) * 10 + 1
}

export const RANK_FILTER_PRESETS: readonly RankFilterOption[] = [
  { badge: 11, tier: 1, label: 'Initiate I+ (11+)' },
  { badge: 21, tier: 2, label: 'Seeker I+ (21+)' },
  { badge: 31, tier: 3, label: 'Alchemist I+ (31+)' },
  { badge: 41, tier: 4, label: 'Arcanist I+ (41+)' },
  { badge: 51, tier: 5, label: 'Ritualist I+ (51+)' },
  { badge: 61, tier: 6, label: 'Emissary I+ (61+)' },
  { badge: 71, tier: 7, label: 'Archon I+ (71+)' },
  { badge: 81, tier: 8, label: 'Oracle I+ (81+)' },
  { badge: 91, tier: 9, label: 'Phantom I+ (91+)' },
  { badge: 101, tier: 10, label: 'Ascendant I+ (101+)' },
  { badge: 111, tier: 11, label: 'Eternus I+ (111+)' },
]

export function buildRankFilterOptions(
  ranks?: Record<number, RankTierInfo>,
): RankFilterOption[] {
  if (!ranks)
    return [...RANK_FILTER_PRESETS]

  const fromCatalog = Object.values(ranks)
    .filter(r => Number.isInteger(r.tier) && r.tier >= 1 && r.tier <= 11 && Boolean(r.name))
    .sort((a, b) => a.tier - b.tier)
    .map((r) => {
      const badge = r.tier * 10 + 1
      return {
        badge,
        tier: r.tier,
        label: `${r.name} I+ (${badge}+)`,
      }
    })

  return fromCatalog.length > 0
    ? fromCatalog
    : [...RANK_FILTER_PRESETS]
}

const ROMAN_SUBRANKS = ['', 'I', 'II', 'III', 'IV', 'V', 'VI']

export function resolveBadgeInfo(
  badge: number,
  ranks?: Record<number, RankTierInfo>,
): ResolvedBadgeInfo {
  const safeBadge = Math.max(0, Math.round(badge))
  const tier = Math.min(11, Math.max(0, Math.floor(safeBadge / 10)))
  const rawSub = safeBadge % 10
  const subrank = tier === 0
    ? 0
    : Math.min(6, Math.max(1, rawSub || 1))

  const rankEntry = ranks?.[tier]
  const tierName = rankEntry?.name ?? `Tier ${tier}`
  const color = rankEntry?.color ?? DEFAULT_RANK_COLOR
  const roman = ROMAN_SUBRANKS[subrank] ?? ''
  const label = roman
    ? `${tierName} ${roman}`
    : tierName

  const imageUrl
    = (subrank > 0
      ? rankEntry?.images?.[`subrank${subrank}_webp`]
      || rankEntry?.images?.[`subrank${subrank}`]
      || rankEntry?.images?.[`small_subrank${subrank}_webp`]
      || rankEntry?.images?.[`large_subrank${subrank}`]
      : null)
    || rankEntry?.images?.large_webp
    || rankEntry?.images?.large
    || null

  return {
    badge: safeBadge,
    tier,
    subrank,
    label,
    tierName,
    color,
    imageUrl,
  }
}

export function computeMedianBadge(badges: Array<number | null | undefined>): number | null {
  const valid = badges
    .filter((b): b is number => typeof b === 'number' && Number.isFinite(b) && b >= 11)
    .sort((a, b) => a - b)

  if (valid.length === 0)
    return null
  const mid = Math.floor(valid.length / 2)
  if (valid.length % 2 === 1)
    return valid[mid]!
  return Math.round((valid[mid - 1]! + valid[mid]!) / 2)
}
