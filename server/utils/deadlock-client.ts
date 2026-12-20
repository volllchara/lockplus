import { createError } from 'h3'
import { DEFAULT_HERO_COST_BONUSES } from '~~/shared/analyzer/investments'
import { computeMedianBadge, DEFAULT_FALLBACK_MIN_BADGE } from '~~/shared/analyzer/ranks'
import type {
  CatalogHero,
  CatalogItem,
  CostBonusStep,
  DamageMatrixDealer,
  DeadlockCatalog,
  HeroCostBonuses,
  ItemFlowData,
  ItemPairStat,
  ItemSlotType,
  ItemStatEntry,
  MatchPlayer,
  NormalizedMatch,
  RankTierInfo,
} from '~~/shared/types/deadlock'
import { createDemoMatch, DEMO_MATCH_ID } from './demo-match'

interface RawCostBonusStep {
  gold_threshold?: number
  bonus?: number
}

interface RawHero {
  id: number
  class_name: string
  name: string
  hero_type?: string | null
  images?: {
    icon_hero_card_webp?: string
    icon_hero_card?: string
    icon_image_small_webp?: string
    icon_image_small?: string
    top_bar_vertical_image_webp?: string
    top_bar_vertical_image?: string
    background_image_webp?: string
    background_image?: string
    name_image?: string
  }
  colors?: {
    ui?: [number, number, number]
  }
  cost_bonuses?: {
    weapon?: RawCostBonusStep[]
    vitality?: RawCostBonusStep[]
    spirit?: RawCostBonusStep[]
  }
}

interface RawItem {
  id: number
  class_name: string
  name: string
  item_slot_type?: string
  item_tier?: number
  cost?: number
  is_active_item?: boolean
  shopable?: boolean
  image_webp?: string
  image?: string
  shop_image_webp?: string
  shop_image?: string
  component_items?: string[]
  description?: {
    desc?: string
    active?: string
    passive?: string
  }
}

interface RawRank {
  tier: number
  name: string
  color?: string
  images?: Record<string, string>
}

interface RawSteamProfile {
  account_id: number
  personaname?: string
  avatarmedium?: string
  avatar?: string
}

interface RawItemStat {
  item_id: number
  wins: number
  losses: number
  matches: number
  sold?: number
  avg_buy_time_s?: number
  avg_sell_time_s?: number
}

interface RawFlowPayload {
  summary?: {
    matches?: number
    avg_net_worth?: number
  }
  reached_per_column?: number[]
  reached_wins_per_column?: number[]
  nodes?: Array<{
    column: number
    item_id: number
    wins: number
    losses: number
    matches: number
    adjusted_win_rate: number
    avg_net_worth_at_buy?: number
  }>
}

interface RawPairStat {
  item_ids: [number, number]
  wins: number
  losses: number
  matches: number
}

interface RawMatchMetadataPayload {
  match_info?: RawMatchInfo
}

