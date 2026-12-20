import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  AssetsBucketApi,
  Configuration,
  HeroesApi,
  ItemsApi,
  RanksApi,
} from 'deadlock_api_client'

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

function sanitizeName(raw) {
  return String(raw)
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
}

function getExtensionFromUrl(url, fallback = '.webp') {
  try {
    const pathname = new URL(url).pathname
    const ext = extname(pathname).toLowerCase()
    if (ext && /^\.[a-z0-9]{2,5}$/.test(ext)) {
      return ext
    }
  } catch {
    // ignore malformed url
  }
  return fallback
}

function collectLeafUrls(node, out) {
  if (typeof node === 'string') {
    out.push(node)
    return
  }
  if (node && typeof node === 'object') {
    for (const value of Object.values(node)) {
      collectLeafUrls(value, out)
    }
  }
}

async function fileExistsNonEmpty(filePath) {
  try {
    const info = await stat(filePath)
    return info.isFile() && info.size > 0
  } catch {
    return false
  }
}

async function downloadFile(url, destPath) {
  if (!FORCE_DOWNLOAD && (await fileExistsNonEmpty(destPath))) {
    return { status: 'cached' }
  }

  const res = await fetch(url, {
    headers: { 'User-Agent': 'lock-plus-asset-sync/1.0' },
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

async function runPool(tasks, concurrency) {
  const results = []
  let index = 0

  async function worker() {
    while (index < tasks.length) {
      const current = index++
      results[current] = await tasks[current]()
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, tasks.length) }, () => worker())
  await Promise.all(workers)
  return results
}

async function main() {
  const iconSuffixes = JSON.parse(await readFile(ICON_SUFFIXES_PATH, 'utf8'))

  const headers = { Accept: 'application/json' }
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

  const manifest = {
    icons: {},
    heroes: {},
    items: {},
    ranks: {},
  }

  const downloadQueue = []
  const enqueue = (url, relativePath, onSuccess) => {
    if (!url || typeof url !== 'string') return
    const destPath = join(PUBLIC_ASSETS_DIR, relativePath)
    const publicUrl = `/game-assets/${relativePath.replaceAll('\\', '/')}`
    downloadQueue.push(async () => {
      try {
        const result = await downloadFile(url, destPath)
        onSuccess(publicUrl)
        return { ok: true, status: result.status, relativePath }
      } catch (err) {
        console.warn(`Failed to download ${relativePath}: ${err.message}`)
        return { ok: false, relativePath }
      }
    })
  }

  // 1. Semantic UI icons
  const bucketUrls = []
  collectLeafUrls(iconsTreeRes.data, bucketUrls)
  collectLeafUrls(imagesTreeRes.data, bucketUrls)

  for (const [key, suffix] of Object.entries(iconSuffixes)) {
    const url = bucketUrls.find((u) => u.endsWith(`/${suffix}`) || u.endsWith(suffix))
    if (!url) {
      console.warn(`Semantic icon not found in bucket: ${key} (${suffix})`)
      continue
    }
    const ext = getExtensionFromUrl(url, extname(suffix) || '.svg')
    enqueue(url, `icons/${sanitizeName(key)}${ext}`, (publicUrl) => {
      manifest.icons[key] = publicUrl
    })
  }

  // 2. Hero portraits (small + card)
  for (const hero of heroesRes.data) {
    const slug = sanitizeName(hero.class_name || `hero_${hero.id}`)
    const smallUrl = hero.images?.icon_image_small_webp || hero.images?.icon_image_small || ''
    const cardUrl = hero.images?.icon_hero_card_webp || hero.images?.icon_hero_card || ''

    if (smallUrl) {
      const ext = getExtensionFromUrl(smallUrl, '.webp')
      enqueue(smallUrl, `heroes/${slug}-small${ext}`, (publicUrl) => {
        manifest.heroes[hero.class_name] ??= {}
        manifest.heroes[hero.class_name].small = publicUrl
      })
    }
    if (cardUrl) {
      const ext = getExtensionFromUrl(cardUrl, '.webp')
      enqueue(cardUrl, `heroes/${slug}-card${ext}`, (publicUrl) => {
        manifest.heroes[hero.class_name] ??= {}
        manifest.heroes[hero.class_name].card = publicUrl
      })
    }
  }

  // 3. Upgrade item icons
  for (const item of itemsRes.data) {
    if (!('item_slot_type' in item)) continue
    const itemUrl = item.shop_image_webp || item.shop_image || item.image_webp || item.image || ''
    if (!itemUrl) continue
    const slug = sanitizeName(item.class_name || `item_${item.id}`)
    const ext = getExtensionFromUrl(itemUrl, '.webp')
    enqueue(itemUrl, `items/${slug}${ext}`, (publicUrl) => {
      manifest.items[item.class_name] = publicUrl
    })
  }

  // 4. Rank tier & subrank badges
  for (const rank of ranksRes.data) {
    const tierKey = String(rank.tier)
    const images = rank.images || {}

    const largeUrl = images.large_webp || images.large || ''
    if (largeUrl) {
      const ext = getExtensionFromUrl(largeUrl, '.webp')
      enqueue(largeUrl, `ranks/tier-${tierKey}-large${ext}`, (publicUrl) => {
        manifest.ranks[tierKey] ??= {}
        manifest.ranks[tierKey].large = publicUrl
      })
    }

    for (let sub = 1; sub <= 6; sub += 1) {
      const subUrl =
        images[`subrank${sub}_webp`]
        || images[`subrank${sub}`]
        || images[`small_subrank${sub}_webp`]
        || images[`large_subrank${sub}`]
        || ''
      if (!subUrl) continue
      const ext = getExtensionFromUrl(subUrl, '.webp')
      enqueue(subUrl, `ranks/tier-${tierKey}-subrank${sub}${ext}`, (publicUrl) => {
        manifest.ranks[tierKey] ??= {}
        manifest.ranks[tierKey][`subrank${sub}`] = publicUrl
      })
    }
  }

  console.log(`Syncing ${downloadQueue.length} assets (concurrency=${CONCURRENCY})...`)
  const results = await runPool(downloadQueue, CONCURRENCY)

  const downloaded = results.filter((r) => r?.ok && r.status === 'downloaded').length
  const cached = results.filter((r) => r?.ok && r.status === 'cached').length
  const failed = results.filter((r) => !r?.ok).length

  // Sort manifest keys deterministically for clean diffs
  const sortObject = (obj) =>
    Object.fromEntries(Object.entries(obj).sort(([a], [b]) => a.localeCompare(b)))

  const sortedManifest = {
    icons: sortObject(manifest.icons),
    heroes: Object.fromEntries(
      Object.entries(manifest.heroes)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => [k, sortObject(v)]),
    ),
    items: sortObject(manifest.items),
    ranks: Object.fromEntries(
      Object.entries(manifest.ranks)
        .sort(([a], [b]) => Number(a) - Number(b))
        .map(([k, v]) => [k, sortObject(v)]),
    ),
  }

  await mkdir(dirname(MANIFEST_PATH), { recursive: true })
  await writeFile(MANIFEST_PATH, `${JSON.stringify(sortedManifest, null, 2)}\n`, 'utf8')

  console.log(
    `Done: ${downloaded} downloaded, ${cached} cached, ${failed} failed. Manifest -> ${MANIFEST_PATH}`,
  )
}

main().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
