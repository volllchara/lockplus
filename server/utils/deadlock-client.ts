import type { ClickhouseMatchInfo, HashMapItemSlotTypeVecMapModCostBonusValueInner, Hero, Item, ItemFlowStats, ItemPermutationStats, ItemStats, ItemWpaStats, Rank, Upgrade } from 'deadlock_api_client'
import type {
  CatalogHero,
  CatalogItem,
  CostBonusStep,
  DamageMatrixDealer,
  DeadlockCatalog,
  DeadlockSemanticIcons,
  HeroCostBonuses,
  ItemFlowData,
  ItemPairStat,
  ItemSlotType,
  ItemStatEntry,
  ItemWpaEntry,
  MatchPlayer,
  NormalizedMatch,
  RankTierInfo,
} from '~~/shared/types/deadlock'
import {
  AnalyticsApi,
  AssetsBucketApi,

  Configuration,

  HeroesApi,

  ItemsApi,

  MatchesApi,

  RanksApi,
  SteamApi,

} from 'deadlock_api_client'
import { createError } from 'h3'
import { DEFAULT_HERO_COST_BONUSES } from '~~/shared/analyzer/investments'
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
  objectives?: Array<{
    team?: number
    team_objective_id?: number
    destroyed_time_s?: number
  }>
  players?: MatchMetadataPlayer[]
  damage_matrix?: {
    damage_dealers?: Array<{
      dealer_player_slot: number
      damage_sources?: Array<{
        source_details_index: number
        damage_to_players?: Array<{
          target_player_slot: number
          damage?: number[]
        }>
      }>
    }>
    source_details?: {
      stat_type?: number[]
      source_name?: string[]
    }
  }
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
  items?: Array<{
    item_id: number
    game_time_s?: number
    sold_time_s?: number
  }>
  stats?: Array<Record<string, number>>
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
  }
}

export function isAbortError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null)
    return false
  const e = err as { code?: unknown, name?: unknown }
  return e.code === 'ERR_CANCELED' || e.name === 'CanceledError' || e.name === 'AbortError'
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
      statusMessage: 'Матч с таким ID не найден или еще не проиндексирован в Deadlock API.',
    })
  }
  if (status === 429) {
    throw createError({
      statusCode: 429,
      statusMessage: `Deadlock API временно ограничил частоту запросов (429)${retryHint}.`,
    })
  }
  if (status === 503 || status === 504) {
    throw createError({
      statusCode: status,
      statusMessage: `Аналитическая база Deadlock API сейчас перегружена (${status})${retryHint}.`,
    })
  }

  throw createError({
    statusCode: 502,
    statusMessage: 'Не удалось получить данные от Deadlock API. Попробуйте позже.',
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
const MATCHUP_ANALYTICS_TTL_MS = 30 * 60 * 1000
const LANE_ANALYTICS_TTL_MS = 2 * 60 * 60 * 1000
const MAX_CACHED_MATCHES = 32
const MAX_CACHED_HERO_ANALYTICS = 96
const MAX_CACHED_SCOPED_STATS = 128

interface HeroCoreAnalyticsBundle {
  baselineStats: ItemStatEntry[]
  flowData: ItemFlowData | null
  pairStats: ItemPairStat[]
  wpaStats: ItemWpaEntry[]
}

let catalogCache: { data: DeadlockCatalog, expiresAt: number } | null = null
let iconsCache: { data: DeadlockSemanticIcons, expiresAt: number } | null = null
const matchCache = new Map<string, { data: NormalizedMatch, expiresAt: number }>()
const heroAnalyticsCache = new Map<string, { data: HeroCoreAnalyticsBundle, expiresAt: number }>()
const scopedItemStatsCache = new Map<string, { data: ItemStatEntry[], expiresAt: number }>()

const inFlightHeroAnalytics = new Map<string, Promise<HeroCoreAnalyticsBundle>>()
const inFlightScopedStats = new Map<string, Promise<ItemStatEntry[]>>()

function setBoundedCache<V>(
  map: Map<string, { data: V, expiresAt: number }>,
  key: string,
  data: V,
  ttlMs: number,
  maxSize: number,
): void {
  if (map.size >= maxSize) {
    const oldest = map.keys().next().value
    if (oldest)
      map.delete(oldest)
  }
  map.set(key, { data, expiresAt: Date.now() + ttlMs })
}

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
}

export async function fetchDeadlockCatalog(): Promise<DeadlockCatalog> {
  if (catalogCache && catalogCache.expiresAt > Date.now()) {
    return catalogCache.data
  }

  const clients = createApiClients()
  const [rawHeroes, rawItems, rawItemsRu, rawRanks] = await Promise.all([
    runApiCall(() => clients.heroes.listHeroes()),
    runApiCall(() => clients.items.getItemsByType({ type: 'upgrade' })),
    runApiCall(() => clients.items.getItemsByType({ type: 'upgrade', language: 'russian' })).catch(
      () => [] as Item[],
    ),
    runApiCall(() => clients.ranks.listRanks()).catch(() => [] as Rank[]),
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
      popularItems: normalizeHeroPopularItems(h.popular_items),
    }
  }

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
    }
  }

  const ranks: Record<number, RankTierInfo> = {}
  for (const r of rawRanks) {
    ranks[r.tier] = {
      tier: r.tier,
      name: r.name,
      color: r.color || DEFAULT_RANK_COLOR,
      images: mergeLocalRankImages(r.tier, normalizeRankImages(r.images)),
    }
  }

  const data: DeadlockCatalog = { heroes, items, ranks }
  catalogCache = { data, expiresAt: Date.now() + CATALOG_TTL_MS }
  return data
}

