import type { Hero, Item, Rank, Upgrade } from 'deadlock_api_client'
import { Buffer } from 'node:buffer'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { dirname, extname, join, resolve, sep } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import {
  AssetsBucketApi,
  Configuration,
  HeroesApi,
  ItemsApi,
  RanksApi,
} from 'deadlock_api_client'

interface LocalAssetsManifest {
  icons: Record<string, string>
  heroes: Record<string, { small?: string, card?: string }>
  items: Record<string, string>
  ranks: Record<string, Record<string, string>>
}

interface DownloadResult {
  status: 'cached' | 'downloaded'
  bytes?: number
}

interface TaskResult {
  ok: boolean
  status?: 'cached' | 'downloaded'
  relativePath: string
}

type EnqueueFn = (url: string, relativePath: string, onSuccess: (publicUrl: string) => void) => void

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PUBLIC_ASSETS_DIR = join(ROOT_DIR, 'public', 'game-assets')
const MANIFEST_PATH = join(ROOT_DIR, 'shared', 'generated', 'local-assets.json')
const ICON_SUFFIXES_PATH = join(ROOT_DIR, 'shared', 'constants', 'icon-suffixes.json')

const FORCE_DOWNLOAD = process.argv.includes('--force')
const CONCURRENCY = 12
const API_BASE = (process.env.NUXT_DEADLOCK_API_BASE || 'https://api.deadlock-api.com').replace(
  /\/$/,
  '',
)

function sanitizeName(raw: string): string {
  return String(raw)
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
}

function getExtensionFromUrl(url: string, fallback = '.webp'): string {
  try {
    const pathname = new URL(url).pathname
    const ext = extname(pathname).toLowerCase()
    if (ext && /^\.[a-z0-9]{2,5}$/.test(ext)) {
      return ext
    }
  }
  catch {
    // ignore malformed url
  }
  return fallback
}

function collectLeafUrls(node: unknown, out: string[]): void {
  if (typeof node === 'string') {
    out.push(node)
    return
  }
  if (node && typeof node === 'object') {
    for (const value of Object.values(node as Record<string, unknown>)) {
      collectLeafUrls(value, out)
    }
  }
}

async function fileExistsNonEmpty(filePath: string): Promise<boolean> {
  try {
    const info = await stat(filePath)
    return info.isFile() && info.size > 0
  }
  catch {
    return false
  }
}

