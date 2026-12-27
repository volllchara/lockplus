import type { Ability, AnalyticsAbilityMaxFirstStats, GenericData, HashMapItemSlotTypeVecMapModCostBonusValueInner, Hero, Item, ItemFlowStats, ItemPermutationStats, ItemStats, ItemWpaStats, MapData, MiscEntity, PlayerPerformanceCurvePoint, Rank, Upgrade } from 'deadlock_api_client'
import type {
  RawDamageMatrixPayload,
  RawDeathDetailPayload,
  RawMidBossPayload,
  RawObjectivePayload,
  RawPlayerItemPayload,
  RawPlayerStatPayload,
  RawPowerUpBuffPayload,
} from '~~/shared/analyzer/match-normalizer'
import type {
  AbilityMaxFirstEntry,
  CatalogAbility,
  CatalogBuffInfo,
  CatalogHero,
  CatalogItem,
  CatalogLaneInfo,
  CatalogMapInfo,
  CostBonusStep,
  DeadlockCatalog,
  DeadlockSemanticIcons,
  EnemyHeroItemStatEntry,
  HeroCostBonuses,
  ItemFlowData,
  ItemPairStat,
  ItemSlotType,
  ItemStatEntry,
  ItemWpaEntry,
  ItemWpaStateEntry,
  MatchPlayer,
  NormalizedMatch,
  PerformanceCurvePoint,
  RankTierInfo,
} from '~~/shared/types/deadlock'
import {
  AnalyticsApi,
  AssetsBucketApi,
  Configuration,
  GenericDataApi,
  HeroesApi,
  ItemsApi,
  MapApi,
  MatchesApi,
  MiscEntitiesApi,
  PatchesApi,
  RanksApi,
  SteamApi,
} from 'deadlock_api_client'
import { createError } from 'h3'
import { DEFAULT_HERO_COST_BONUSES } from '~~/shared/analyzer/investments'
import { deriveHeroKitProfile, extractItemCombatStats } from '~~/shared/analyzer/item-stats'
import {
  computePatchAwareMinTimestamp,
  extractPlayerCustomStats,
  extractPlayerTotals,
  normalizeDamageMatrix,
  normalizeMidBossEvents,
  normalizeObjectivesAndFlexSlots,
  normalizePlayerBuffs,
  normalizePlayerDeaths,
  normalizePlayerItemsAndAbilities,
  normalizePlayerStatSnapshots,
  parseLatestBigPatchTimestamp,
} from '~~/shared/analyzer/match-normalizer'
import {
  computeMedianBadge,
  DEFAULT_FALLBACK_MIN_BADGE,
  DEFAULT_RANK_COLOR,
} from '~~/shared/analyzer/ranks'
import iconAssetSuffixes from '~~/shared/constants/icon-suffixes.json'
import {
  mergeLocalRankImages,
  resolveHeroCardImage,
  resolveHeroSmallImage,
  resolveItemImage,
} from '~~/shared/utils/local-assets'
import { BoundedTtlCache } from './cache'

/**
 * `/v1/matches/{match_id}/metadata` is typed as `object` in the OpenAPI schema
 * because it mirrors the decoded Valve protobuf `CMsgMatchMetaDataContents`.
 */
interface MatchMetadataPayload {
  match_info?: MatchMetadataInfo
}

interface MatchMetadataInfo {
  match_id: number
  duration_s?: number
  start_time?: number
  winning_team?: number
  game_mode?: number
  match_mode?: number
  average_badge?: number
  average_badge_team0?: number
  average_badge_team1?: number
  objectives?: RawObjectivePayload[]
  mid_boss?: RawMidBossPayload[]
  custom_user_stats?: Array<{ id?: number, name?: string }>
  banned_hero_ids?: number[]
  players?: MatchMetadataPlayer[]
  damage_matrix?: RawDamageMatrixPayload
}

interface MatchMetadataPlayer {
  account_id: number
  player_slot?: number
  team?: number
  hero_id: number
  kills?: number
  deaths?: number
  assists?: number
  net_worth?: number
  last_hits?: number
  denies?: number
  assigned_lane?: number
  level?: number
  player_rank_data?: {
    initial_display_rank?: number
  }
  hero_data?: {
    hero_build_id?: number
  }
  items?: RawPlayerItemPayload[]
  stats?: RawPlayerStatPayload[]
  death_details?: RawDeathDetailPayload[]
  power_up_buffs?: RawPowerUpBuffPayload[]
}

function createApiClients() {
  const config = useRuntimeConfig()
  const basePath = (config.deadlockApiBase || 'https://api.deadlock-api.com').replace(/\/$/, '')
  const headers: Record<string, string> = {
    Accept: 'application/json',
  }
  if (config.deadlockApiKey) {
    headers['X-API-Key'] = config.deadlockApiKey
  }

  const configuration = new Configuration({
    basePath,
    baseOptions: {
      timeout: 15000,
      headers,
    },
  })

  return {
    heroes: new HeroesApi(configuration),
    items: new ItemsApi(configuration),
    ranks: new RanksApi(configuration),
    steam: new SteamApi(configuration),
    matches: new MatchesApi(configuration),
    analytics: new AnalyticsApi(configuration),
    assetsBucket: new AssetsBucketApi(configuration),
    genericData: new GenericDataApi(configuration),
    miscEntities: new MiscEntitiesApi(configuration),
    patches: new PatchesApi(configuration),
    map: new MapApi(configuration),
  }
}

export function isAbortError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null)
    return false
  const e = err as { code?: unknown, name?: unknown }
  return e.code === 'ERR_CANCELED' || e.name === 'CanceledError' || e.name === 'AbortError'
}

function createAbortError(): Error {
  const cancel = new Error('Aborted')
  cancel.name = 'AbortError'
  return cancel
}

export function raceWithAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal)
    return promise
  if (signal.aborted)
    return Promise.reject(createAbortError())

  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(createAbortError())
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort)
        resolve(value)
      },
      (err) => {
        signal.removeEventListener('abort', onAbort)
        reject(err)
      },
    )
  })
}