function normalizeDamageMatrix(raw: MatchMetadataInfo['damage_matrix']): DamageMatrixDealer[] {
  if (!raw?.damage_dealers || !raw.source_details?.stat_type || !raw.source_details?.source_name) {
    return []
  }

  const statTypes = raw.source_details.stat_type
  const sourceNames = raw.source_details.source_name
  const keptStatTypes = new Set([0, 1, 6])

  const result: DamageMatrixDealer[] = []

  for (const dealer of raw.damage_dealers) {
    const sources: DamageMatrixDealer['sources'] = []
    for (const src of dealer.damage_sources ?? []) {
      const statType = statTypes[src.source_details_index]
      const sourceName = sourceNames[src.source_details_index]
      if (statType === undefined || !sourceName || !keptStatTypes.has(statType))
        continue
      if (statType === 0 && !['Bullet', 'Ability', 'Melee'].includes(sourceName))
        continue

      const targets = (src.damage_to_players ?? [])
        .map((tp) => {
          const arr = tp.damage ?? []
          const finalValue = arr.length > 0
            ? (arr[arr.length - 1] ?? 0)
            : 0
          return { targetSlot: tp.target_player_slot, finalValue }
        })
        .filter(t => t.finalValue > 0)

      if (targets.length > 0) {
        sources.push({ statType, sourceName, targets })
      }
    }

    if (sources.length > 0) {
      result.push({ dealerSlot: dealer.dealer_player_slot, sources })
    }
  }

  return result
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

export async function fetchNormalizedMatch(
  rawId: string,
  signal?: AbortSignal,
): Promise<NormalizedMatch> {
  const numericId = Number(rawId)
  if (!Number.isInteger(numericId) || numericId <= 0) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Некорректный Match ID. Введите числовой идентификатор матча (например, 157818363).',
    })
  }

  const cacheKey = String(numericId)
  const cached = matchCache.get(cacheKey)
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data
  }

  const clients = createApiClients()
  const payload = (await runApiCall(() =>
    clients.matches.metadata({ matchId: numericId }, { signal }),
  )) as MatchMetadataPayload

  const info = payload.match_info
  if (!info || !Array.isArray(info.players) || info.players.length === 0) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Метаданные матча не содержат списка игроков.',
    })
  }

  const accountIds = info.players.map(p => p.account_id).filter(id => id > 0)
  const profileMap = await fetchSteamProfilesSafe(accountIds, signal)

  const players: MatchPlayer[] = info.players.map((p, index) => {
    const lastStat = p.stats && p.stats.length > 0
      ? p.stats[p.stats.length - 1]
      : undefined
    const profile = profileMap.get(p.account_id)
    const rankRaw = p.player_rank_data?.initial_display_rank
    const rankBadge = typeof rankRaw === 'number' && rankRaw >= 11
      ? rankRaw
      : null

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
      items: (p.items ?? []).map(it => ({
        itemId: it.item_id,
        gameTimeS: it.game_time_s ?? 0,
        soldTimeS: it.sold_time_s ?? 0,
      })),
      totals: {
        playerDamage: lastStat?.player_damage ?? 0,
        playerDamageTaken: lastStat?.player_damage_taken ?? 0,
        playerHealing: lastStat?.player_healing ?? 0,
        selfHealing: lastStat?.self_healing ?? 0,
        teammateHealing: lastStat?.teammate_healing ?? 0,
        healPrevented: lastStat?.heal_prevented ?? 0,
        damageMitigated: lastStat?.damage_mitigated ?? 0,
        weaponPower: lastStat?.weapon_power ?? 0,
        techPower: lastStat?.tech_power ?? 0,
        bulletKills: lastStat?.bullet_kills ?? 0,
        abilityKills: lastStat?.ability_kills ?? 0,
        meleeKills: lastStat?.melee_kills ?? 0,
      },
    }
  })

  // Compute exact match average rank from per-player display ranks, falling back to match/team badges
  const playerMedianBadge = computeMedianBadge(players.map(p => p.rankBadge))
  const matchAverageBadge
    = info.average_badge && info.average_badge >= 11
      ? info.average_badge
      : null
  const teamMedianBadge = computeMedianBadge([
    info.average_badge_team0 && info.average_badge_team0 >= 11
      ? info.average_badge_team0
      : null,
    info.average_badge_team1 && info.average_badge_team1 >= 11
      ? info.average_badge_team1
      : null,
  ])
  const averageBadge = playerMedianBadge ?? matchAverageBadge ?? teamMedianBadge

  // Compute unlocked Flex slots (9 base + up to 3 Flex) from destroyed enemy objectives
  const unlockedSlotsByTeam: [number, number] | undefined
    = Array.isArray(info.objectives) && info.objectives.length > 0
      ? ([0, 1].map((teamIdx) => {
          const destroyedEnemy = info.objectives!.filter(
            o => o.team !== teamIdx && (o.destroyed_time_s ?? 0) > 0,
          )
          const guardians = destroyedEnemy.filter(o => (o.team_objective_id ?? 0) <= 4).length
          const walkers = destroyedEnemy.filter(
            o => (o.team_objective_id ?? 0) >= 5 && (o.team_objective_id ?? 0) <= 8,
          ).length
          const base = destroyedEnemy.filter(o => (o.team_objective_id ?? 0) >= 9).length
          const flex
            = (guardians >= 2
              ? 1
              : 0) + (walkers >= 2
              ? 1
              : 0) + (walkers >= 3 || base >= 1
              ? 1
              : 0)
          return Math.min(12, 9 + flex)
        }) as [number, number])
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
    players,
    damageMatrix: normalizeDamageMatrix(info.damage_matrix),
  }

  setBoundedCache(matchCache, cacheKey, normalized, MATCH_TTL_MS, MAX_CACHED_MATCHES)
  return normalized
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