async function downloadFile(url: string, destPath: string): Promise<DownloadResult> {
  if (!FORCE_DOWNLOAD && (await fileExistsNonEmpty(destPath))) {
    return { status: 'cached' }
  }

  const res = await fetch(url, {
    headers: { 'User-Agent': 'lock-plus-asset-sync/1.0' },
    signal: AbortSignal.timeout(20_000),
  })
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} for ${url}`)
  }

  const buffer = Buffer.from(await res.arrayBuffer())
  if (buffer.length === 0) {
    throw new Error(`Empty response for ${url}`)
  }

  await mkdir(dirname(destPath), { recursive: true })
  await writeFile(destPath, buffer)
  return { status: 'downloaded', bytes: buffer.length }
}

async function runPool<T>(tasks: Array<() => Promise<T>>, concurrency: number): Promise<T[]> {
  const results = Array.from<T>({ length: tasks.length })
  let index = 0

  async function worker(): Promise<void> {
    while (index < tasks.length) {
      const current = index++
      const task = tasks[current]
      if (task) {
        results[current] = await task()
      }
    }
  }

  const workers = Array.from({
    length: Math.min(concurrency, tasks.length),
  }, () => worker())
  await Promise.all(workers)
  return results
}

function isUpgradeItem(item: Item): item is Upgrade {
  return 'item_slot_type' in item
}

const ORNAMENT_SUFFIXES: Record<string, string> = {
  'brawl-sigil-outer.webp': 'hud/core/brawl_sigil_outer.webp',
  'brawl-sigil-inner.webp': 'hud/core/brawl_sigil_inner.webp',
  'play-sigil-backer.svg': 'main_menu/hideout/play_sigil_backer.svg',
  'chalk-occult-2.webp': 'ranks/rank11_chalk.webp',
}

function enqueueOrnaments(
  bucketUrls: string[],
  enqueue: EnqueueFn,
): void {
  for (const [filename, suffix] of Object.entries(ORNAMENT_SUFFIXES)) {
    const url = bucketUrls.find(u => u.endsWith(`/${suffix}`) || u.endsWith(suffix))
    if (!url) {
      console.warn(`Ornament asset not found in bucket: ${filename} (${suffix})`)
      continue
    }
    enqueue(url, `ornaments/${filename}`, () => {})
  }
}

function enqueueSemanticIcons(
  iconSuffixes: Record<string, string>,
  bucketUrls: string[],
  manifest: LocalAssetsManifest,
  enqueue: EnqueueFn,
): void {
  for (const [key, suffix] of Object.entries(iconSuffixes)) {
    const url = bucketUrls.find(u => u.endsWith(`/${suffix}`) || u.endsWith(suffix))
    if (!url) {
      console.warn(`Semantic icon not found in bucket: ${key} (${suffix})`)
      continue
    }
    const ext = getExtensionFromUrl(url, extname(suffix) || '.svg')
    enqueue(url, `icons/${sanitizeName(key)}${ext}`, (publicUrl) => {
      manifest.icons[key] = publicUrl
    })
  }
}

function enqueueHeroPortraits(
  heroes: Hero[],
  manifest: LocalAssetsManifest,
  enqueue: EnqueueFn,
): void {
  for (const hero of heroes) {
    const slug = sanitizeName(hero.class_name || `hero_${hero.id}`)
    const smallUrl = hero.images?.icon_image_small_webp || hero.images?.icon_image_small || ''
    const cardUrl = hero.images?.icon_hero_card_webp || hero.images?.icon_hero_card || ''

    if (smallUrl) {
      const ext = getExtensionFromUrl(smallUrl, '.webp')
      enqueue(smallUrl, `heroes/${slug}-small${ext}`, (publicUrl) => {
        manifest.heroes[hero.class_name] ??= {}
        manifest.heroes[hero.class_name]!.small = publicUrl
      })
    }
    if (cardUrl) {
      const ext = getExtensionFromUrl(cardUrl, '.webp')
      enqueue(cardUrl, `heroes/${slug}-card${ext}`, (publicUrl) => {
        manifest.heroes[hero.class_name] ??= {}
        manifest.heroes[hero.class_name]!.card = publicUrl
      })
    }
  }
}

function enqueueUpgradeItems(
  items: Item[],
  manifest: LocalAssetsManifest,
  enqueue: EnqueueFn,
): void {
  for (const item of items) {
    if (!isUpgradeItem(item))
      continue
    const itemUrl = item.shop_image_webp || item.shop_image || item.image_webp || item.image || ''
    if (!itemUrl)
      continue
    const slug = sanitizeName(item.class_name || `item_${item.id}`)
    const ext = getExtensionFromUrl(itemUrl, '.webp')
    enqueue(itemUrl, `items/${slug}${ext}`, (publicUrl) => {
      manifest.items[item.class_name] = publicUrl
    })
  }
}

function enqueueRankBadges(
  ranks: Rank[],
  manifest: LocalAssetsManifest,
  enqueue: EnqueueFn,
): void {
  for (const rank of ranks) {
    if (!Number.isInteger(rank.tier) || rank.tier < 0)
      continue
    const tierKey = sanitizeName(String(rank.tier))
    if (!tierKey)
      continue
    const images = (rank.images ?? {}) as Record<string, string | undefined>

    const largeUrl = images.large_webp || images.large || ''
    if (largeUrl) {
      const ext = getExtensionFromUrl(largeUrl, '.webp')
      enqueue(largeUrl, `ranks/tier-${tierKey}-large${ext}`, (publicUrl) => {
        manifest.ranks[tierKey] ??= {}
        manifest.ranks[tierKey]!.large = publicUrl
      })
    }

    for (let sub = 1; sub <= 6; sub += 1) {
      const subUrl
        = images[`subrank${sub}_webp`]
          || images[`subrank${sub}`]
          || images[`small_subrank${sub}_webp`]
          || images[`large_subrank${sub}`]
          || ''
      if (!subUrl)
        continue
      const ext = getExtensionFromUrl(subUrl, '.webp')
      enqueue(subUrl, `ranks/tier-${tierKey}-subrank${sub}${ext}`, (publicUrl) => {
        manifest.ranks[tierKey] ??= {}
        manifest.ranks[tierKey]![`subrank${sub}`] = publicUrl
      })
    }
  }
}

function sortRecord<T>(obj: Record<string, T>): Record<string, T> {
  return Object.fromEntries(Object.entries(obj).sort(([a], [b]) => a.localeCompare(b)))
}

async function main(): Promise<void> {
  const iconSuffixes = JSON.parse(await readFile(ICON_SUFFIXES_PATH, 'utf8')) as Record<string, string>

  const headers: Record<string, string> = { Accept: 'application/json' }
  if (process.env.NUXT_DEADLOCK_API_KEY) {
    headers['X-API-Key'] = process.env.NUXT_DEADLOCK_API_KEY
  }

  const configuration = new Configuration({
    basePath: API_BASE,
    baseOptions: { timeout: 20000, headers },
  })

  const assetsBucket = new AssetsBucketApi(configuration)
  const heroesApi = new HeroesApi(configuration)
  const itemsApi = new ItemsApi(configuration)
  const ranksApi = new RanksApi(configuration)

  console.log(`Fetching metadata from ${API_BASE}...`)
  const [iconsTreeRes, imagesTreeRes, heroesRes, itemsRes, ranksRes] = await Promise.all([
    assetsBucket.icons(),
    assetsBucket.images(),
    heroesApi.listHeroes(),
    itemsApi.getItemsByType({ type: 'upgrade' }),
    ranksApi.listRanks(),
  ])

  const manifest: LocalAssetsManifest = {
    icons: {},
    heroes: {},
    items: {},
    ranks: {},
  }

  const downloadQueue: Array<() => Promise<TaskResult>> = []
  const enqueue: EnqueueFn = (url, relativePath, onSuccess) => {
    if (!url || typeof url !== 'string')
      return
    const destPath = resolve(PUBLIC_ASSETS_DIR, relativePath)
    if (!destPath.startsWith(`${PUBLIC_ASSETS_DIR}${sep}`))
      throw new Error(`Unsafe asset output path: ${relativePath}`)
    const publicUrl = `/game-assets/${relativePath.replaceAll('\\', '/')}`
    downloadQueue.push(async () => {
      try {
        const result = await downloadFile(url, destPath)
        onSuccess(publicUrl)
        return { ok: true, status: result.status, relativePath }
      }
      catch (err: unknown) {
        const message = err instanceof Error
          ? err.message
          : String(err)
        console.warn(`Failed to download ${relativePath}: ${message}`)
        return { ok: false, relativePath }
      }
    })
  }

  const bucketUrls: string[] = []
  collectLeafUrls(iconsTreeRes.data, bucketUrls)
  collectLeafUrls(imagesTreeRes.data, bucketUrls)

  enqueueSemanticIcons(iconSuffixes, bucketUrls, manifest, enqueue)
  enqueueOrnaments(bucketUrls, enqueue)
  enqueueHeroPortraits(heroesRes.data, manifest, enqueue)
  enqueueUpgradeItems(itemsRes.data, manifest, enqueue)
  enqueueRankBadges(ranksRes.data, manifest, enqueue)

  console.log(`Syncing ${downloadQueue.length} assets (concurrency=${CONCURRENCY})...`)
  const results = await runPool(downloadQueue, CONCURRENCY)

  const downloaded = results.filter(r => r?.ok && r.status === 'downloaded').length
  const cached = results.filter(r => r?.ok && r.status === 'cached').length
  const failed = results.filter(r => !r?.ok).length

  const sortedManifest = {
    icons: sortRecord(manifest.icons),
    heroes: Object.fromEntries(
      Object.entries(manifest.heroes)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => [
          k,
          sortRecord(v),
        ]),
    ),
    items: sortRecord(manifest.items),
    ranks: Object.fromEntries(
      Object.entries(manifest.ranks)
        .sort(([a], [b]) => Number(a) - Number(b))
        .map(([k, v]) => [
          k,
          sortRecord(v),
        ]),
    ),
  }

  await mkdir(dirname(MANIFEST_PATH), { recursive: true })
  await writeFile(MANIFEST_PATH, `${JSON.stringify(sortedManifest, null, 2)}\n`, 'utf8')

  console.log(
    `Done: ${downloaded} downloaded, ${cached} cached, ${failed} failed. Manifest -> ${MANIFEST_PATH}`,
  )
  if (failed > 0)
    process.exitCode = 1
}

function formatSafeError(err: unknown): string {
  if (err instanceof Error) {
    const record = err as Error & { response?: { status?: unknown }, code?: unknown }
    const status = typeof record.response?.status === 'number'
      ? ` (HTTP ${record.response.status})`
      : ''
    const code = typeof record.code === 'string'
      ? ` [${record.code}]`
      : ''
    return `${err.name}: ${err.message}${status}${code}`
  }
  return String(err)
}

main().catch((err: unknown) => {
  console.error(`Asset sync failed: ${formatSafeError(err)}`)
  process.exitCode = 1
})
