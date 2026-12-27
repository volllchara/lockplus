import type {
  AnalyticsAbilityMaxFirstStats,
  ItemFlowStats,
  ItemPermutationStats,
  ItemStats,
  ItemWpaStats,
  PlayerPerformanceCurvePoint,
} from 'deadlock_api_client'
import type {
  AbilityMaxFirstEntry,
  EnemyHeroItemStatEntry,
  ItemFlowData,
  ItemPairStat,
  ItemStatEntry,
  ItemWpaEntry,
  ItemWpaStateEntry,
  PerformanceCurvePoint,
} from '~~/shared/types/deadlock'
import { computePatchAwareMinTimestamp } from '~~/shared/analyzer/match-normalizer'
import { quantizeBadgeToTier } from '~~/shared/analyzer/ranks'
import { isAbortError } from '~~/shared/utils/abort'
import { BoundedTtlCache } from '../cache'
import { createLogger, serializeError } from '../logger'
import { getApiClients, runApiCall } from './api'
import { CancellableInFlightMap, withClickhouseSlot } from './concurrency'

const HERO_ANALYTICS_TTL_MS = 2 * 60 * 60 * 1000
const log = createLogger('deadlock:analytics')
const PARTIAL_HERO_ANALYTICS_TTL_MS = 90 * 1000
const MATCHUP_ANALYTICS_TTL_MS = 30 * 60 * 1000
const LANE_ANALYTICS_TTL_MS = 2 * 60 * 60 * 1000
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

const heroAnalyticsCache = new BoundedTtlCache<HeroCoreAnalyticsBundle>(MAX_CACHED_HERO_ANALYTICS)
const scopedItemStatsCache = new BoundedTtlCache<ItemStatEntry[]>(MAX_CACHED_SCOPED_STATS)
const inFlightHeroAnalytics = new CancellableInFlightMap<HeroCoreAnalyticsBundle>()
const inFlightScopedStats = new CancellableInFlightMap<ItemStatEntry[]>()

function quantizeMinTimestampDays(daysAgo: number): number {
  const nowDayStartS = Math.floor(Date.now() / 86_400_000) * 86_400
  return nowDayStartS - daysAgo * 86_400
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
  if (cached)
    return cached

  return inFlightHeroAnalytics.run(
    cacheKey,
    async (upstreamSignal): Promise<HeroCoreAnalyticsBundle> => {
      const clients = getApiClients()
      let hadPartialFailure = false
      const onFail = <T>(source: string, fallback: T) => (err: unknown): T => {
        if (isAbortError(err))
          throw err
        hadPartialFailure = true
        log.warn('Hero analytics sub-request failed; using fallback', {
          source,
          heroId,
          tierBadge,
          apiGameMode,
          err: serializeError(err, false),
        })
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
            ), upstreamSignal).catch(onFail('itemStats', [] as ItemStats[])),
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
            ), upstreamSignal).catch(onFail('enemyBuckets', [] as ItemStats[])),
          withClickhouseSlot(() =>
            runApiCall(() =>
              clients.analytics.itemFlowStats({
                heroIds: String(heroId),
                gameMode: apiGameMode,
                minAverageBadge: tierBadge,
                minMatches: 35,
                minUnixTimestamp,
              }, { signal: upstreamSignal }),
            ), upstreamSignal).catch(onFail('itemFlow', null as ItemFlowStats | null)),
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
            ), upstreamSignal).catch(onFail('itemPairs', [] as ItemPermutationStats[])),
          apiGameMode === 'normal'
            ? withClickhouseSlot(() =>
                runApiCall(() =>
                  clients.analytics.itemWpaStats({
                    heroIds: String(heroId),
                    minAverageBadge: tierBadge,
                    minUnixTimestamp,
                    minPurchases: 20,
                  }, { signal: upstreamSignal }),
                ), upstreamSignal).catch(onFail('wpa', [] as ItemWpaStats[]))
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
                ), upstreamSignal).catch(onFail('stateWpa', [] as ItemWpaStats[]))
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
            ), upstreamSignal).catch(onFail('perfCurve', [] as PlayerPerformanceCurvePoint[])),
          withClickhouseSlot(() =>
            runApiCall(() =>
              clients.analytics.abilityMaxFirstStats({
                heroId,
                gameMode: apiGameMode,
                minAverageBadge: tierBadge,
                minUnixTimestamp,
                minMatches: 30,
              }, { signal: upstreamSignal }),
            ), upstreamSignal).catch(onFail('abilityMax', [] as AnalyticsAbilityMaxFirstStats[])),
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
    },
    signal,
  )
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

  const sortedIds = [
    ...new Set(enemyHeroIds),
  ].sort((a, b) => a - b)
  const cacheKey = `${sameLaneFilter ? 'lane' : 'vs'}:${heroId}:${tierBadge}:${apiGameMode}:${minUnixTimestamp}:${sortedIds.join(',')}`

  const cached = scopedItemStatsCache.get(cacheKey)
  if (cached)
    return cached

  return inFlightScopedStats.run(
    cacheKey,
    async (upstreamSignal): Promise<ItemStatEntry[]> => {
      try {
        return await withClickhouseSlot(async () => {
          const clients = getApiClients()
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
            }, { signal: upstreamSignal }),
          )
          const mapped = mapItemStats(rows)
          if (mapped.length > 0) {
            scopedItemStatsCache.set(cacheKey, mapped, ttlMs)
          }
          return mapped
        }, upstreamSignal)
      }
      catch (err: unknown) {
        if (isAbortError(err))
          throw err
        log.warn('Scoped item stats request failed; using empty fallback', {
          scope: sameLaneFilter ? 'lane' : 'vs',
          heroId,
          tierBadge,
          apiGameMode,
          enemyCount: sortedIds.length,
          err: serializeError(err, false),
        })
        return []
      }
    },
    signal,
  )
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