function extractHttpErrorInfo(err: unknown): { status: number, retryAfter: string | null } {
  if (typeof err === 'object' && err !== null) {
    if ('response' in err) {
      const response = (
        err as { response?: { status?: unknown, headers?: Record<string, unknown> } }
      ).response
      const status = typeof response?.status === 'number'
        ? response.status
        : 502
      const rawRetry = response?.headers?.['retry-after'] ?? response?.headers?.['Retry-After']
      const retryAfter = typeof rawRetry === 'string' || typeof rawRetry === 'number'
        ? String(rawRetry)
        : null
      return { status, retryAfter }
    }
    if ('status' in err && typeof (err as { status?: unknown }).status === 'number') {
      return { status: (err as { status: number }).status, retryAfter: null }
    }
  }
  return { status: 502, retryAfter: null }
}

function toDeadlockError(err: unknown): never {
  if (isAbortError(err)) {
    throw err
  }

  const { status, retryAfter } = extractHttpErrorInfo(err)
  const retryHint = retryAfter
    ? ` (повторите через ~${retryAfter} с)`
    : ''

  if (status === 404) {
    throw createError({
      statusCode: 404,
      message: 'Матч с таким ID не найден или ещё не проиндексирован в Deadlock API.',
    })
  }
  if (status === 429) {
    throw createError({
      statusCode: 429,
      message: `Deadlock API временно ограничил частоту запросов (429)${retryHint}.`,
    })
  }
  if (status === 503 || status === 504) {
    throw createError({
      statusCode: status,
      message: `Аналитическая база Deadlock API сейчас перегружена (${status})${retryHint}.`,
    })
  }

  throw createError({
    statusCode: 502,
    message: 'Не удалось получить данные от Deadlock API. Попробуйте позже.',
  })
}

async function runApiCall<T>(call: () => Promise<{ data: T }>): Promise<T> {
  try {
    const response = await call()
    return response.data
  }
  catch (err: unknown) {
    toDeadlockError(err)
  }
}

/**
 * Simple concurrency semaphore to avoid triggering Deadlock API ClickHouse load shedding
 * (which advises against sending many uncached analytics queries in parallel).
 */
const MAX_CONCURRENT_CLICKHOUSE = 2
let activeClickhouseCount = 0
const clickhouseWaitQueue: Array<() => void> = []

async function withClickhouseSlot<T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  if (signal?.aborted) {
    const cancel = new Error('Aborted')
    cancel.name = 'AbortError'
    throw cancel
  }

  if (activeClickhouseCount >= MAX_CONCURRENT_CLICKHOUSE) {
    await new Promise<void>((resolve, reject) => {
      let release: () => void = () => {}
      const onAbort = () => {
        const idx = clickhouseWaitQueue.indexOf(release)
        if (idx >= 0)
          clickhouseWaitQueue.splice(idx, 1)
        const cancel = new Error('Aborted')
        cancel.name = 'AbortError'
        reject(cancel)
      }
      release = () => {
        signal?.removeEventListener('abort', onAbort)
        resolve()
      }
      signal?.addEventListener('abort', onAbort, { once: true })
      clickhouseWaitQueue.push(release)
    })
  }

  activeClickhouseCount += 1
  try {
    return await task()
  }
  finally {
    activeClickhouseCount -= 1
    const next = clickhouseWaitQueue.shift()
    if (next)
      next()
  }
}

/**
 * Quantize `min_unix_timestamp` to UTC midnight so every request within the same UTC day
 * shares identical query parameters and hits Deadlock API's 1-hour server-side cache.
 */
export function quantizeMinTimestampDays(daysAgo: number): number {
  const nowDayStartS = Math.floor(Date.now() / 86_400_000) * 86_400
  return nowDayStartS - daysAgo * 86_400
}

/**
 * Quantize badge (11..116) to its rank tier start (11, 21, ..., 111) to maximize cache hits
 * and match `item-wpa-stats` tier resolution.
 */
export function quantizeBadgeToTier(badge: number): number {
  const clamped = Math.max(11, Math.min(116, Math.round(badge || DEFAULT_FALLBACK_MIN_BADGE)))
  return Math.floor(clamped / 10) * 10 + 1
}

