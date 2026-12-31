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
  CatalogMapZiplinePath,
  CostBonusStep,
  DeadlockCatalog,
  DeadlockSemanticIcons,
  HeroCostBonuses,
  ItemSlotType,
  RankTierInfo,
} from '~~/shared/types/deadlock'
import { DEFAULT_HERO_COST_BONUSES } from '~~/shared/analyzer/investments'
import { isHolidayOrEventClassName } from '~~/shared/analyzer/item-eligibility'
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
import { getApiClients, runApiCall } from './api'

const CATALOG_TTL_MS = 6 * 60 * 60 * 1000
const PARTIAL_CATALOG_TTL_MS = 90 * 1000
const ICONS_TTL_MS = 6 * 60 * 60 * 1000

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

function extractItemSummary(item: { description?: { desc?: string | null, active?: string | null, passive?: string | null } | null }): string {
  return (
    stripMarkup(item.description?.desc)
    || stripMarkup(item.description?.active)
    || stripMarkup(item.description?.passive)
  )
}

function rgbToHex(rgb?: number[] | null): string | null {
  if (!rgb || rgb.length < 3)
    return null
  return `#${rgb
    .slice(0, 3)
    .map(v => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0'))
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
    let hadPartialFailure = false
    const onFallback = () => {
      hadPartialFailure = true
      return {}
    }

    const [iconsTree, imagesTree] = await Promise.all([
      runApiCall(() => clients.assetsBucket.icons()).catch(onFallback),
      runApiCall(() => clients.assetsBucket.images()).catch(onFallback),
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
      const ttl = hadPartialFailure
        ? PARTIAL_CATALOG_TTL_MS
        : ICONS_TTL_MS
      iconsCache = { data: resolved, expiresAt: Date.now() + ttl }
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

    const summary = ruItemSummaryById.get(it.id) || extractItemSummary(it)

    const remoteImage = it.image_webp || it.image || ''
    const remoteShopImage = it.shop_image_webp || it.shop_image || remoteImage
    const disabledFilterSet = new Set(it.disabled_shop_filters ?? [])
    const activeShopFilters = Array.isArray(it.shop_filters)
      ? it.shop_filters.filter(f => !disabledFilterSet.has(f))
      : undefined
    const cost = it.cost ?? 0
    const isEventItem = isHolidayOrEventClassName(it.class_name)
      || (Boolean(it.shopable) && cost <= 0)
    const isHeroRestricted = (typeof it.hero === 'number' && it.hero > 0)
      || (Array.isArray(it.heroes) && it.heroes.length > 0)

    items[it.id] = {
      id: it.id,
      className: it.class_name,
      name: it.name,
      slotType: toSlotType(it.item_slot_type),
      tier: it.item_tier ?? 1,
      cost,
      isActive: Boolean(it.is_active_item),
      shopable: Boolean(it.shopable) && !it.disabled,
      disabled: Boolean(it.disabled),
      isEventItem,
      isHeroRestricted,
      hasCorruptedVariant: Boolean(it.corrupted_info),
      image: resolveItemImage(it.class_name, remoteImage),
      shopImage: resolveItemImage(it.class_name, remoteShopImage),
      summary,
      componentClasses: Array.isArray(it.component_items)
        ? it.component_items
        : [],
      shopFilters: activeShopFilters && activeShopFilters.length > 0
        ? activeShopFilters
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
  else if (lower.includes('base_guardian') || lower.includes('barracks')) {
    kind = 'base_guardian'
  }
  else if (lower.includes('titan')) {
    kind = 'core'
  }
  else if (lower.includes('shrine')) {
    kind = 'shrine'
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

function decodeZiplinePaths(rawMap: MapData): CatalogMapZiplinePath[] {
  const radius = rawMap.radius
  const rawPaths = rawMap.zipline_paths ?? []
  const result: CatalogMapZiplinePath[] = []

  for (const zp of rawPaths) {
    const pts = zp.P0_points
    const origin = zp.origin
    if (!Array.isArray(pts) || pts.length < 2 || !Array.isArray(origin) || origin.length < 2)
      continue
    const ox = origin[0] ?? 0
    const oy = origin[1] ?? 0
    const decoded: Array<[number, number]> = []
    for (const p of pts) {
      const wx = ox + (p[0] ?? 0)
      const wy = oy + (p[1] ?? 0)
      const xNorm = Number(clamp((wx + radius) / (2 * radius), 0.03, 0.97).toFixed(4))
      const yNorm = Number(clamp(1 - (wy + radius) / (2 * radius), 0.03, 0.97).toFixed(4))
      decoded.push([xNorm, yNorm])
    }
    if (decoded.length >= 2)
      result.push({ color: zp.color || '', points: decoded })
  }

  return result
}

function sampleZiplineAtY(points: Array<[number, number]>, targetY: number): [number, number] | null {
  let best: [number, number] | null = null
  let bestDiff = Infinity
  for (const pt of points) {
    const diff = Math.abs(pt[1] - targetY)
    if (diff < bestDiff) {
      bestDiff = diff
      best = pt
    }
  }
  return best
}

function deriveBaseGuardianMarkers(ziplines: CatalogMapZiplinePath[]): CatalogMapObjectiveMarker[] {
  const laneNumbers = [1, 3, 4] as const
  const sortedZips = [...ziplines].sort((a, b) => {
    const midA = a.points[Math.floor(a.points.length / 2)]?.[0] ?? 0.5
    const midB = b.points[Math.floor(b.points.length / 2)]?.[0] ?? 0.5
    return midA - midB
  })
  if (sortedZips.length < 3)
    return []

  const result: CatalogMapObjectiveMarker[] = []
  for (let idx = 0; idx < 3; idx++) {
    const zp = sortedZips[idx]!
    const lane = laneNumbers[idx]!
    const t0Y = lane === 3
      ? 0.785
      : 0.805
    const t1Y = lane === 3
      ? 0.215
      : 0.195
    const t0Pt = sampleZiplineAtY(zp.points, t0Y)
    const t1Pt = sampleZiplineAtY(zp.points, t1Y)
    if (t0Pt) {
      result.push({
        key: `team0_base_guardian_${lane}`,
        team: 0,
        kind: 'base_guardian',
        xNorm: t0Pt[0],
        yNorm: t0Pt[1],
      })
    }
    if (t1Pt) {
      result.push({
        key: `team1_base_guardian_${lane}`,
        team: 1,
        kind: 'base_guardian',
        xNorm: t1Pt[0],
        yNorm: t1Pt[1],
      })
    }
  }
  return result
}

function buildShrinePair(
  titan: CatalogMapObjectiveMarker,
  team: 0 | 1,
): CatalogMapObjectiveMarker[] {
  const yOffset = team === 0
    ? 0.012
    : -0.012
  const y = Number((titan.yNorm + yOffset).toFixed(4))
  return [
    {
      key: `team${team}_shrine_left`,
      team,
      kind: 'shrine',
      xNorm: Number((titan.xNorm - 0.058).toFixed(4)),
      yNorm: y,
    },
    {
      key: `team${team}_shrine_right`,
      team,
      kind: 'shrine',
      xNorm: Number((titan.xNorm + 0.058).toFixed(4)),
      yNorm: y,
    },
  ]
}

function deriveBaseDefenseMarkers(
  existing: CatalogMapObjectiveMarker[],
  ziplines: CatalogMapZiplinePath[],
): CatalogMapObjectiveMarker[] {
  const derived: CatalogMapObjectiveMarker[] = []
  if (!existing.some(m => m.kind === 'base_guardian'))
    derived.push(...deriveBaseGuardianMarkers(ziplines))

  if (!existing.some(m => m.kind === 'shrine')) {
    const t0Titan = existing.find(m => m.key === 'team0_titan')
    const t1Titan = existing.find(m => m.key === 'team1_titan')
    if (t0Titan)
      derived.push(...buildShrinePair(t0Titan, 0))
    if (t1Titan)
      derived.push(...buildShrinePair(t1Titan, 1))
  }
  return derived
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
    if (marker.key === 'team0_core')
      team0CoreY = marker.yNorm
    else if (marker.key === 'team1_core')
      team1CoreY = marker.yNorm
  }

  const ziplinePaths = decodeZiplinePaths(rawMap)
  const derivedMarkers = deriveBaseDefenseMarkers(markers, ziplinePaths)
  const allMarkers = [
    ...markers.filter(m => m.key !== 'team0_core' && m.key !== 'team1_core'),
    ...derivedMarkers,
  ]

  return {
    radius: rawMap.radius,
    midImage: rawMap.images.minimap || rawMap.images.mid || rawMap.images.plain || '',
    objectiveMarkers: allMarkers.length > 0
      ? allMarkers
      : undefined,
    ziplinePaths: ziplinePaths.length > 0
      ? ziplinePaths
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
    const clients = getApiClients()
    let hadPartialFailure = false
    const onOptionalFail = <T>(fallback: T) => (): T => {
      hadPartialFailure = true
      return fallback
    }

    const [rawHeroes, rawItems, rawItemsRu, rawRanks, rawAbilities, rawGeneric, rawMisc, rawPatchDays, rawMap]
      = await Promise.all([
        runApiCall(() => clients.heroes.listHeroes()),
        runApiCall(() => clients.items.getItemsByType({ type: 'upgrade' })),
        runApiCall(() => clients.items.getItemsByType({ type: 'upgrade', language: 'russian' })).catch(
          onOptionalFail([] as Item[]),
        ),
        runApiCall(() => clients.ranks.listRanks()).catch(onOptionalFail([] as Rank[])),
        runApiCall(() => clients.items.getItemsByType({ type: 'ability' })).catch(
          onOptionalFail([] as Item[]),
        ),
        runApiCall(() => clients.genericData.getGenericData({ language: 'russian' })).catch(
          onOptionalFail(null as GenericData | null),
        ),
        runApiCall(() => clients.miscEntities.listMiscEntities({ language: 'russian' })).catch(
          onOptionalFail([] as MiscEntity[]),
        ),
        runApiCall(() => clients.patches.bigPatchDays()).catch(onOptionalFail([] as string[])),
        runApiCall(() => clients.map.getMap()).catch(onOptionalFail(null as MapData | null)),
      ])

    const ruItemSummaryById = new Map<number, string>()
    for (const it of rawItemsRu) {
      if (!isUpgradeItem(it))
        continue
      const ruSummary = extractItemSummary(it)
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
    const ttlMs = hadPartialFailure
      ? PARTIAL_CATALOG_TTL_MS
      : CATALOG_TTL_MS
    catalogCache = { data, expiresAt: Date.now() + ttlMs }
    return data
  })().finally(() => {
    inFlightCatalog = null
  })

  return inFlightCatalog
}
