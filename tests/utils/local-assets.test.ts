import { describe, expect, it } from 'vitest'
import {
  getLocalSemanticIcon,
  mergeLocalRankImages,
  resolveHeroCardImage,
  resolveHeroSmallImage,
  resolveItemImage,
} from '../../shared/utils/local-assets'

describe('local-assets resolver', () => {
  it('resolves all semantic icons to local /game-assets/icons paths', () => {
    expect(getLocalSemanticIcon('weapon')).toMatch(/^\/game-assets\/icons\/weapon\./)
    expect(getLocalSemanticIcon('vitality')).toMatch(/^\/game-assets\/icons\/vitality\./)
    expect(getLocalSemanticIcon('spirit')).toMatch(/^\/game-assets\/icons\/spirit\./)
    expect(getLocalSemanticIcon('soul')).toMatch(/^\/game-assets\/icons\/soul\./)
    expect(getLocalSemanticIcon('bulletDamage')).toMatch(/^\/game-assets\/icons\/bulletdamage\./)
  })

  it('prefers local hero and item assets and falls back to remote URL for unknown entries', () => {
    expect(resolveHeroSmallImage('hero_bebop', 'https://cdn.example/bebop.webp')).toMatch(
      /^\/game-assets\/heroes\/hero_bebop-small\./,
    )
    expect(resolveHeroCardImage('hero_bebop', 'https://cdn.example/bebop-card.webp')).toMatch(
      /^\/game-assets\/heroes\/hero_bebop-card\./,
    )
    expect(resolveHeroSmallImage('hero_future_patch', 'https://cdn.example/new.webp')).toBe(
      'https://cdn.example/new.webp',
    )

    expect(resolveItemImage('upgrade_healbane', 'https://cdn.example/healbane.webp')).toMatch(
      /^\/game-assets\/items\/upgrade_healbane\./,
    )
    expect(resolveItemImage('upgrade_future_item', 'https://cdn.example/future.webp')).toBe(
      'https://cdn.example/future.webp',
    )
  })

  it('merges local rank badges while keeping remote fallback for unknown tiers', () => {
    const merged = mergeLocalRankImages(7, {
      subrank1_webp: 'https://cdn.example/7-1.webp',
      extra_key: 'https://cdn.example/extra.webp',
    })
    expect(merged.subrank1_webp).toMatch(/^\/game-assets\/ranks\/tier-7-subrank1\./)
    expect(merged.extra_key).toBe('https://cdn.example/extra.webp')

    const unknownTier = mergeLocalRankImages(99, {
      large_webp: 'https://cdn.example/99.webp',
    })
    expect(unknownTier.large_webp).toBe('https://cdn.example/99.webp')
  })
})
