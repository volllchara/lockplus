import type { RankTierInfo, ResolvedBadgeInfo } from '../types/deadlock'

export const DEFAULT_FALLBACK_MIN_BADGE = 71 // Emissary I

const FALLBACK_TIER_NAMES: Record<number, { name: string; color: string }> = {
  0: { name: 'Obscurus', color: '#7a7a7a' },
  1: { name: 'Initiate', color: '#9c785c' },
  2: { name: 'Seeker', color: '#8f6b58' },
  3: { name: 'Alchemist', color: '#6b8e58' },
  4: { name: 'Arcanist', color: '#5b8a9b' },
  5: { name: 'Ritualist', color: '#a06a4b' },
  6: { name: 'Emissary', color: '#b55656' },
  7: { name: 'Archon', color: '#b38b4d' },
  8: { name: 'Oracle', color: '#955138' },
  9: { name: 'Phantom', color: '#6e5ca8' },
  10: { name: 'Ascendant', color: '#c48d3f' },
  11: { name: 'Eternus', color: '#70f8c1' },
}

const ROMAN_SUBRANKS = ['', 'I', 'II', 'III', 'IV', 'V', 'VI']

export function resolveBadgeInfo(
  badge: number,
  ranks?: Record<number, RankTierInfo>,
): ResolvedBadgeInfo {
  const safeBadge = Math.max(0, Math.round(badge))
  const tier = Math.min(11, Math.max(0, Math.floor(safeBadge / 10)))
  const rawSub = safeBadge % 10
  const subrank = tier === 0 ? 0 : Math.min(6, Math.max(1, rawSub || 1))

  const rankEntry = ranks?.[tier]
  const fallback = FALLBACK_TIER_NAMES[tier] ?? { name: `Tier ${tier}`, color: '#948f84' }
  const tierName = rankEntry?.name ?? fallback.name
  const color = rankEntry?.color ?? fallback.color
  const roman = ROMAN_SUBRANKS[subrank] ?? ''
  const label = roman ? `${tierName} ${roman}` : tierName

  const imageUrl =
    (subrank > 0
      ? rankEntry?.images?.[`small_subrank${subrank}_webp`]
        || rankEntry?.images?.[`subrank${subrank}_webp`]
        || rankEntry?.images?.[`large_subrank${subrank}`]
      : null)
    || rankEntry?.images?.large_webp
    || rankEntry?.images?.large
    || (tier > 0 && subrank > 0
      ? `https://api.deadlock-api.com/v1/assets/ranks/${tier}/${subrank}/image?format=webp`
      : null)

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

  if (valid.length === 0) return null
  const mid = Math.floor(valid.length / 2)
  if (valid.length % 2 === 1) return valid[mid]!
  return Math.round((valid[mid - 1]! + valid[mid]!) / 2)
}
