import type { DeadlockSemanticIcons } from '../types/deadlock'
import manifestData from '../generated/local-assets.json'

interface LocalAssetsManifest {
  icons: Partial<Record<keyof DeadlockSemanticIcons, string>>
  heroes: Record<string, { small?: string, card?: string }>
  items: Record<string, string>
  ranks: Record<string, Record<string, string>>
}

const localAssets = manifestData as LocalAssetsManifest

export function getLocalSemanticIcon(name: keyof DeadlockSemanticIcons): string {
  return localAssets.icons[name] ?? ''
}

export function resolveHeroSmallImage(className: string, remoteFallback: string): string {
  return localAssets.heroes[className]?.small || remoteFallback
}

export function resolveHeroCardImage(className: string, remoteFallback: string): string {
  return localAssets.heroes[className]?.card || remoteFallback
}

export function resolveItemImage(className: string, remoteFallback: string): string {
  return localAssets.items[className] || remoteFallback
}

export function getLocalRankImageUrl(badge: number): string | null {
  const safeBadge = Math.max(0, Math.round(badge))
  const tier = Math.min(11, Math.max(0, Math.floor(safeBadge / 10)))
  const subrank = tier === 0
    ? 0
    : Math.min(6, Math.max(1, (safeBadge % 10) || 1))
  const localTier = localAssets.ranks[String(tier)]
  if (!localTier)
    return null
  return (subrank > 0
    ? localTier[`subrank${subrank}`]
    : null)
  || localTier.large
  || null
}

export function mergeLocalRankImages(
  tier: number,
  remoteImages: Record<string, string>,
): Record<string, string> {
  const localTier = localAssets.ranks[String(tier)]
  if (!localTier)
    return remoteImages

  const merged: Record<string, string> = { ...remoteImages }
  if (localTier.large) {
    merged.large_webp = localTier.large
    merged.large = localTier.large
  }
  for (let sub = 1; sub <= 6; sub += 1) {
    const localSub = localTier[`subrank${sub}`]
    if (localSub) {
      merged[`subrank${sub}_webp`] = localSub
      merged[`subrank${sub}`] = localSub
    }
  }
  return merged
}