function toApiGameMode(gameMode: number): 'normal' | 'street_brawl' {
  return gameMode === 4
    ? 'street_brawl'
    : 'normal'
}

async function fetchHeroCoreAnalytics(
  heroId: number,
  tierBadge: number,
  apiGameMode: 'normal' | 'street_brawl',
): Promise<HeroCoreAnalyticsBundle> {
  const minUnixTimestamp = quantizeMinTimestampDays(30)
  const cacheKey = `${heroId}:${tierBadge}:${apiGameMode}:${minUnixTimestamp}`

  const cached = heroAnalyticsCache.get(cacheKey)
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data
  }

  const existing = inFlightHeroAnalytics.get(cacheKey)
  if (existing) {
    return existing
  }

  const promise = (async (): Promise<HeroCoreAnalyticsBundle> => {
    const clients = createApiClients()

    const [rawStats, rawFlow, rawPairs, rawWpa] = await Promise.all([
      withClickhouseSlot(() =>
        runApiCall(() =>
          clients.analytics.itemStats({
            heroId,
            gameMode: apiGameMode,
            minAverageBadge: tierBadge,
            minMatches: 35,
            minUnixTimestamp,
          }),
        ),
      ).catch(() => [] as ItemStats[]),
      withClickhouseSlot(() =>
        runApiCall(() =>
          clients.analytics.itemFlowStats({
            heroIds: String(heroId),
            gameMode: apiGameMode,
            minAverageBadge: tierBadge,
            minMatches: 35,
            minUnixTimestamp,
          }),
        ),
      ).catch(() => null as ItemFlowStats | null),
      withClickhouseSlot(() =>
        runApiCall(() =>
          clients.analytics.itemPermutationStats({
            heroId,
            combSize: 2,
            gameMode: apiGameMode,
            minAverageBadge: tierBadge,
            minMatches: 60,
            minUnixTimestamp,
          }),
        ),
      ).catch(() => [] as ItemPermutationStats[]),
      apiGameMode === 'normal'
        ? withClickhouseSlot(() =>
            runApiCall(() =>
              clients.analytics.itemWpaStats({
                heroIds: String(heroId),
                minAverageBadge: tierBadge,
                minUnixTimestamp,
                minPurchases: 20,
              }),
            ),
          ).catch(() => [] as ItemWpaStats[])
        : Promise.resolve([] as ItemWpaStats[]),
    ])

    const baselineStats = mapItemStats(rawStats)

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

    const bundle: HeroCoreAnalyticsBundle = {
      baselineStats,
      flowData,
      pairStats,
      wpaStats,
    }

    // Prevent cache poisoning: never cache completely empty bundles caused by transient 503/429 failures
    if (baselineStats.length > 0 || flowData !== null || wpaStats.length > 0) {
      setBoundedCache(
        heroAnalyticsCache,
        cacheKey,
        bundle,
        HERO_ANALYTICS_TTL_MS,
        MAX_CACHED_HERO_ANALYTICS,
      )
    }

    return bundle
  })().finally(() => {
    inFlightHeroAnalytics.delete(cacheKey)
  })

  inFlightHeroAnalytics.set(cacheKey, promise)
  return promise
}