function stripMarkup(raw: string | null | undefined): string {
  if (!raw)
    return ''
  return raw
    .replace(/<svg[\s\S]*?<\/svg>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .trim()
    .slice(0, 260)
}

function rgbToHex(rgb?: number[] | null): string | null {
  if (!rgb || rgb.length < 3)
    return null
  return `#${rgb
    .slice(0, 3)
    .map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'))
    .join('')}`
}

function toSlotType(raw?: string): ItemSlotType {
  if (raw === 'weapon' || raw === 'vitality' || raw === 'spirit')
    return raw
  return 'weapon'
}

function isUpgradeItem(item: Item): item is Upgrade {
  return 'item_slot_type' in item
}

function isAbilityItem(item: Item): item is Ability {
  return !('item_slot_type' in item) && 'class_name' in item && 'id' in item
}

function normalizeCostBonusSteps(
  raw: HashMapItemSlotTypeVecMapModCostBonusValueInner[] | undefined,
  fallback: CostBonusStep[],
): CostBonusStep[] {
  if (!raw || raw.length === 0)
    return fallback
  const mapped = raw
    .filter(s => typeof s.gold_threshold === 'number' && typeof s.bonus === 'number')
    .map(s => ({
      goldThreshold: s.gold_threshold,
      bonus: s.bonus,
    }))
    .sort((a, b) => a.goldThreshold - b.goldThreshold)

  return mapped.length > 0
    ? mapped
    : fallback
}

function normalizeHeroCostBonuses(raw: Hero['cost_bonuses']): HeroCostBonuses {
  return {
    weapon: normalizeCostBonusSteps(raw?.weapon, DEFAULT_HERO_COST_BONUSES.weapon),
    vitality: normalizeCostBonusSteps(raw?.vitality, DEFAULT_HERO_COST_BONUSES.vitality),
    spirit: normalizeCostBonusSteps(raw?.spirit, DEFAULT_HERO_COST_BONUSES.spirit),
  }
}

function normalizeHeroPopularItems(
  raw: Hero['popular_items'],
): CatalogHero['popularItems'] | undefined {
  if (!raw)
    return undefined
  const mapList = (list: typeof raw.early_game) =>
    list.map(entry => ({
      itemId: entry.item_id,
      pickPct: entry.pick_pct,
      winratePct: entry.winrate_pct,
    }))
  return {
    early: mapList(raw.early_game),
    mid: mapList(raw.mid_game),
    late: mapList(raw.late_game),
  }
}

function normalizeRankImages(images: Rank['images']): Record<string, string> {
  const result: Record<string, string> = {}
  for (const [key, value] of Object.entries(images)) {
    if (typeof value === 'string' && value.length > 0) {
      result[key] = value
    }
  }
  return result
}

const CATALOG_TTL_MS = 6 * 60 * 60 * 1000
const ICONS_TTL_MS = 6 * 60 * 60 * 1000
const MATCH_TTL_MS = 10 * 60 * 1000
const HERO_ANALYTICS_TTL_MS = 2 * 60 * 60 * 1000
const PARTIAL_HERO_ANALYTICS_TTL_MS = 90 * 1000
const MATCHUP_ANALYTICS_TTL_MS = 30 * 60 * 1000
const LANE_ANALYTICS_TTL_MS = 2 * 60 * 60 * 1000
const MAX_CACHED_MATCHES = 32
const MAX_CACHED_HERO_ANALYTICS = 96
const MAX_CACHED_SCOPED_STATS = 128

interface HeroCoreAnalyticsBundle {
  baselineStats: ItemStatEntry[]
  enemyBucketStats: EnemyHeroItemStatEntry[]
  flowData: ItemFlowData | null
  pairStats: ItemPairStat[]
  wpaStats: ItemWpaEntry[]
  stateWpaStats: ItemWpaStateEntry[]
  performanceCurve: PerformanceCurvePoint[]
  abilityMaxFirstStats: AbilityMaxFirstEntry[]
}

let catalogCache: { data: DeadlockCatalog, expiresAt: number } | null = null
let iconsCache: { data: DeadlockSemanticIcons, expiresAt: number } | null = null
const matchCache = new BoundedTtlCache<NormalizedMatch>(MAX_CACHED_MATCHES)
const heroAnalyticsCache = new BoundedTtlCache<HeroCoreAnalyticsBundle>(MAX_CACHED_HERO_ANALYTICS)
const scopedItemStatsCache = new BoundedTtlCache<ItemStatEntry[]>(MAX_CACHED_SCOPED_STATS)

interface InFlightHeroAnalytics {
  promise: Promise<HeroCoreAnalyticsBundle>
  controller: AbortController
  subscribers: number
}

const inFlightHeroAnalytics = new Map<string, InFlightHeroAnalytics>()
const inFlightScopedStats = new Map<string, Promise<ItemStatEntry[]>>()
const inFlightMatches = new Map<string, Promise<NormalizedMatch>>()
let inFlightCatalog: Promise<DeadlockCatalog> | null = null
let inFlightIcons: Promise<DeadlockSemanticIcons> | null = null

const ICON_ASSET_SUFFIXES = iconAssetSuffixes as Record<keyof DeadlockSemanticIcons, string>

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

export async function fetchDeadlockIcons(): Promise<DeadlockSemanticIcons> {
  if (iconsCache && iconsCache.expiresAt > Date.now()) {
    return iconsCache.data
  }
  if (inFlightIcons) {
    return inFlightIcons
  }

  inFlightIcons = (async (): Promise<DeadlockSemanticIcons> => {
    const clients = createApiClients()
    const [iconsTree, imagesTree] = await Promise.all([
      runApiCall(() => clients.assetsBucket.icons()).catch(() => ({})),
      runApiCall(() => clients.assetsBucket.images()).catch(() => ({})),
    ])

    const urls: string[] = []
    collectLeafUrls(iconsTree, urls)
    collectLeafUrls(imagesTree, urls)

    const resolved = {} as DeadlockSemanticIcons
    let resolvedCount = 0
    for (const [key, suffix] of Object.entries(ICON_ASSET_SUFFIXES) as Array<
      [keyof DeadlockSemanticIcons, string]
    >) {
      const found = urls.find(url => url.endsWith(`/${suffix}`) || url.endsWith(suffix)) ?? ''
      resolved[key] = found
      if (found)
        resolvedCount += 1
    }

    if (resolvedCount > 0) {
      iconsCache = { data: resolved, expiresAt: Date.now() + ICONS_TTL_MS }
    }
    return resolved
  })().finally(() => {
    inFlightIcons = null
  })

  return inFlightIcons
}

function buildCatalogAbilities(rawAbilities: Item[]): {
  abilities: Record<number, CatalogAbility>
  abilitiesByClass: Record<string, CatalogAbility>
  rawByClass: Map<string, Ability>
} {
  const abilities: Record<number, CatalogAbility> = {}
  const abilitiesByClass: Record<string, CatalogAbility> = {}
  const rawByClass = new Map<string, Ability>()

  for (const ab of rawAbilities) {
    if (!isAbilityItem(ab))
      continue
    rawByClass.set(ab.class_name, ab)
    const entry: CatalogAbility = {
      id: ab.id,
      className: ab.class_name,
      name: ab.name || ab.class_name,
      heroId: ab.hero ?? null,
      abilityType: ab.ability_type ?? null,
      image: ab.image_webp || ab.image || '',
    }
    abilities[ab.id] = entry
    abilitiesByClass[ab.class_name] = entry
  }

  return { abilities, abilitiesByClass, rawByClass }
}

function buildCatalogPermanentBuffs(rawMisc: MiscEntity[]): Record<string, CatalogBuffInfo> {
  const permanentBuffs: Record<string, CatalogBuffInfo> = {}
  for (const entity of rawMisc) {
    if (!entity.is_permanent_pickup && !entity.buff_type_name)
      continue
    permanentBuffs[entity.class_name] = {
      className: entity.class_name,
      name: entity.name || entity.class_name,
      buffTypeName: entity.buff_type_name || entity.name || entity.class_name,
      unit: entity.buff_type_value_unit ?? null,
    }
  }
  return permanentBuffs
}

function buildCatalogLanes(genericData: GenericData | null): Record<number, CatalogLaneInfo> {
  const lanes: Record<number, CatalogLaneInfo> = {}
  if (!genericData?.lane_info)
    return lanes
  genericData.lane_info.forEach((lane, idx) => {
    if (!lane.lane_name || lane.lane_name.toLowerCase() === 'unused')
      return
    const laneIndex = idx + 1
    lanes[laneIndex] = {
      index: laneIndex,
      name: lane.lane_name,
      cssClass: lane.css_class ?? null,
    }
  })
  return lanes
}

function buildCatalogHeroes(
  rawHeroes: Hero[],
  rawAbilitiesByClass: Map<string, Ability>,
): Record<number, CatalogHero> {
  const heroes: Record<number, CatalogHero> = {}
  for (const h of rawHeroes) {
    const remoteCardImage = h.images.icon_hero_card_webp || h.images.icon_hero_card || ''
    const remoteSmallImage = h.images.icon_image_small_webp || h.images.icon_image_small || ''
    heroes[h.id] = {
      id: h.id,
      className: h.class_name,
      name: h.name,
      heroType: h.hero_type ?? null,
      cardImage: resolveHeroCardImage(h.class_name, remoteCardImage),
      smallImage: resolveHeroSmallImage(h.class_name, remoteSmallImage),
      verticalImage: h.images.top_bar_vertical_image_webp || h.images.top_bar_vertical_image || '',
      backgroundImage: h.images.background_image_webp || h.images.background_image || '',
      nameSvg: h.images.name_image ?? null,
      accentColor: rgbToHex(h.colors.ui),
      costBonuses: normalizeHeroCostBonuses(h.cost_bonuses),
      tags: Array.isArray(h.tags)
        ? h.tags
        : undefined,
      kit: deriveHeroKitProfile(h, rawAbilitiesByClass),
      popularItems: normalizeHeroPopularItems(h.popular_items),
    }
  }
  return heroes
}

function buildCatalogItems(
  rawItems: Item[],
  ruItemSummaryById: Map<number, string>,
): Record<number, CatalogItem> {
  const items: Record<number, CatalogItem> = {}
  for (const it of rawItems) {
    if (!isUpgradeItem(it))
      continue

    const summary
      = ruItemSummaryById.get(it.id)
        || stripMarkup(it.description?.desc)
        || stripMarkup(it.description?.active)
        || stripMarkup(it.description?.passive)

    const remoteImage = it.image_webp || it.image || ''
    const remoteShopImage = it.shop_image_webp || it.shop_image || remoteImage

    items[it.id] = {
      id: it.id,
      className: it.class_name,
      name: it.name,
      slotType: toSlotType(it.item_slot_type),
      tier: it.item_tier ?? 1,
      cost: it.cost ?? 0,
      isActive: Boolean(it.is_active_item),
      shopable: Boolean(it.shopable),
      image: resolveItemImage(it.class_name, remoteImage),
      shopImage: resolveItemImage(it.class_name, remoteShopImage),
      summary,
      componentClasses: Array.isArray(it.component_items)
        ? it.component_items
        : [],
      shopFilters: Array.isArray(it.shop_filters)
        ? it.shop_filters
        : undefined,
      disabledShopFilters: Array.isArray(it.disabled_shop_filters)
        ? it.disabled_shop_filters
        : undefined,
      corruptible: Boolean(it.corrupted_info),
      imbue: it.imbue ?? null,
      stats: extractItemCombatStats(it),
    }
  }
  return items
}

function buildCatalogMap(rawMap: MapData | null): CatalogMapInfo | null {
  if (!rawMap || !rawMap.radius)
    return null
  return {
    radius: rawMap.radius,
    midImage: rawMap.images.mid || rawMap.images.minimap || rawMap.images.plain || '',
    frameImage: rawMap.images.frame || '',
  }
}

export async function fetchDeadlockCatalog(): Promise<DeadlockCatalog> {
  if (catalogCache && catalogCache.expiresAt > Date.now()) {
    return catalogCache.data
  }
  if (inFlightCatalog) {
    return inFlightCatalog
  }

  inFlightCatalog = (async (): Promise<DeadlockCatalog> => {
    const clients = createApiClients()
    const [rawHeroes, rawItems, rawItemsRu, rawRanks, rawAbilities, rawGeneric, rawMisc, rawPatchDays, rawMap]
      = await Promise.all([
        runApiCall(() => clients.heroes.listHeroes()),
        runApiCall(() => clients.items.getItemsByType({ type: 'upgrade' })),
        runApiCall(() => clients.items.getItemsByType({ type: 'upgrade', language: 'russian' })).catch(
          () => [] as Item[],
        ),
        runApiCall(() => clients.ranks.listRanks()).catch(() => [] as Rank[]),
        runApiCall(() => clients.items.getItemsByType({ type: 'ability' })).catch(() => [] as Item[]),
        runApiCall(() => clients.genericData.getGenericData({ language: 'russian' })).catch(
          () => null as GenericData | null,
        ),
        runApiCall(() => clients.miscEntities.listMiscEntities({ language: 'russian' })).catch(
          () => [] as MiscEntity[],
        ),
        runApiCall(() => clients.patches.bigPatchDays()).catch(() => [] as string[]),
        runApiCall(() => clients.map.getMap()).catch(() => null as MapData | null),
      ])

    const ruItemSummaryById = new Map<number, string>()
    for (const it of rawItemsRu) {
      if (!isUpgradeItem(it))
        continue
      const ruSummary
        = stripMarkup(it.description?.desc)
          || stripMarkup(it.description?.active)
          || stripMarkup(it.description?.passive)
      if (ruSummary) {
        ruItemSummaryById.set(it.id, ruSummary)
      }
    }

    const { abilities, abilitiesByClass, rawByClass } = buildCatalogAbilities(rawAbilities)
    const heroes = buildCatalogHeroes(rawHeroes, rawByClass)
    const items = buildCatalogItems(rawItems, ruItemSummaryById)
    const permanentBuffs = buildCatalogPermanentBuffs(rawMisc)
    const lanes = buildCatalogLanes(rawGeneric)
    const latestBigPatchTs = parseLatestBigPatchTimestamp(rawPatchDays)

    const ranks: Record<number, RankTierInfo> = {}
    for (const r of rawRanks) {
      ranks[r.tier] = {
        tier: r.tier,
        name: r.name,
        color: r.color || DEFAULT_RANK_COLOR,
        images: mergeLocalRankImages(r.tier, normalizeRankImages(r.images)),
      }
    }

    const data: DeadlockCatalog = {
      heroes,
      items,
      ranks,
      abilities,
      abilitiesByClass,
      permanentBuffs,
      lanes,
      map: buildCatalogMap(rawMap),
      latestBigPatchTs,
    }
    catalogCache = { data, expiresAt: Date.now() + CATALOG_TTL_MS }
    return data
  })().finally(() => {
    inFlightCatalog = null
  })

  return inFlightCatalog
}

async function fetchSteamProfilesSafe(
  accountIds: number[],
  signal?: AbortSignal,
): Promise<Map<number, { name: string, avatar: string | null }>> {
  const map = new Map<number, { name: string, avatar: string | null }>()
  if (accountIds.length === 0)
    return map

  try {
    const clients = createApiClients()
    const profiles = await runApiCall(() => clients.steam.steam({ accountIds }, { signal }))
    for (const p of profiles) {
      if (p.personaname) {
        map.set(p.account_id, {
          name: p.personaname,
          avatar: p.avatarmedium || p.avatar || null,
        })
      }
    }
  }
  catch (err: unknown) {
    if (isAbortError(err))
      throw err
    // Gracefully fall back to generic player labels
  }

  return map
}

function normalizeMatchPlayer(
  p: MatchMetadataPlayer,
  index: number,
  profileMap: Map<number, { name: string, avatar: string | null }>,
  customStatNames: Map<number, string>,
): MatchPlayer {
  const lastStat = p.stats && p.stats.length > 0
    ? p.stats[p.stats.length - 1]
    : undefined
  const profile = profileMap.get(p.account_id)
  const rankRaw = p.player_rank_data?.initial_display_rank
  const rankBadge = typeof rankRaw === 'number' && rankRaw >= 11
    ? rankRaw
    : null
  const { items, abilityOrder } = normalizePlayerItemsAndAbilities(p.items)
  const statSnapshots = normalizePlayerStatSnapshots(p.stats)
  const deathDetails = normalizePlayerDeaths(p.death_details)
  const buffs = normalizePlayerBuffs(p.power_up_buffs)
  const customStats = extractPlayerCustomStats(lastStat, customStatNames)

  return {
    accountId: p.account_id,
    personaName: profile?.name ?? `Игрок #${p.player_slot ?? index + 1}`,
    avatarUrl: profile?.avatar ?? null,
    playerSlot: p.player_slot ?? index + 1,
    team: p.team === 1
      ? 1
      : 0,
    heroId: p.hero_id,
    kills: p.kills ?? 0,
    deaths: p.deaths ?? 0,
    assists: p.assists ?? 0,
    netWorth: p.net_worth ?? lastStat?.net_worth ?? 0,
    lastHits: p.last_hits ?? 0,
    denies: p.denies ?? 0,
    assignedLane: p.assigned_lane ?? 0,
    level: p.level ?? lastStat?.level ?? 1,
    rankBadge,
    items,
    abilityOrder: abilityOrder.length > 0
      ? abilityOrder
      : undefined,
    statSnapshots: statSnapshots.length > 0
      ? statSnapshots
      : undefined,
    deathDetails: deathDetails.length > 0
      ? deathDetails
      : undefined,
    buffs: buffs.length > 0
      ? buffs
      : undefined,
    customStats,
    totals: extractPlayerTotals(lastStat),
  }
}

function buildCustomStatNameMap(defs: MatchMetadataInfo['custom_user_stats']): Map<number, string> {
  const map = new Map<number, string>()
  for (const def of defs ?? []) {
    if (typeof def.id === 'number' && typeof def.name === 'string' && def.name.length > 0) {
      map.set(def.id, def.name)
    }
  }
  return map
}

function extractHeroBuildIds(rawPlayers: MatchMetadataPlayer[]): Record<number, number> | undefined {
  const result: Record<number, number> = {}
  let count = 0
  for (const p of rawPlayers) {
    const buildId = p.hero_data?.hero_build_id
    if (typeof buildId === 'number' && buildId > 0) {
      result[p.account_id] = buildId
      count += 1
    }
  }
  return count > 0
    ? result
    : undefined
}

function resolveMatchAverageBadge(info: MatchMetadataInfo, players: MatchPlayer[]): number | null {
  const playerMedianBadge = computeMedianBadge(players.map(p => p.rankBadge))
  const matchAverageBadge = info.average_badge && info.average_badge >= 11
    ? info.average_badge
    : null
  const team0Badge = info.average_badge_team0 && info.average_badge_team0 >= 11
    ? info.average_badge_team0
    : null
  const team1Badge = info.average_badge_team1 && info.average_badge_team1 >= 11
    ? info.average_badge_team1
    : null
  const teamMedianBadge = computeMedianBadge([team0Badge, team1Badge])
  return playerMedianBadge ?? matchAverageBadge ?? teamMedianBadge
}

export async function fetchNormalizedMatch(
  rawId: string,
  signal?: AbortSignal,
): Promise<NormalizedMatch> {
  const numericId = Number(rawId)
  if (!Number.isInteger(numericId) || numericId <= 0) {
    throw createError({
      statusCode: 400,
      message: 'Некорректный Match ID. Введите числовой идентификатор матча (например, 157818363).',
    })
  }

  const cacheKey = String(numericId)
  const cached = matchCache.get(cacheKey)
  if (cached) {
    return cached
  }
  if (signal?.aborted) {
    throw createAbortError()
  }

  let promise = inFlightMatches.get(cacheKey)
  if (!promise) {
    promise = (async (): Promise<NormalizedMatch> => {
      const clients = createApiClients()
      const payload = (await runApiCall(() =>
        clients.matches.metadata({ matchId: numericId }),
      )) as MatchMetadataPayload

      const info = payload.match_info
      if (!info || !Array.isArray(info.players) || info.players.length === 0) {
        throw createError({
          statusCode: 404,
          message: 'Метаданные матча не содержат списка игроков.',
        })
      }

      const accountIds = info.players.map(p => p.account_id).filter(id => id > 0)
      const profileMap = await fetchSteamProfilesSafe(accountIds)
      const customStatNames = buildCustomStatNameMap(info.custom_user_stats)
      const players = info.players.map((p, index) =>
        normalizeMatchPlayer(p, index, profileMap, customStatNames),
      )

      const averageBadge = resolveMatchAverageBadge(info, players)
      const { objectives, unlockedSlotsByTeam, walkerUnlockTimesByTeam }
        = normalizeObjectivesAndFlexSlots(info.objectives)
      const midBoss = normalizeMidBossEvents(info.mid_boss)
      const sampleTimesS = Array.isArray(info.damage_matrix?.sample_time_s)
        ? info.damage_matrix.sample_time_s
        : undefined
      const bannedHeroIds = Array.isArray(info.banned_hero_ids) && info.banned_hero_ids.length > 0
        ? info.banned_hero_ids
        : undefined

      const normalized: NormalizedMatch = {
        matchId: info.match_id || numericId,
        durationS: info.duration_s ?? 1800,
        startTime: info.start_time ?? 0,
        winningTeam: info.winning_team === 1
          ? 1
          : 0,
        gameMode: info.game_mode ?? 1,
        matchMode: info.match_mode ?? 1,
        averageBadge,
        unlockedSlotsByTeam,
        walkerUnlockTimesByTeam,
        objectives: objectives.length > 0
          ? objectives
          : undefined,
        midBoss: midBoss.length > 0
          ? midBoss
          : undefined,
        sampleTimesS,
        bannedHeroIds,
        heroBuildIds: extractHeroBuildIds(info.players),
        players,
        damageMatrix: normalizeDamageMatrix(info.damage_matrix),
      }

      matchCache.set(cacheKey, normalized, MATCH_TTL_MS)
      return normalized
    })().finally(() => {
      inFlightMatches.delete(cacheKey)
    })

    inFlightMatches.set(cacheKey, promise)
  }

  return raceWithAbort(promise, signal)
}

function mapItemStats(rows: ItemStats[]): ItemStatEntry[] {
  return rows.map(row => ({
    itemId: row.item_id,
    wins: row.wins,
    losses: row.losses,
    matches: row.matches,
    sold: row.sold ?? 0,
    avgBuyTimeS: row.avg_buy_time_s ?? 0,
    avgSellTimeS: row.avg_sell_time_s ?? 0,
  }))
}

function mapEnemyBucketItemStats(rows: ItemStats[]): EnemyHeroItemStatEntry[] {
  return rows
    .filter(row => row.bucket > 0)
    .map(row => ({
      enemyHeroId: row.bucket,
      itemId: row.item_id,
      wins: row.wins,
      losses: row.losses,
      matches: row.matches,
      sold: row.sold ?? 0,
      avgBuyTimeS: row.avg_buy_time_s ?? 0,
      avgSellTimeS: row.avg_sell_time_s ?? 0,
    }))
}

function mapWpaStats(rows: ItemWpaStats[]): ItemWpaEntry[] {
  return rows.map(row => ({
    itemId: row.item_id,
    wpa: row.wpa,
    wpaLow: row.wpa_low,
    wpaHigh: row.wpa_high,
    grade: row.grade,
    purchases: row.purchases,
    effectivePurchases: row.effective_purchases,
  }))
}

function mapStateWpaStats(rows: ItemWpaStats[]): ItemWpaStateEntry[] {
  return rows.map(row => ({
    itemId: row.item_id,
    bucket: row.bucket,
    standardError: row.standard_error,
    wpa: row.wpa,
    wpaLow: row.wpa_low,
    wpaHigh: row.wpa_high,
    grade: row.grade,
    purchases: row.purchases,
    effectivePurchases: row.effective_purchases,
  }))
}

function mapPerformanceCurve(rows: PlayerPerformanceCurvePoint[]): PerformanceCurvePoint[] {
  return rows.map(pt => ({
    gameTimeS: pt.game_time,
    netWorthAvg: pt.net_worth_avg,
    netWorthStd: pt.net_worth_std,
    creepKillsAvg: pt.creep_kills_avg,
    neutralKillsAvg: pt.neutral_kills_avg,
    deniesAvg: pt.denies_avg,
    playerDamageAvg: pt.player_damage_avg,
    bossDamageAvg: pt.boss_damage_avg,
    deathsAvg: pt.deaths_avg,
    goldLaneCreepAvg: pt.gold_lane_creep_avg,
    goldNeutralCreepAvg: pt.gold_neutral_creep_avg,
    goldBreakableAvg: pt.gold_breakable_avg,
    goldBossAvg: pt.gold_boss_avg,
    permanentBuffsAvg: pt.permanent_buffs_avg ?? null,
    samples: pt.samples,
  }))
}

function mapAbilityMaxFirst(rows: AnalyticsAbilityMaxFirstStats[]): AbilityMaxFirstEntry[] {
  return rows.map(row => ({
    abilityId: row.ability_id ?? null,
    wins: row.wins,
    losses: row.losses,
    matches: row.matches,
    players: row.players,
  }))
}

function toApiGameMode(gameMode: number): 'normal' | 'street_brawl' {
  return gameMode === 4
    ? 'street_brawl'
    : 'normal'
}

async function fetchHeroCoreAnalytics(
  heroId: number,
  tierBadge: number,
  apiGameMode: 'normal' | 'street_brawl',
  minUnixTimestamp: number,
  signal?: AbortSignal,
): Promise<HeroCoreAnalyticsBundle> {
  const cacheKey = `${heroId}:${tierBadge}:${apiGameMode}:${minUnixTimestamp}`

  const cached = heroAnalyticsCache.get(cacheKey)
  if (cached) {
    return cached
  }
  if (signal?.aborted) {
    throw createAbortError()
  }

  let flight = inFlightHeroAnalytics.get(cacheKey)
  if (!flight) {
    const upstreamController = new AbortController()
    const upstreamSignal = upstreamController.signal

    const promise = (async (): Promise<HeroCoreAnalyticsBundle> => {
      const clients = createApiClients()
      let hadPartialFailure = false
      const onFail = <T>(fallback: T) => (err: unknown): T => {
        if (isAbortError(err))
          throw err
        hadPartialFailure = true
        return fallback
      }

      const [rawStats, rawEnemyBuckets, rawFlow, rawPairs, rawWpa, rawStateWpa, rawPerfCurve, rawAbilityMax]
        = await Promise.all([
          withClickhouseSlot(() =>
            runApiCall(() =>
              clients.analytics.itemStats({
                heroId,
                gameMode: apiGameMode,
                minAverageBadge: tierBadge,
                minMatches: 35,
                minUnixTimestamp,
              }, { signal: upstreamSignal }),
            ), upstreamSignal).catch(onFail([] as ItemStats[])),
          withClickhouseSlot(() =>
            runApiCall(() =>
              clients.analytics.itemStats({
                heroId,
                bucket: 'enemy_hero',
                gameMode: apiGameMode,
                minAverageBadge: tierBadge,
                minMatches: 25,
                minUnixTimestamp,
              }, { signal: upstreamSignal }),
            ), upstreamSignal).catch(onFail([] as ItemStats[])),
          withClickhouseSlot(() =>
            runApiCall(() =>
              clients.analytics.itemFlowStats({
                heroIds: String(heroId),
                gameMode: apiGameMode,
                minAverageBadge: tierBadge,
                minMatches: 35,
                minUnixTimestamp,
              }, { signal: upstreamSignal }),
            ), upstreamSignal).catch(onFail(null as ItemFlowStats | null)),
          withClickhouseSlot(() =>
            runApiCall(() =>
              clients.analytics.itemPermutationStats({
                heroId,
                combSize: 2,
                gameMode: apiGameMode,
                minAverageBadge: tierBadge,
                minMatches: 60,
                minUnixTimestamp,
              }, { signal: upstreamSignal }),
            ), upstreamSignal).catch(onFail([] as ItemPermutationStats[])),
          apiGameMode === 'normal'
            ? withClickhouseSlot(() =>
                runApiCall(() =>
                  clients.analytics.itemWpaStats({
                    heroIds: String(heroId),
                    minAverageBadge: tierBadge,
                    minUnixTimestamp,
                    minPurchases: 20,
                  }, { signal: upstreamSignal }),
                ), upstreamSignal).catch(onFail([] as ItemWpaStats[]))
            : Promise.resolve([] as ItemWpaStats[]),
          apiGameMode === 'normal'
            ? withClickhouseSlot(() =>
                runApiCall(() =>
                  clients.analytics.itemWpaStats({
                    heroIds: String(heroId),
                    bucket: 'win_probability',
                    minAverageBadge: tierBadge,
                    minUnixTimestamp,
                    minPurchases: 20,
                  }, { signal: upstreamSignal }),
                ), upstreamSignal).catch(onFail([] as ItemWpaStats[]))
            : Promise.resolve([] as ItemWpaStats[]),
          withClickhouseSlot(() =>
            runApiCall(() =>
              clients.analytics.playerPerformanceCurve({
                heroIds: String(heroId),
                resolution: 0,
                gameMode: apiGameMode,
                minAverageBadge: tierBadge,
                minUnixTimestamp,
              }, { signal: upstreamSignal }),
            ), upstreamSignal).catch(onFail([] as PlayerPerformanceCurvePoint[])),
          withClickhouseSlot(() =>
            runApiCall(() =>
              clients.analytics.abilityMaxFirstStats({
                heroId,
                gameMode: apiGameMode,
                minAverageBadge: tierBadge,
                minUnixTimestamp,
                minMatches: 30,
              }, { signal: upstreamSignal }),
            ), upstreamSignal).catch(onFail([] as AnalyticsAbilityMaxFirstStats[])),
        ])

      const baselineStats = mapItemStats(rawStats)
      const enemyBucketStats = mapEnemyBucketItemStats(rawEnemyBuckets)

      const flowData: ItemFlowData | null
        = rawFlow && Array.isArray(rawFlow.nodes) && rawFlow.nodes.length > 0
          ? {
              totalMatches: rawFlow.summary.matches,
              avgNetWorth: rawFlow.summary.avg_net_worth || 35000,
              reachedPerColumn: rawFlow.reached_per_column,
              reachedWinsPerColumn: rawFlow.reached_wins_per_column ?? [],
              nodes: rawFlow.nodes.map(n => ({
                column: n.column,
                itemId: n.item_id,
                wins: n.wins,
                losses: n.losses,
                matches: n.matches,
                adjustedWinRate: n.adjusted_win_rate,
                avgNetWorthAtBuy: n.avg_net_worth_at_buy,
              })),
              edges: Array.isArray(rawFlow.edges)
                ? rawFlow.edges.map(e => ({
                    fromColumn: e.from_column,
                    fromItemId: e.from_item_id,
                    toItemId: e.to_item_id,
                    wins: e.wins,
                    losses: e.losses,
                    matches: e.matches,
                  }))
                : [],
            }
          : null

      const pairStats: ItemPairStat[] = rawPairs
        .filter(p => Array.isArray(p.item_ids) && p.item_ids.length === 2)
        .map(p => ({
          itemA: p.item_ids[0]!,
          itemB: p.item_ids[1]!,
          wins: p.wins,
          losses: p.losses,
          matches: p.matches,
        }))

      const wpaStats = mapWpaStats(rawWpa)
      const stateWpaStats = mapStateWpaStats(rawStateWpa)
      const performanceCurve = mapPerformanceCurve(rawPerfCurve)
      const abilityMaxFirstStats = mapAbilityMaxFirst(rawAbilityMax)

      const bundle: HeroCoreAnalyticsBundle = {
        baselineStats,
        enemyBucketStats,
        flowData,
        pairStats,
        wpaStats,
        stateWpaStats,
        performanceCurve,
        abilityMaxFirstStats,
      }

      // Prevent long-term cache poisoning: degraded bundles caused by transient 503/429 get a short 90s TTL
      if (baselineStats.length > 0 || flowData !== null || wpaStats.length > 0) {
        const ttlMs = hadPartialFailure
          ? PARTIAL_HERO_ANALYTICS_TTL_MS
          : HERO_ANALYTICS_TTL_MS
        heroAnalyticsCache.set(cacheKey, bundle, ttlMs)
      }

      return bundle
    })()

    const entry: InFlightHeroAnalytics = {
      controller: upstreamController,
      subscribers: 0,
      promise: promise.finally(() => {
        if (inFlightHeroAnalytics.get(cacheKey) === entry)
          inFlightHeroAnalytics.delete(cacheKey)
      }),
    }
    inFlightHeroAnalytics.set(cacheKey, entry)
    flight = entry
  }

  flight.subscribers += 1
  let detached = false
  const detach = () => {
    if (detached)
      return
    detached = true
    flight.subscribers -= 1
    if (flight.subscribers <= 0) {
      flight.controller.abort()
    }
  }

  signal?.addEventListener('abort', detach, { once: true })
  try {
    return await raceWithAbort(flight.promise, signal)
  }
  finally {
    signal?.removeEventListener('abort', detach)
    detach()
  }
}

async function fetchScopedEnemyItemStats(params: {
  heroId: number
  enemyHeroIds: number[]
  sameLaneFilter: boolean
  tierBadge: number
  apiGameMode: 'normal' | 'street_brawl'
  minUnixTimestamp: number
  minMatches: number
  ttlMs: number
  signal?: AbortSignal
}): Promise<ItemStatEntry[]> {
  const {
    heroId,
    enemyHeroIds,
    sameLaneFilter,
    tierBadge,
    apiGameMode,
    minUnixTimestamp,
    minMatches,
    ttlMs,
    signal,
  } = params
  if (enemyHeroIds.length === 0)
    return []
  if (signal?.aborted) {
    const cancel = new Error('Aborted')
    cancel.name = 'AbortError'
    throw cancel
  }

  const sortedIds = [
    ...new Set(enemyHeroIds),
  ].sort((a, b) => a - b)
  const cacheKey = `${sameLaneFilter ? 'lane' : 'vs'}:${heroId}:${tierBadge}:${apiGameMode}:${minUnixTimestamp}:${sortedIds.join(',')}`

  const cached = scopedItemStatsCache.get(cacheKey)
  if (cached) {
    return cached
  }

  let promise = inFlightScopedStats.get(cacheKey)
  if (!promise) {
    promise = withClickhouseSlot(async () => {
      const clients = createApiClients()
      const rows = await runApiCall(() =>
        clients.analytics.itemStats({
          heroId,
          enemyHeroIds: sortedIds.join(','),
          enemyHeroIdsAllMatch: false,
          sameLaneFilter: sameLaneFilter ? true : undefined,
          gameMode: apiGameMode,
          minAverageBadge: tierBadge,
          minMatches,
          minUnixTimestamp,
        }),
      )
      const mapped = mapItemStats(rows)
      if (mapped.length > 0) {
        scopedItemStatsCache.set(cacheKey, mapped, ttlMs)
      }
      return mapped
    })
      .catch(() => [] as ItemStatEntry[])
      .finally(() => {
        inFlightScopedStats.delete(cacheKey)
      })

    inFlightScopedStats.set(cacheKey, promise)
  }

  return raceWithAbort(promise, signal)
}

export async function fetchRankFilteredHeroAnalytics(params: {
  heroId: number
  requestedMinBadge: number
  enemyHeroIds: number[]
  laneEnemyHeroIds: number[]
  gameMode: number
  latestBigPatchTs?: number | null
  signal?: AbortSignal
}): Promise<{
  effectiveMinBadge: number
  rankTierExpanded: boolean
  timeWindowExpanded: boolean
  baselineStats: ItemStatEntry[]
  matchupStats: ItemStatEntry[]
  enemyBucketStats: EnemyHeroItemStatEntry[]
  laneStats: ItemStatEntry[]
  flowData: ItemFlowData | null
  pairStats: ItemPairStat[]
  wpaStats: ItemWpaEntry[]
  stateWpaStats: ItemWpaStateEntry[]
  performanceCurve: PerformanceCurvePoint[]
  abilityMaxFirstStats: AbilityMaxFirstEntry[]
}> {
  const {
    heroId,
    requestedMinBadge,
    enemyHeroIds,
    laneEnemyHeroIds,
    gameMode,
    latestBigPatchTs,
    signal,
  } = params
  const apiGameMode = toApiGameMode(gameMode)
  const fallbackMinTs = quantizeMinTimestampDays(30)
  const initialMinTs = computePatchAwareMinTimestamp(latestBigPatchTs)
  let activeMinTs = initialMinTs

  const initialTierBadge = quantizeBadgeToTier(requestedMinBadge)
  let effectiveMinBadge = initialTierBadge
  let core = await fetchHeroCoreAnalytics(heroId, effectiveMinBadge, apiGameMode, activeMinTs, signal)

  // If patch-scoped window has sparse sample, widen to 30d before stepping down rank tier
  if (
    activeMinTs > fallbackMinTs
    && (core.flowData?.totalMatches ?? 0) < 150
    && core.baselineStats.length < 12
  ) {
    activeMinTs = fallbackMinTs
    core = await fetchHeroCoreAnalytics(heroId, effectiveMinBadge, apiGameMode, activeMinTs, signal)
  }

  // If highest rank bracket still has too few matches for a rare/new hero, step down one rank tier cleanly
  if (
    (core.flowData?.totalMatches ?? 0) < 150
    && core.baselineStats.length < 12
    && effectiveMinBadge >= 81
  ) {
    effectiveMinBadge = Math.max(61, effectiveMinBadge - 10)
    core = await fetchHeroCoreAnalytics(heroId, effectiveMinBadge, apiGameMode, activeMinTs, signal)
  }

  const enemySet = new Set(enemyHeroIds)
  const matchEnemyBuckets = core.enemyBucketStats.filter(row => enemySet.has(row.enemyHeroId))

  const [matchupStats, laneStats] = await Promise.all([
    matchEnemyBuckets.length > 0
      ? Promise.resolve([] as ItemStatEntry[])
      : fetchScopedEnemyItemStats({
          heroId,
          enemyHeroIds,
          sameLaneFilter: false,
          tierBadge: effectiveMinBadge,
          apiGameMode,
          minUnixTimestamp: activeMinTs,
          minMatches: 25,
          ttlMs: MATCHUP_ANALYTICS_TTL_MS,
          signal,
        }),
    fetchScopedEnemyItemStats({
      heroId,
      enemyHeroIds: laneEnemyHeroIds,
      sameLaneFilter: true,
      tierBadge: effectiveMinBadge,
      apiGameMode,
      minUnixTimestamp: activeMinTs,
      minMatches: 15,
      ttlMs: LANE_ANALYTICS_TTL_MS,
      signal,
    }),
  ])

  return {
    effectiveMinBadge,
    rankTierExpanded: effectiveMinBadge < initialTierBadge,
    timeWindowExpanded: activeMinTs < initialMinTs,
    baselineStats: core.baselineStats,
    matchupStats,
    enemyBucketStats: matchEnemyBuckets,
    laneStats,
    flowData: core.flowData,
    pairStats: core.pairStats,
    wpaStats: core.wpaStats,
    stateWpaStats: core.stateWpaStats,
    performanceCurve: core.performanceCurve,
    abilityMaxFirstStats: core.abilityMaxFirstStats,
  }
}
