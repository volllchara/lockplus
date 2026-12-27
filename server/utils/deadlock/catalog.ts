import type {
  Ability,
  GenericData,
  HashMapItemSlotTypeVecMapModCostBonusValueInner,
  Hero,
  Item,
  MapData,
  MiscEntity,
  Rank,
  Upgrade,
} from 'deadlock_api_client'
import type {
  CatalogAbility,
  CatalogBuffInfo,
  CatalogHero,
  CatalogItem,
  CatalogLaneInfo,
  CatalogMapInfo,
  CatalogMapObjectiveMarker,
  CostBonusStep,
  DeadlockCatalog,
  DeadlockSemanticIcons,
  HeroCostBonuses,
  ItemSlotType,
  RankTierInfo,
} from '~~/shared/types/deadlock'
import { DEFAULT_HERO_COST_BONUSES } from '~~/shared/analyzer/investments'
import { deriveHeroKitProfile, extractItemCombatStats } from '~~/shared/analyzer/item-stats'
import { parseLatestBigPatchTimestamp } from '~~/shared/analyzer/match-normalizer'
import { DEFAULT_RANK_COLOR } from '~~/shared/analyzer/ranks'
import iconAssetSuffixes from '~~/shared/constants/icon-suffixes.json'
import {
  mergeLocalRankImages,
  resolveHeroCardImage,
  resolveHeroSmallImage,
  resolveItemImage,
} from '~~/shared/utils/local-assets'
import { clamp } from '~~/shared/utils/math'
import { createLogger, serializeError } from '../logger'
import { getApiClients, runApiCall } from './api'

const CATALOG_TTL_MS = 6 * 60 * 60 * 1000
const ICONS_TTL_MS = 6 * 60 * 60 * 1000
const log = createLogger('deadlock:catalog')

function onCatalogFallback<T>(source: string, fallback: T) {
  return (err: unknown): T => {
    log.warn('Optional catalog resource failed; using fallback', {
      source,
      err: serializeError(err, false),
    })
    return fallback
  }
}

const ICON_ASSET_SUFFIXES = iconAssetSuffixes as Record<keyof DeadlockSemanticIcons, string>

let catalogCache: { data: DeadlockCatalog, expiresAt: number } | null = null
let iconsCache: { data: DeadlockSemanticIcons, expiresAt: number } | null = null
let inFlightCatalog: Promise<DeadlockCatalog> | null = null
let inFlightIcons: Promise<DeadlockSemanticIcons> | null = null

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
    const clients = getApiClients()
    const [iconsTree, imagesTree] = await Promise.all([
      runApiCall(() => clients.assetsBucket.icons()).catch(onCatalogFallback('assetsBucket.icons', {})),
      runApiCall(() => clients.assetsBucket.images()).catch(onCatalogFallback('assetsBucket.images', {})),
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
      stats: extractItemCombatStats(it),
    }
  }
  return items
}

function parseMapObjectiveMarker(
  key: string,
  pos: { left_relative?: number, top_relative?: number } | undefined,
): CatalogMapObjectiveMarker | null {
  if (!pos || typeof pos.left_relative !== 'number' || typeof pos.top_relative !== 'number')
    return null
  const lower = key.toLowerCase()
  const team: 0 | 1 | null = lower.includes('team0')
    ? 0
    : lower.includes('team1')
      ? 1
      : null
  if (team === null)
    return null

  let kind: CatalogMapObjectiveMarker['kind'] | null = null
  let offsetX = 0.05
  let offsetY = 0.05
  if (lower.includes('core')) {
    kind = 'core'
    offsetX = 0.15
    offsetY = 0.04
  }
  else if (lower.includes('tier1')) {
    kind = 'guardian'
  }
  else if (lower.includes('tier2')) {
    kind = 'walker'
  }
  if (!kind)
    return null

  return {
    key,
    team,
    kind,
    xNorm: Number(clamp(pos.left_relative + offsetX, 0.04, 0.96).toFixed(4)),
    yNorm: Number(clamp(pos.top_relative + offsetY, 0.04, 0.96).toFixed(4)),
  }
}

function buildCatalogMap(rawMap: MapData | null): CatalogMapInfo | null {
  if (!rawMap || !rawMap.radius)
    return null

  const markers: CatalogMapObjectiveMarker[] = []
  let team0CoreY: number | null = null
  let team1CoreY: number | null = null
  for (const [key, pos] of Object.entries(rawMap.objective_positions ?? {})) {
    const marker = parseMapObjectiveMarker(key, pos)
    if (!marker)
      continue
    markers.push(marker)
    if (marker.kind === 'core' && marker.team === 0)
      team0CoreY = marker.yNorm
    else if (marker.kind === 'core' && marker.team === 1)
      team1CoreY = marker.yNorm
  }

  return {
    radius: rawMap.radius,
    midImage: rawMap.images.mid || rawMap.images.minimap || rawMap.images.plain || '',
    objectiveMarkers: markers.length > 0
      ? markers
      : undefined,
    teamCoreYNorm: team0CoreY !== null && team1CoreY !== null
      ? [team0CoreY, team1CoreY]
      : undefined,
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
    const startedAt = Date.now()
    const clients = getApiClients()
    const [rawHeroes, rawItems, rawItemsRu, rawRanks, rawAbilities, rawGeneric, rawMisc, rawPatchDays, rawMap]
      = await Promise.all([
        runApiCall(() => clients.heroes.listHeroes()),
        runApiCall(() => clients.items.getItemsByType({ type: 'upgrade' })),
        runApiCall(() => clients.items.getItemsByType({ type: 'upgrade', language: 'russian' })).catch(
          onCatalogFallback('items.upgrade.ru', [] as Item[]),
        ),
        runApiCall(() => clients.ranks.listRanks()).catch(onCatalogFallback('ranks', [] as Rank[])),
        runApiCall(() => clients.items.getItemsByType({ type: 'ability' })).catch(
          onCatalogFallback('items.ability', [] as Item[]),
        ),
        runApiCall(() => clients.genericData.getGenericData({ language: 'russian' })).catch(
          onCatalogFallback('genericData.ru', null as GenericData | null),
        ),
        runApiCall(() => clients.miscEntities.listMiscEntities({ language: 'russian' })).catch(
          onCatalogFallback('miscEntities.ru', [] as MiscEntity[]),
        ),
        runApiCall(() => clients.patches.bigPatchDays()).catch(onCatalogFallback('patches.bigPatchDays', [] as string[])),
        runApiCall(() => clients.map.getMap()).catch(onCatalogFallback('map', null as MapData | null)),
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
    log.info('Deadlock catalog loaded', {
      durationMs: Math.max(0, Date.now() - startedAt),
      heroes: Object.keys(heroes).length,
      items: Object.keys(items).length,
      ranks: Object.keys(ranks).length,
      abilities: Object.keys(abilities).length,
    })
    return data
  })().finally(() => {
    inFlightCatalog = null
  })

  return inFlightCatalog
}
