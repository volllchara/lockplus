import type { RankTierInfo } from '../../shared/types/deadlock'
import { describe, expect, it } from 'vitest'
import {
  buildRankFilterOptions,
  compareBadges,
  computeMedianBadge,
  computeRankRange,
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

  it('computes median badge in contiguous base-6 ordinal space ignoring null/invalid values', () => {
    expect(computeMedianBadge([null, undefined, 0, 5])).toBeNull()
    expect(computeMedianBadge([71, 91, 81])).toBe(81)
    // Middle pair 81 (Oracle I, ord 42) and 91 (Phantom I, ord 48) -> ord 45 = Oracle IV (84)
    expect(computeMedianBadge([71, 81, 91, 101])).toBe(84)
    // Adjacent across tier boundary 76 (Archon VI, ord 41) & 81 (Oracle I, ord 42) -> valid badge (never 79)
    expect([76, 81]).toContain(computeMedianBadge([76, 81]))
    // 76 (ord 41) & 84 (ord 45) -> ord 43 = Oracle II (82)
    expect(computeMedianBadge([76, 84])).toBe(82)
  })

  it('quantizes rank badges to their tier start (11, 21, ..., 111)', () => {
    expect(quantizeBadgeToTier(73)).toBe(71)
    expect(quantizeBadgeToTier(116)).toBe(111)
    expect(quantizeBadgeToTier(5)).toBe(11)
    expect(quantizeBadgeToTier(0)).toBe(71)
  })

  it('compares badges in base-6 ordinal order with invalid badges sorted lowest', () => {
    expect(compareBadges(null, undefined)).toBe(0)
    expect(compareBadges(null, 11)).toBeLessThan(0)
    expect(compareBadges(71, null)).toBeGreaterThan(0)
    expect(compareBadges(76, 81)).toBe(-1)
    expect(compareBadges(92, 85)).toBeGreaterThan(0)
  })

  it('computes lobby rank range ignoring missing badges and collapsing equal ranks', () => {
    expect(computeRankRange([null, 73])).toBeNull()
    expect(computeRankRange([73, 73, null])).toBeNull()
    expect(computeRankRange([84, 62, null, 75, 0])).toEqual({
      minBadge: 62,
      maxBadge: 84,
    })
  })
})