interface RawMatchInfo {
  match_id: number
  duration_s?: number
  start_time?: number
  winning_team?: number
  game_mode?: number
  match_mode?: number
  average_badge_team0?: number
  average_badge_team1?: number
  objectives?: Array<{
    team?: number
    team_objective_id?: number
    destroyed_time_s?: number
  }>
  players?: RawMatchPlayer[]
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

interface RawMatchPlayer {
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

function stripMarkup(raw: string | undefined): string {
  if (!raw) return ''
  return raw
    .replace(/<svg[\s\S]*?<\/svg>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180)
}

function rgbToHex(rgb?: [number, number, number]): string | null {
  if (!rgb || rgb.length !== 3) return null
  return `#${rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`
}

function toSlotType(raw?: string): ItemSlotType {
  if (raw === 'weapon' || raw === 'vitality' || raw === 'spirit') return raw
  return 'weapon'
}

function normalizeCostBonusSteps(
  raw: RawCostBonusStep[] | undefined,
  fallback: CostBonusStep[],
): CostBonusStep[] {
  if (!raw || raw.length === 0) return fallback
  const mapped = raw
    .filter((s) => typeof s.gold_threshold === 'number' && typeof s.bonus === 'number')
    .map((s) => ({
      goldThreshold: s.gold_threshold!,
      bonus: s.bonus!,
    }))
    .sort((a, b) => a.goldThreshold - b.goldThreshold)

  return mapped.length > 0 ? mapped : fallback
}

function normalizeHeroCostBonuses(raw: RawHero['cost_bonuses']): HeroCostBonuses {
  return {
    weapon: normalizeCostBonusSteps(raw?.weapon, DEFAULT_HERO_COST_BONUSES.weapon),
    vitality: normalizeCostBonusSteps(raw?.vitality, DEFAULT_HERO_COST_BONUSES.vitality),
    spirit: normalizeCostBonusSteps(raw?.spirit, DEFAULT_HERO_COST_BONUSES.spirit),
  }
}

export async function deadlockApiFetch<T>(
  path: string,
  query?: Record<string, string | number | boolean | undefined>,
): Promise<T> {
  const config = useRuntimeConfig()
  const base = (config.deadlockApiBase || 'https://api.deadlock-api.com').replace(/\/$/, '')
  const headers: Record<string, string> = {
    Accept: 'application/json',
  }
  if (config.deadlockApiKey) {
    headers['X-API-Key'] = config.deadlockApiKey
  }

  try {
    return await $fetch<T>(`${base}${path}`, {
      headers,
      query,
      timeout: 15000,
    })
  } catch (err: unknown) {
    const status =
      (err as { response?: { status?: number }; statusCode?: number })?.response?.status
      ?? (err as { statusCode?: number })?.statusCode
      ?? 502

    if (status === 404) {
      throw createError({
        statusCode: 404,
        statusMessage: 'Матч с таким ID не найден или еще не проиндексирован в Deadlock API.',
      })
    }
    if (status === 429) {
      throw createError({
        statusCode: 429,
        statusMessage:
          'Deadlock API временно ограничил частоту запросов (429). Попробуйте через пару секунд или откройте демо-матч.',
      })
    }

    throw createError({
      statusCode: 502,
      statusMessage: 'Не удалось получить данные от Deadlock API. Попробуйте позже или откройте демо-матч.',
    })
  }
}

const CATALOG_TTL_MS = 6 * 60 * 60 * 1000
const MATCH_TTL_MS = 10 * 60 * 1000
const ANALYTICS_TTL_MS = 30 * 60 * 1000
const MAX_CACHED_MATCHES = 24
const MAX_CACHED_ANALYTICS = 64

let catalogCache: { data: DeadlockCatalog; expiresAt: number } | null = null
const matchCache = new Map<string, { data: NormalizedMatch; expiresAt: number }>()
const heroAnalyticsCache = new Map<
  string,
  {
    data: {
      baselineStats: ItemStatEntry[]
      flowData: ItemFlowData | null
      pairStats: ItemPairStat[]
    }
    expiresAt: number
  }
>()

export async function fetchDeadlockCatalog(): Promise<DeadlockCatalog> {
  if (catalogCache && catalogCache.expiresAt > Date.now()) {
    return catalogCache.data
  }

  const [rawHeroes, rawItems, rawRanks] = await Promise.all([
    deadlockApiFetch<RawHero[]>('/v1/assets/heroes'),
    deadlockApiFetch<RawItem[]>('/v1/assets/items/by-type/upgrade'),
    deadlockApiFetch<RawRank[]>('/v1/assets/ranks').catch(() => [] as RawRank[]),
  ])

  const heroes: Record<number, CatalogHero> = {}
  for (const h of rawHeroes) {
    heroes[h.id] = {
      id: h.id,
      className: h.class_name,
      name: h.name,
      heroType: h.hero_type ?? null,
      cardImage: h.images?.icon_hero_card_webp || h.images?.icon_hero_card || '',
      smallImage: h.images?.icon_image_small_webp || h.images?.icon_image_small || '',
      verticalImage: h.images?.top_bar_vertical_image_webp || h.images?.top_bar_vertical_image || '',
      backgroundImage: h.images?.background_image_webp || h.images?.background_image || '',
      nameSvg: h.images?.name_image || null,
      accentColor: rgbToHex(h.colors?.ui),
      costBonuses: normalizeHeroCostBonuses(h.cost_bonuses),
    }
  }

  const items: Record<number, CatalogItem> = {}
  for (const it of rawItems) {
    const summary =
      stripMarkup(it.description?.desc) ||
      stripMarkup(it.description?.active) ||
      stripMarkup(it.description?.passive)

    items[it.id] = {
      id: it.id,
      className: it.class_name,
      name: it.name,
      slotType: toSlotType(it.item_slot_type),
      tier: it.item_tier ?? 1,
      cost: it.cost ?? 0,
      isActive: Boolean(it.is_active_item),
      shopable: Boolean(it.shopable),
      image: it.image_webp || it.image || '',
      shopImage: it.shop_image_webp || it.shop_image || it.image_webp || it.image || '',
      summary,
      componentClasses: Array.isArray(it.component_items) ? it.component_items : [],
    }
  }

  const ranks: Record<number, RankTierInfo> = {}
  for (const r of rawRanks) {
    ranks[r.tier] = {
      tier: r.tier,
      name: r.name,
      color: r.color ?? '#948f84',
      images: r.images ?? {},
    }
  }

  const data: DeadlockCatalog = { heroes, items, ranks }
  catalogCache = { data, expiresAt: Date.now() + CATALOG_TTL_MS }
  return data
}

function normalizeDamageMatrix(raw: RawMatchInfo['damage_matrix']): DamageMatrixDealer[] {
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
      if (statType === undefined || !sourceName || !keptStatTypes.has(statType)) continue
      if (statType === 0 && !['Bullet', 'Ability', 'Melee'].includes(sourceName)) continue

      const targets = (src.damage_to_players ?? [])
        .map((tp) => {
          const arr = tp.damage ?? []
          const finalValue = arr.length > 0 ? (arr[arr.length - 1] ?? 0) : 0
          return { targetSlot: tp.target_player_slot, finalValue }
        })
        .filter((t) => t.finalValue > 0)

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
): Promise<Map<number, { name: string; avatar: string | null }>> {
  const map = new Map<number, { name: string; avatar: string | null }>()
  if (accountIds.length === 0) return map

  try {
    const profiles = await deadlockApiFetch<RawSteamProfile[]>('/v1/players/steam', {
      account_ids: accountIds.join(','),
    })
    for (const p of profiles) {
      if (p.personaname) {
        map.set(p.account_id, {
          name: p.personaname,
          avatar: p.avatarmedium || p.avatar || null,
        })
      }
    }
  } catch {
    // Gracefully fall back to generic player labels
  }

  return map
}

export async function fetchNormalizedMatch(rawId: string): Promise<NormalizedMatch> {
  if (rawId === 'demo' || Number(rawId) === DEMO_MATCH_ID) {
    return createDemoMatch()
  }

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

  const payload = await deadlockApiFetch<RawMatchMetadataPayload>(`/v1/matches/${numericId}/metadata`)
  const info = payload.match_info
  if (!info || !Array.isArray(info.players) || info.players.length === 0) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Метаданные матча не содержат списка игроков.',
    })
  }

  const accountIds = info.players.map((p) => p.account_id).filter((id) => id > 0)
  const profileMap = await fetchSteamProfilesSafe(accountIds)

  const players: MatchPlayer[] = info.players.map((p, index) => {
    const lastStat = p.stats && p.stats.length > 0 ? p.stats[p.stats.length - 1] : undefined
    const profile = profileMap.get(p.account_id)
    const rankRaw = p.player_rank_data?.initial_display_rank
    const rankBadge = typeof rankRaw === 'number' && rankRaw >= 11 ? rankRaw : null

    return {
      accountId: p.account_id,
      personaName: profile?.name ?? `Игрок #${p.player_slot ?? index + 1}`,
      avatarUrl: profile?.avatar ?? null,
      playerSlot: p.player_slot ?? index + 1,
      team: p.team === 1 ? 1 : 0,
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
      items: (p.items ?? []).map((it) => ({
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

  // Compute exact match average rank from per-player display ranks, falling back to team average badges
  const playerMedianBadge = computeMedianBadge(players.map((p) => p.rankBadge))
  const teamMedianBadge = computeMedianBadge([
    info.average_badge_team0 && info.average_badge_team0 >= 11 ? info.average_badge_team0 : null,
    info.average_badge_team1 && info.average_badge_team1 >= 11 ? info.average_badge_team1 : null,
  ])
  const averageBadge = playerMedianBadge ?? teamMedianBadge

  // Compute unlocked Flex slots (9 base + up to 3 Flex) from destroyed enemy objectives
  const unlockedSlotsByTeam: [number, number] | undefined =
    Array.isArray(info.objectives) && info.objectives.length > 0
      ? ([0, 1].map((teamIdx) => {
          const destroyedEnemy = info.objectives!.filter(
            (o) => o.team !== teamIdx && (o.destroyed_time_s ?? 0) > 0,
          )
          const guardians = destroyedEnemy.filter((o) => (o.team_objective_id ?? 0) <= 4).length
          const walkers = destroyedEnemy.filter(
            (o) => (o.team_objective_id ?? 0) >= 5 && (o.team_objective_id ?? 0) <= 8,
          ).length
          const base = destroyedEnemy.filter((o) => (o.team_objective_id ?? 0) >= 9).length
          const flex = (guardians >= 2 ? 1 : 0) + (walkers >= 2 ? 1 : 0) + (walkers >= 3 || base >= 1 ? 1 : 0)
          return Math.min(12, 9 + flex)
        }) as [number, number])
      : undefined

  const normalized: NormalizedMatch = {
    matchId: info.match_id || numericId,
    durationS: info.duration_s ?? 1800,
    startTime: info.start_time ?? 0,
    winningTeam: info.winning_team === 1 ? 1 : 0,
    gameMode: info.game_mode ?? 1,
    matchMode: info.match_mode ?? 1,
    averageBadge,
    unlockedSlotsByTeam,
    isDemo: false,
    players,
    damageMatrix: normalizeDamageMatrix(info.damage_matrix),
  }

  if (matchCache.size >= MAX_CACHED_MATCHES) {
    const oldestKey = matchCache.keys().next().value
    if (oldestKey) matchCache.delete(oldestKey)
  }
  matchCache.set(cacheKey, { data: normalized, expiresAt: Date.now() + MATCH_TTL_MS })

  return normalized
}

async function fetchHeroCoreAnalytics(
  heroId: number,
  minAverageBadge: number,
): Promise<{
  baselineStats: ItemStatEntry[]
  flowData: ItemFlowData | null
  pairStats: ItemPairStat[]
}> {
  const cacheKey = `${heroId}:${minAverageBadge}`
  const cached = heroAnalyticsCache.get(cacheKey)
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data
  }

  const sixtyDaysAgo = Math.floor(Date.now() / 1000) - 60 * 24 * 3600

  const [rawStats, rawFlow, rawPairs] = await Promise.all([
    deadlockApiFetch<RawItemStat[]>('/v1/analytics/item-stats', {
      hero_id: heroId,
      min_average_badge: minAverageBadge,
      min_matches: 35,
      min_unix_timestamp: sixtyDaysAgo,
    }).catch(() => [] as RawItemStat[]),
    deadlockApiFetch<RawFlowPayload>('/v1/analytics/item-flow-stats', {
      hero_ids: String(heroId),
      min_average_badge: minAverageBadge,
      min_matches: 35,
      min_unix_timestamp: sixtyDaysAgo,
    }).catch(() => null),
    deadlockApiFetch<RawPairStat[]>('/v1/analytics/item-permutation-stats', {
      hero_id: heroId,
      comb_size: 2,
      min_average_badge: minAverageBadge,
      min_matches: 60,
      min_unix_timestamp: sixtyDaysAgo,
    }).catch(() => [] as RawPairStat[]),
  ])

  const baselineStats: ItemStatEntry[] = rawStats.map((row) => ({
    itemId: row.item_id,
    wins: row.wins,
    losses: row.losses,
    matches: row.matches,
    sold: row.sold ?? 0,
    avgBuyTimeS: row.avg_buy_time_s ?? 0,
    avgSellTimeS: row.avg_sell_time_s ?? 0,
  }))

  const flowData: ItemFlowData | null =
    rawFlow && Array.isArray(rawFlow.nodes) && rawFlow.nodes.length > 0
      ? {
          totalMatches: rawFlow.summary?.matches ?? 0,
          avgNetWorth: rawFlow.summary?.avg_net_worth ?? 35000,
          reachedPerColumn: rawFlow.reached_per_column ?? [],
          reachedWinsPerColumn: rawFlow.reached_wins_per_column ?? [],
          nodes: rawFlow.nodes.map((n) => ({
            column: n.column,
            itemId: n.item_id,
            wins: n.wins,
            losses: n.losses,
            matches: n.matches,
            adjustedWinRate: n.adjusted_win_rate,
            avgNetWorthAtBuy: n.avg_net_worth_at_buy ?? 0,
          })),
        }
      : null

  const pairStats: ItemPairStat[] = rawPairs
    .filter((p) => Array.isArray(p.item_ids) && p.item_ids.length === 2)
    .map((p) => ({
      itemA: p.item_ids[0],
      itemB: p.item_ids[1],
      wins: p.wins,
      losses: p.losses,
      matches: p.matches,
    }))

  const bundle = { baselineStats, flowData, pairStats }
  if (heroAnalyticsCache.size >= MAX_CACHED_ANALYTICS) {
    const oldest = heroAnalyticsCache.keys().next().value
    if (oldest) heroAnalyticsCache.delete(oldest)
  }
  heroAnalyticsCache.set(cacheKey, { data: bundle, expiresAt: Date.now() + ANALYTICS_TTL_MS })
  return bundle
}

export async function fetchRankFilteredHeroAnalytics(
  heroId: number,
  requestedMinBadge: number,
  enemyHeroIds: number[],
): Promise<{
  effectiveMinBadge: number
  baselineStats: ItemStatEntry[]
  matchupStats: ItemStatEntry[]
  flowData: ItemFlowData | null
  pairStats: ItemPairStat[]
}> {
  const safeRequested = Math.max(11, Math.min(116, Math.round(requestedMinBadge || DEFAULT_FALLBACK_MIN_BADGE)))
  let effectiveMinBadge = safeRequested
  let core = await fetchHeroCoreAnalytics(heroId, effectiveMinBadge)

  // If highest rank bracket has too few matches for a rare/new hero, step down one rank tier cleanly
  if (
    (core.flowData?.totalMatches ?? 0) < 150 &&
    core.baselineStats.length < 12 &&
    effectiveMinBadge >= 81
  ) {
    effectiveMinBadge = Math.max(61, effectiveMinBadge - 10)
    core = await fetchHeroCoreAnalytics(heroId, effectiveMinBadge)
  }

  const sixtyDaysAgo = Math.floor(Date.now() / 1000) - 60 * 24 * 3600
  const rawMatchup =
    enemyHeroIds.length > 0
      ? await deadlockApiFetch<RawItemStat[]>('/v1/analytics/item-stats', {
          hero_id: heroId,
          enemy_hero_ids: enemyHeroIds.join(','),
          enemy_hero_ids_all_match: false,
          min_average_badge: effectiveMinBadge,
          min_matches: 25,
          min_unix_timestamp: sixtyDaysAgo,
        }).catch(() => [] as RawItemStat[])
      : []

  const matchupStats: ItemStatEntry[] = rawMatchup.map((row) => ({
    itemId: row.item_id,
    wins: row.wins,
    losses: row.losses,
    matches: row.matches,
    sold: row.sold ?? 0,
    avgBuyTimeS: row.avg_buy_time_s ?? 0,
    avgSellTimeS: row.avg_sell_time_s ?? 0,
  }))

  return {
    effectiveMinBadge,
    baselineStats: core.baselineStats,
    matchupStats,
    flowData: core.flowData,
    pairStats: core.pairStats,
  }
}

export interface RecentMatchPreview {
  matchId: number
  durationS: number
  startTime: number
  playerCount: number
  averageBadge: number | null
}

export async function fetchRecentStandardMatches(): Promise<RecentMatchPreview[]> {
  interface RawRecentMatch {
    match_id: number
    duration_s: number
    start_time: number
    game_mode?: number
    average_badge?: number | null
    average_badge_team0?: number | null
    players?: Array<{ account_id: number }>
  }

  try {
    const list = await deadlockApiFetch<RawRecentMatch[]>('/v1/matches/recently-fetched')
    return list
      .filter((m) => (m.players?.length ?? 0) === 12 && m.duration_s >= 900 && m.game_mode !== 4)
      .sort((a, b) => (b.average_badge ?? 0) - (a.average_badge ?? 0))
      .slice(0, 4)
      .map((m) => ({
        matchId: m.match_id,
        durationS: m.duration_s,
        startTime: m.start_time,
        playerCount: m.players?.length ?? 12,
        averageBadge:
          (m.average_badge && m.average_badge >= 11 ? m.average_badge : null)
          ?? (m.average_badge_team0 && m.average_badge_team0 >= 11 ? m.average_badge_team0 : null),
      }))
  } catch {
    return []
  }
}
