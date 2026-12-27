import type { RankTierInfo } from '../../shared/types/deadlock'
import { describe, expect, it } from 'vitest'
import {
  buildRankFilterOptions,
  computeMedianBadge,
  DEFAULT_RANK_COLOR,
  quantizeBadgeToTier,
  RANK_FILTER_PRESETS,
  resolveBadgeInfo,
} from '../../shared/analyzer/ranks'

const MOCK_RANKS: Record<number, RankTierInfo> = {
  7: {
    tier: 7,
    name: 'Archon',
    color: '#c0a060',
    images: {
      subrank3_webp: '/game-assets/ranks/rank7-sub3.webp',
      large_webp: '/game-assets/ranks/rank7-large.webp',
    },
  },
  11: {
    tier: 11,
    name: 'Eternus',
    color: '#5ce6c6',
    images: {
      large_webp: '/game-assets/ranks/rank11-large.webp',
    },
  },
}

describe('ranks helpers (ranks.ts)', () => {
  it('resolves tier, subrank, label, and preferred image URL', () => {
    const archon3 = resolveBadgeInfo(73, MOCK_RANKS)
    expect(archon3.tier).toBe(7)
    expect(archon3.subrank).toBe(3)
    expect(archon3.label).toBe('Archon III')
    expect(archon3.color).toBe('#c0a060')
    expect(archon3.imageUrl).toBe('/game-assets/ranks/rank7-sub3.webp')

    const eternusFallback = resolveBadgeInfo(116, MOCK_RANKS)
    expect(eternusFallback.tier).toBe(11)
    expect(eternusFallback.subrank).toBe(6)
    expect(eternusFallback.label).toBe('Eternus VI')
    expect(eternusFallback.imageUrl).toBe('/game-assets/ranks/rank11-large.webp')
  })

  it('handles missing catalog metadata and out-of-range badges gracefully', () => {
    const unknown = resolveBadgeInfo(52)
    expect(unknown.tierName).toBe('Tier 5')
    expect(unknown.label).toBe('Tier 5 II')
    expect(unknown.color).toBe(DEFAULT_RANK_COLOR)
    expect(unknown.imageUrl).toBeNull()

    const zero = resolveBadgeInfo(0)
    expect(zero.tier).toBe(0)
    expect(zero.subrank).toBe(0)
  })

  it('builds sorted filter options from catalog or falls back to presets', () => {
    expect(buildRankFilterOptions()).toEqual([...RANK_FILTER_PRESETS])

    const fromCatalog = buildRankFilterOptions(MOCK_RANKS)
    expect(fromCatalog).toEqual([
      { badge: 71, tier: 7, label: 'Archon I+ (71+)' },
      { badge: 111, tier: 11, label: 'Eternus I+ (111+)' },
    ])
  })

  it('computes median badge ignoring null/invalid values', () => {
    expect(computeMedianBadge([null, undefined, 0, 5])).toBeNull()
    expect(computeMedianBadge([71, 91, 81])).toBe(81)
    expect(computeMedianBadge([71, 81, 91, 101])).toBe(86)
  })

  it('quantizes rank badges to their tier start (11, 21, ..., 111)', () => {
    expect(quantizeBadgeToTier(73)).toBe(71)
    expect(quantizeBadgeToTier(116)).toBe(111)
    expect(quantizeBadgeToTier(5)).toBe(11)
    expect(quantizeBadgeToTier(0)).toBe(71)
  })
})
