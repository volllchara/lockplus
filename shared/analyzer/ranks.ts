import type { RankTierInfo, ResolvedBadgeInfo } from '../types/deadlock'

export const DEFAULT_FALLBACK_MIN_BADGE = 71 // Emissary I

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
  const tierName = rankEntry?.name ?? `Tier ${tier}`
  const color = rankEntry?.color ?? '#948f84'
  const roman = ROMAN_SUBRANKS[subrank] ?? ''
  const label = roman ? `${tierName} ${roman}` : tierName

  const imageUrl =
    (subrank > 0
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

  if (valid.length === 0) return null
  const mid = Math.floor(valid.length / 2)
  if (valid.length % 2 === 1) return valid[mid]!
  return Math.round((valid[mid - 1]! + valid[mid]!) / 2)
}