async function fetchScopedEnemyItemStats(params: {
  heroId: number
  enemyHeroIds: number[]
  sameLaneFilter: boolean
  tierBadge: number
  apiGameMode: 'normal' | 'street_brawl'
  minMatches: number
  ttlMs: number
  signal?: AbortSignal
}): Promise<ItemStatEntry[]> {
  const { heroId, enemyHeroIds, sameLaneFilter, tierBadge, apiGameMode, minMatches, ttlMs, signal }
    = params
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
  const minUnixTimestamp = quantizeMinTimestampDays(30)
  const cacheKey = `${sameLaneFilter ? 'lane' : 'vs'}:${heroId}:${tierBadge}:${apiGameMode}:${minUnixTimestamp}:${sortedIds.join(',')}`

  const cached = scopedItemStatsCache.get(cacheKey)
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data
  }

  const existing = inFlightScopedStats.get(cacheKey)
  if (existing) {
    return existing
  }

  const promise = withClickhouseSlot(async () => {
    const clients = createApiClients()
    const rows = await runApiCall(() =>
      clients.analytics.itemStats(
        {
          heroId,
          enemyHeroIds: sortedIds.join(','),
          enemyHeroIdsAllMatch: false,
          sameLaneFilter: sameLaneFilter ? true : undefined,
          gameMode: apiGameMode,
          minAverageBadge: tierBadge,
          minMatches,
          minUnixTimestamp,
        },
        { signal },
      ),
    )
    const mapped = mapItemStats(rows)
    if (mapped.length > 0) {
      setBoundedCache(scopedItemStatsCache, cacheKey, mapped, ttlMs, MAX_CACHED_SCOPED_STATS)
    }
    return mapped
  }, signal)
    .catch((err: unknown) => {
      if (isAbortError(err))
        throw err
      return [] as ItemStatEntry[]
    })
    .finally(() => {
      inFlightScopedStats.delete(cacheKey)
    })

  inFlightScopedStats.set(cacheKey, promise)
  return promise
}

