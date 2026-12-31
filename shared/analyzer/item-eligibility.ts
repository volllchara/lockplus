import type { CatalogItem, DeadlockCatalog, ItemSlotType, MatchPlayer, MatchPlayerItem } from '../types/deadlock'

/**
 * Known seasonal / Holiday Broker ("Holiday Greetings from NYC") upgrade class names.
 * Broker gifts cost 0 souls in-game, occupy 4 dedicated event slots outside the standard
 * 9-12 shop slots, and carry randomized downsides - they MUST be excluded from standard
 * shop budgets, investment tracks, slot caps, and optimizer recommendations.
 */
const HOLIDAY_BROKER_ITEM_CLASSES: ReadonlySet<string> = new Set([
  'upgrade_advent_calendar',
  'upgrade_boxing_day',
  'upgrade_candy_cane_hook',
  'upgrade_charity_kettle',
  'upgrade_christmas_cracker',
  'upgrade_christmas_miracle',
  'upgrade_christmas_morning',
  'upgrade_christmas_snare',
  'upgrade_christmas_truce',
  'upgrade_dash_away_all',
  'upgrade_deep_freeze_rounds',
  'upgrade_eight_maids_a_milking',
  'upgrade_eternal_gift',
  'upgrade_ghost_of_christmas_past',
  'upgrade_ghost_of_christmas_present',
  'upgrade_ghost_of_christmas_yet_to_come',
  'upgrade_gift_exchange',
  'upgrade_gift_of_the_magi',
  'upgrade_gingerbread_man',
  'upgrade_goose_egg',
  'upgrade_hand_warmers',
  'upgrade_home_for_christmas',
  'upgrade_icicle_drop',
  'upgrade_icicle_rounds',
  'upgrade_jack_in_the_box',
  'upgrade_jolly_old_elf',
  'upgrade_krampusnacht',
  'upgrade_letter_to_santa',
  'upgrade_long_winters_nap',
  'upgrade_lump_of_coal',
  'upgrade_mistletoe',
  'upgrade_naughty_list',
  'upgrade_new_years_countdown',
  'upgrade_no_peeking',
  'upgrade_north_wind',
  'upgrade_not_a_snowman',
  'upgrade_nutcracker',
  'upgrade_peppermint',
  'upgrade_return_to_sender',
  'upgrade_rolling_snowball',
  'upgrade_santas_sleigh',
  'upgrade_santas_suit',
  'upgrade_santas_workshop',
  'upgrade_scrooges_ledger',
  'upgrade_second_helpings',
  'upgrade_secret_santa',
  'upgrade_shake_the_globe',
  'upgrade_six_geese_a_laying',
  'upgrade_six_geese_a_laying_hatched',
  'upgrade_sleigh_bell',
  'upgrade_snow_angel',
  'upgrade_snow_boots',
  'upgrade_snow_day',
  'upgrade_snow_shovel',
  'upgrade_snowblind',
  'upgrade_spiked_eggnog',
  'upgrade_star_of_wonder',
  'upgrade_static_sweater',
  'upgrade_stocking_stuffer',
  'upgrade_stroke_of_midnight',
  'upgrade_sugar_cookie',
  'upgrade_to_all_a_good_night',
  'upgrade_two_turtle_doves',
  'upgrade_ugly_sweater',
  'upgrade_warm_mittens',
  'upgrade_white_elephant',
  'upgrade_white_elephant_gift',
  'upgrade_wind_up_toy',
  'upgrade_wish_you_were_here',
  'upgrade_yule_log',
])

const HOLIDAY_FALLBACK_PATTERN = /christmas|santa|snow|yule|krampus|mistletoe|scrooge|eggnog|gingerbread|stocking_stuffer/i

export function isHolidayOrEventClassName(className: string): boolean {
  if (!className)
    return false
  return HOLIDAY_BROKER_ITEM_CLASSES.has(className) || HOLIDAY_FALLBACK_PATTERN.test(className)
}

export function isEventOrBrokerItem(item: CatalogItem | undefined): boolean {
  if (!item)
    return false
  return Boolean(item.isEventItem) || isHolidayOrEventClassName(item.className)
}

/**
 * Canonical predicate for standard buyable Curiosity Shop items that occupy the
 * 9-12 regular inventory slots and contribute real souls to budgets & investments.
 * Excludes disabled, unshopable, hero-restricted, 0-cost, and Holiday/Broker items.
 */
export function isStandardShopItem(
  item: CatalogItem | undefined,
  maxAllowedTier = 4,
): item is CatalogItem {
  if (!item)
    return false
  return Boolean(
    item.shopable
    && !item.disabled
    && !item.isHeroRestricted
    && !isEventOrBrokerItem(item)
    && item.cost > 0
    && item.tier <= maxAllowedTier,
  )
}

/**
 * Detects whether a sold item row is actually the pre-corruption original replaced
 * instantaneously (`<= 5s`) by a Broker-corrupted copy of the exact same `itemId`.
 */
export function isCorruptedReplacementPair(
  entry: MatchPlayerItem,
  allEntries: readonly MatchPlayerItem[],
): boolean {
  if (entry.soldTimeS <= 0 || entry.isCorrupted)
    return false
  return allEntries.some(
    other => other !== entry
      && other.itemId === entry.itemId
      && Boolean(other.isCorrupted)
      && Math.abs(other.gameTimeS - entry.soldTimeS) <= 5,
  )
}

/**
 * Returns the effective soul cost of an item for investment/budget math.
 * In Street Brawl, Tier-5 draft items carry placeholder `cost = 9999` that do not reflect
 * normal shop economics, so we normalize them out of Normal-mode soul tracks.
 */
export function isStreetBrawlTier5Item(item: CatalogItem | undefined): boolean {
  return Boolean(item && (item.tier >= 5 || item.cost >= 9000))
}

/**
 * Sums active (`soldTimeS === 0`, deduplicated by `itemId`) standard Curiosity Shop souls
 * per category (`weapon`, `vitality`, `spirit`), excluding disabled, event/Broker, hero-restricted,
 * and above-cap (e.g. Street Brawl Tier-5 `cost: 9999`) items.
 */
export function sumOwnedStandardShopSoulsBySlot(
  player: Pick<MatchPlayer, 'items'>,
  catalog: Pick<DeadlockCatalog, 'items'>,
  maxAllowedTier = 4,
): Record<ItemSlotType, number> {
  const souls: Record<ItemSlotType, number> = { weapon: 0, vitality: 0, spirit: 0 }
  const seen = new Set<number>()
  for (const entry of player.items) {
    if (entry.soldTimeS !== 0 || seen.has(entry.itemId))
      continue
    seen.add(entry.itemId)
    const item = catalog.items[entry.itemId]
    if (!isStandardShopItem(item, maxAllowedTier) || isStreetBrawlTier5Item(item))
      continue
    souls[item.slotType] += item.cost
  }
  return souls
}