export async function fetchRankFilteredHeroAnalytics(params: {
  heroId: number
  requestedMinBadge: number
  enemyHeroIds: number[]
  laneEnemyHeroIds: number[]
  gameMode: number
  signal?: AbortSignal
}): Promise<{
  effectiveMinBadge: number
  baselineStats: ItemStatEntry[]
  matchupStats: ItemStatEntry[]
  laneStats: ItemStatEntry[]
  flowData: ItemFlowData | null
  pairStats: ItemPairStat[]
  wpaStats: ItemWpaEntry[]
}> {
  const { heroId, requestedMinBadge, enemyHeroIds, laneEnemyHeroIds, gameMode, signal } = params
  const apiGameMode = toApiGameMode(gameMode)

  let effectiveMinBadge = quantizeBadgeToTier(requestedMinBadge)
  let core = await fetchHeroCoreAnalytics(heroId, effectiveMinBadge, apiGameMode)

  if (signal?.aborted) {
    const cancel = new Error('Aborted')
    cancel.name = 'AbortError'
    throw cancel
  }

  // If highest rank bracket has too few matches for a rare/new hero, step down one rank tier cleanly
  if (
    (core.flowData?.totalMatches ?? 0) < 150
    && core.baselineStats.length < 12
    && effectiveMinBadge >= 81
  ) {
    effectiveMinBadge = Math.max(61, effectiveMinBadge - 10)
    core = await fetchHeroCoreAnalytics(heroId, effectiveMinBadge, apiGameMode)
  }

  const [matchupStats, laneStats] = await Promise.all([
    fetchScopedEnemyItemStats({
      heroId,
      enemyHeroIds,
      sameLaneFilter: false,
      tierBadge: effectiveMinBadge,
      apiGameMode,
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
      minMatches: 15,
      ttlMs: LANE_ANALYTICS_TTL_MS,
      signal,
    }),
  ])

  return {
    effectiveMinBadge,
    baselineStats: core.baselineStats,
    matchupStats,
    laneStats,
    flowData: core.flowData,
    pairStats: core.pairStats,
    wpaStats: core.wpaStats,
  }
}

interface RecentMatchPreview {
  matchId: number
  durationS: number
  startTime: number
  playerCount: number
  averageBadge: number | null
}

export async function fetchRecentStandardMatches(): Promise<RecentMatchPreview[]> {
  try {
    const clients = createApiClients()
    const list: ClickhouseMatchInfo[] = await runApiCall(() => clients.matches.recentlyFetched())
    return list
      .filter(m => m.players.length === 12 && m.duration_s >= 900 && m.game_mode !== 4)
      .sort((a, b) => (b.average_badge ?? 0) - (a.average_badge ?? 0))
      .slice(0, 4)
      .map(m => ({
        matchId: m.match_id,
        durationS: m.duration_s,
        startTime: m.start_time,
        playerCount: m.players.length,
        averageBadge:
          (m.average_badge && m.average_badge >= 11
            ? m.average_badge
            : null)
          ?? (m.average_badge_team0 && m.average_badge_team0 >= 11
            ? m.average_badge_team0
            : null),
      }))
  }
  catch {
    return []
  }
}
