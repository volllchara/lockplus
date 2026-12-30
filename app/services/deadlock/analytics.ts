import type {
  AnalyticsAbilityMaxFirstStats,
  AnalyticsAbilityOrderTreeNode,
  AnalyticsBuffStats,
  AnalyticsGameStats,
  HeroCounterStats,
  HeroStats,
  ItemFlowStats,
  ItemPermutationStats,
  ItemStats,
  ItemWpaStats,
  LaneMatchupStats,
  MetricValues,
  PlayerPerformanceCurvePoint,
  PlayerStatsMetricsBucket,
  PlayerStatsMetricsResponse,
} from 'deadlock_api_client'
import type {
  AbilityMaxFirstEntry,
  AbilityOrderTreeEntry,
  BuffAnalyticsSummary,
  EnemyHeroItemStatEntry,
  HeroBenchmarkMetric,
  HeroCounterStatEntry,
  HeroRoleBenchmark,
  ImbuedAbilityStatEntry,
  ItemFlowData,
  ItemPairStat,
  ItemStatEntry,
  ItemWpaEntry,
  ItemWpaStateEntry,
  LaneMatchupBenchmark,
  PerformanceCurvePoint,
  PlayerHeroBaseline,
  PlayerHeroMetricsBenchmarks,
  PlayerMetricPercentiles,
} from '~~/shared/types/deadlock'
import { computePatchAwareMinTimestamp } from '~~/shared/analyzer/match-normalizer'
import { quantizeBadgeToTier } from '~~/shared/analyzer/ranks'
import { HERO_BENCHMARK_MIN_MATCHES, MIN_PLAYER_BASELINE_MATCHES } from '~~/shared/constants/analysis-thresholds'
import { isAbortError } from '~~/shared/utils/abort'
import { getApiClients, isOverloadError, runApiCall } from './api'
import { BoundedTtlCache } from './cache'
import { CancellableInFlightMap, withClickhouseSlot } from './concurrency'

const HERO_ANALYTICS_TTL_MS = 2 * 60 * 60 * 1000
const PARTIAL_HERO_ANALYTICS_TTL_MS = 90 * 1000
const MATCHUP_ANALYTICS_TTL_MS = 30 * 60 * 1000
const LANE_ANALYTICS_TTL_MS = 2 * 60 * 60 * 1000
const LANE_MATCHUP_TTL_MS = 60 * 60 * 1000
const PLAYER_BASELINE_TTL_MS = 30 * 60 * 1000
const EMPTY_SCOPED_TTL_MS = 5 * 60 * 1000
const HERO_COUNTERS_TTL_MS = 2 * 60 * 60 * 1000
const MAX_CACHED_HERO_ANALYTICS = 96
const MAX_CACHED_SCOPED_STATS = 128

interface HeroCoreAnalyticsBundle {
  baselineStats: ItemStatEntry[]
  enemyBucketStats: EnemyHeroItemStatEntry[]
  imbuedAbilityStats: ImbuedAbilityStatEntry[]
  flowData: ItemFlowData | null
  pairStats: ItemPairStat[]
  wpaStats: ItemWpaEntry[]
  stateWpaStats: ItemWpaStateEntry[]
  performanceCurve: PerformanceCurvePoint[]
  abilityMaxFirstStats: AbilityMaxFirstEntry[]
  abilityOrderTree: AbilityOrderTreeEntry[]
  buffAnalytics: BuffAnalyticsSummary | null
  metricsBenchmarks: PlayerHeroMetricsBenchmarks | null
  hadPartialFailure: boolean
  hadOverloadFailure: boolean
}

const heroAnalyticsCache = new BoundedTtlCache<HeroCoreAnalyticsBundle>(MAX_CACHED_HERO_ANALYTICS)
const scopedItemStatsCache = new BoundedTtlCache<ItemStatEntry[]>(MAX_CACHED_SCOPED_STATS)
const laneMatchupCache = new BoundedTtlCache<LaneMatchupBenchmark | null>(MAX_CACHED_SCOPED_STATS)
const playerBaselineCache = new BoundedTtlCache<PlayerHeroBaseline | null>(MAX_CACHED_SCOPED_STATS)
const heroBenchmarksCache = new BoundedTtlCache<Record<number, HeroRoleBenchmark> | null>(24)
const heroCountersCache = new BoundedTtlCache<HeroCounterStatEntry[]>(16)
const inFlightHeroAnalytics = new CancellableInFlightMap<HeroCoreAnalyticsBundle>()
const inFlightScopedStats = new CancellableInFlightMap<ItemStatEntry[]>()
const inFlightLaneMatchup = new CancellableInFlightMap<LaneMatchupBenchmark | null>()
const inFlightPlayerBaseline = new CancellableInFlightMap<PlayerHeroBaseline | null>()
const inFlightHeroBenchmarks = new CancellableInFlightMap<Record<number, HeroRoleBenchmark> | null>()
const inFlightHeroCounters = new CancellableInFlightMap<HeroCounterStatEntry[]>()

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

function mapItemFlowData(rawFlow: ItemFlowStats | null): ItemFlowData | null {
  if (!rawFlow || !Array.isArray(rawFlow.nodes) || rawFlow.nodes.length === 0)
    return null
  return {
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
}

function mapItemPairs(rawPairs: ItemPermutationStats[]): ItemPairStat[] {
  return rawPairs
    .filter(p => Array.isArray(p.item_ids) && p.item_ids.length === 2)
    .map(p => ({
      itemA: p.item_ids[0]!,
      itemB: p.item_ids[1]!,
      wins: p.wins,
      losses: p.losses,
      matches: p.matches,
    }))
}

function mapWpaStats(rows: ItemWpaStats[]): ItemWpaEntry[] {
  return rows.map(row => ({
    itemId: row.item_id,
    wpa: row.wpa,
    wpaLow: row.wpa_low,
    wpaHigh: row.wpa_high,
    standardError: typeof row.standard_error === 'number' && Number.isFinite(row.standard_error)
      ? row.standard_error
      : undefined,
    grade: row.grade,
    purchases: row.purchases,
    effectivePurchases: row.effective_purchases,
  }))
}

function mapHeroCounters(rows: HeroCounterStats[]): HeroCounterStatEntry[] {
  if (!Array.isArray(rows) || rows.length === 0)
    return []
  // Compute hero overall winrate across all matchups for Difference-in-Differences baseline
  const heroTotals = new Map<number, { wins: number, matches: number }>()
  for (const row of rows) {
    if (row.matches_played <= 0)
      continue
    const prev = heroTotals.get(row.hero_id) ?? { wins: 0, matches: 0 }
    prev.wins += row.wins
    prev.matches += row.matches_played
    heroTotals.set(row.hero_id, prev)
  }

  return rows
    .filter(row => row.matches_played > 0)
    .map((row) => {
      const heroTot = heroTotals.get(row.hero_id)
      const enemyTot = heroTotals.get(row.enemy_hero_id)
      return {
        heroId: row.hero_id,
        enemyHeroId: row.enemy_hero_id,
        wins: row.wins,
        matches: row.matches_played,
        heroWinRate: heroTot && heroTot.matches > 0
          ? heroTot.wins / heroTot.matches
          : 0.5,
        enemyWinRate: enemyTot && enemyTot.matches > 0
          ? enemyTot.wins / enemyTot.matches
          : 0.5,
      }
    })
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
    killsAvg: pt.kills_avg,
    assistsAvg: pt.assists_avg,
    creepKillsAvg: pt.creep_kills_avg,
    creepKillsStd: pt.creep_kills_std,
    neutralKillsAvg: pt.neutral_kills_avg,
    neutralKillsStd: pt.neutral_kills_std,
    deniesAvg: pt.denies_avg,
    deniesStd: pt.denies_std,
    playerDamageAvg: pt.player_damage_avg,
    playerDamageStd: pt.player_damage_std,
    bossDamageAvg: pt.boss_damage_avg,
    bossDamageStd: pt.boss_damage_std,
    bossKillsAvg: pt.boss_kills_avg,
    deathsAvg: pt.deaths_avg,
    deathsStd: pt.deaths_std,
    playerHealingAvg: pt.player_healing_avg,
    goldLaneCreepAvg: pt.gold_lane_creep_avg,
    goldLaneCreepOrbsAvg: pt.gold_lane_creep_orbs_avg,
    goldNeutralCreepAvg: pt.gold_neutral_creep_avg,
    goldNeutralCreepOrbsAvg: pt.gold_neutral_creep_orbs_avg,
    goldPlayerAvg: pt.gold_player_avg,
    goldPlayerOrbsAvg: pt.gold_player_orbs_avg,
    goldBreakableAvg: pt.gold_breakable_avg,
    goldTreasureAvg: pt.gold_treasure_avg,
    goldBossAvg: pt.gold_boss_avg,
    goldBossOrbAvg: pt.gold_boss_orb_avg,
    goldDeathLossAvg: pt.gold_death_loss_avg,
    goldDeniedAvg: pt.gold_denied_avg,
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

function mapAbilityOrderTree(rows: AnalyticsAbilityOrderTreeNode[]): AbilityOrderTreeEntry[] {
  return rows
    .filter(r => Array.isArray(r.abilities) && r.abilities.length > 0 && r.abilities.length <= 6)
    .map(r => ({
      abilities: r.abilities,
      avgUpgradeTimeS: r.avg_upgrade_time_s,
      wins: r.wins,
      losses: r.losses,
      matches: r.matches,
    }))
}

function mapImbuedAbilityStats(rows: ItemStats[]): ImbuedAbilityStatEntry[] {
  return rows
    .filter(r => r.bucket > 0 && r.matches > 0)
    .map(r => ({
      itemId: r.item_id,
      abilityId: r.bucket,
      wins: r.wins,
      losses: r.losses,
      matches: r.matches,
    }))
}

function mapBuffAnalytics(rows: AnalyticsBuffStats[]): BuffAnalyticsSummary | null {
  if (!Array.isArray(rows) || rows.length === 0)
    return null

  const totalMatches = rows.reduce((max, r) => Math.max(max, r.matches), 0)
  if (totalMatches <= 0)
    return null

  let permPickups = 0
  let tempPickups = 0
  let earliestPermPickupS: number | null = null
  const minSignificantPickups = Math.max(10, totalMatches * 0.05)

  for (const row of rows) {
    if (row.is_permanent) {
      permPickups += row.pickups
      if (
        typeof row.avg_first_pickup_time_s === 'number'
        && row.timed_matches > 0
        && row.pickups >= minSignificantPickups
        && (earliestPermPickupS === null || row.avg_first_pickup_time_s < earliestPermPickupS)
      ) {
        earliestPermPickupS = row.avg_first_pickup_time_s
      }
    }
    else {
      tempPickups += row.pickups
    }
  }

  return {
    avgPermanentBuffs: permPickups > 0
      ? Number((permPickups / totalMatches).toFixed(2))
      : null,
    avgTempBuffs: tempPickups > 0
      ? Number((tempPickups / totalMatches).toFixed(2))
      : null,
    avgFirstPermanentBuffTimeS: earliestPermPickupS !== null
      ? Math.round(earliestPermPickupS)
      : null,
    matches: totalMatches,
  }
}

function toMetricPercentiles(raw: MetricValues | undefined): PlayerMetricPercentiles | null {
  if (!raw || (raw.avg === null && raw.percentile50 === null))
    return null
  return {
    avg: raw.avg,
    std: raw.std,
    p10: raw.percentile10,
    p25: raw.percentile25,
    p50: raw.percentile50,
    p75: raw.percentile75,
    p90: raw.percentile90,
  }
}

function pickMetricByKeys(
  record: Record<string, MetricValues | unknown>,
  keys: readonly string[],
): PlayerMetricPercentiles | null {
  for (const key of keys) {
    const val = record[key]
    if (val && typeof val === 'object' && 'percentile50' in val) {
      return toMetricPercentiles(val as MetricValues)
    }
  }
  return null
}

function mapMetricsBenchmarks(raw: PlayerStatsMetricsResponse | null): PlayerHeroMetricsBenchmarks | null {
  if (!raw || Array.isArray(raw))
    return null

  const accuracy = pickMetricByKeys(raw, ['accuracy', 'hero_accuracy', 'shot_accuracy'])
  const critShotRate = pickMetricByKeys(raw, ['crit_shot_rate', 'headshot_rate'])
  const permanentBuffsPerMin = pickMetricByKeys(raw, ['permanent_buffs_per_min'])
  const firstPermanentBuffTimeS = pickMetricByKeys(raw, ['first_permanent_buff_time_s'])

  if (!accuracy && !critShotRate && !permanentBuffsPerMin && !firstPermanentBuffTimeS)
    return null

  return {
    accuracy,
    critShotRate,
    permanentBuffsPerMin,
    firstPermanentBuffTimeS,
  }
}

function mapPlayerHeroBaseline(rows: HeroStats[], heroId: number): PlayerHeroBaseline | null {
  const row = rows.find(r => r.hero_id === heroId)
  if (!row || row.matches_played < MIN_PLAYER_BASELINE_MATCHES)
    return null

  const accuracyPct = Number.isFinite(row.accuracy) && row.accuracy > 0
    ? Number((row.accuracy <= 1
        ? row.accuracy * 100
        : row.accuracy).toFixed(1))
    : null
  const critRatePct = Number.isFinite(row.crit_shot_rate) && row.crit_shot_rate > 0
    ? Number((row.crit_shot_rate <= 1
        ? row.crit_shot_rate * 100
        : row.crit_shot_rate).toFixed(1))
    : null
  const mvpTotal = Array.isArray(row.mvp_rank_counts)
    ? row.mvp_rank_counts.reduce((sum, n) => sum + n, 0)
    : 0
  const mvpRatePct = row.mvp_rated_matches > 0
    ? Number(((mvpTotal / row.mvp_rated_matches) * 100).toFixed(1))
    : null
  const avgPermanentBuffsPerMin = row.permanent_buff_matches > 0 && typeof row.permanent_buffs_per_min === 'number'
    ? Number(row.permanent_buffs_per_min.toFixed(2))
    : null

  return {
    matchesPlayed: row.matches_played,
    wins: row.wins,
    winRatePct: Number(((row.wins / Math.max(1, row.matches_played)) * 100).toFixed(1)),
    avgNetworthPerMin: Math.round(row.networth_per_min),
    avgDeathsPerMin: Number(row.deaths_per_min.toFixed(3)),
    avgObjDamagePerMin: Math.round(row.obj_damage_per_min),
    avgDamagePerMin: Math.round(row.damage_per_min),
    avgDamagePerSoul: Number(row.damage_per_soul.toFixed(2)),
    avgAccuracyPct: accuracyPct,
    avgCritRatePct: critRatePct,
    avgPermanentBuffsPerMin,
    mvpRatePct,
  }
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
      let hadOverloadFailure = false

      const runOptional = <T>(call: () => Promise<{ data: T }>, fallback: T): Promise<T> =>
        withClickhouseSlot(() => runApiCall(call), upstreamSignal).catch((err: unknown): T => {
          if (isAbortError(err))
            throw err
          hadPartialFailure = true
          if (isOverloadError(err))
            hadOverloadFailure = true
          return fallback
        })

      const isNormal = apiGameMode === 'normal'
      // OpenAPI spec: minAverageBadge / maxAverageBadge only apply to game modes with badge data (NOT street_brawl)
      const badgeMin = isNormal ? tierBadge : undefined
      const coachBadgeMax = isNormal && tierBadge < 101
        ? Math.min(116, tierBadge + 15)
        : undefined
      const [
        rawStats,
        rawEnemyBuckets,
        rawImbued,
        rawFlow,
        rawPairs,
        rawWpa,
        rawStateWpa,
        rawPerfCurve,
        rawAbilityMax,
        rawAbilityTree,
        rawBuffStats,
        rawMetrics,
      ] = await Promise.all([
        runOptional(
          () => clients.analytics.itemStats({
            heroId,
            gameMode: apiGameMode,
            minAverageBadge: badgeMin,
            minMatches: 35,
            minUnixTimestamp,
          }, { signal: upstreamSignal }),
          [] as ItemStats[],
        ),
        runOptional(
          () => clients.analytics.itemStats({
            heroId,
            bucket: 'enemy_hero',
            gameMode: apiGameMode,
            minAverageBadge: badgeMin,
            minMatches: 25,
            minUnixTimestamp,
          }, { signal: upstreamSignal }),
          [] as ItemStats[],
        ),
        runOptional(
          () => clients.analytics.itemStats({
            heroId,
            bucket: 'imbued_ability',
            gameMode: apiGameMode,
            minAverageBadge: badgeMin,
            minMatches: 40,
            minUnixTimestamp,
          }, { signal: upstreamSignal }),
          [] as ItemStats[],
        ),
        runOptional(
          () => clients.analytics.itemFlowStats({
            heroIds: String(heroId),
            gameMode: apiGameMode,
            minAverageBadge: badgeMin,
            minMatches: 35,
            minUnixTimestamp,
          }, { signal: upstreamSignal }),
          null as ItemFlowStats | null,
        ),
        runOptional(
          () => clients.analytics.itemPermutationStats({
            heroId,
            combSize: 2,
            gameMode: apiGameMode,
            minAverageBadge: badgeMin,
            minMatches: 60,
            minUnixTimestamp,
          }, { signal: upstreamSignal }),
          [] as ItemPermutationStats[],
        ),
        isNormal
          ? runOptional(
              () => clients.analytics.itemWpaStats({
                heroIds: String(heroId),
                minAverageBadge: badgeMin,
                minUnixTimestamp,
                minPurchases: 20,
              }, { signal: upstreamSignal }),
              [] as ItemWpaStats[],
            )
          : Promise.resolve([] as ItemWpaStats[]),
        isNormal
          ? runOptional(
              () => clients.analytics.itemWpaStats({
                heroIds: String(heroId),
                bucket: 'win_probability',
                minAverageBadge: badgeMin,
                minUnixTimestamp,
                minPurchases: 20,
              }, { signal: upstreamSignal }),
              [] as ItemWpaStats[],
            )
          : Promise.resolve([] as ItemWpaStats[]),
        runOptional(
          () => clients.analytics.playerPerformanceCurve({
            heroIds: String(heroId),
            resolution: 0,
            gameMode: apiGameMode,
            minAverageBadge: badgeMin,
            maxAverageBadge: coachBadgeMax,
            minUnixTimestamp,
          }, { signal: upstreamSignal }),
          [] as PlayerPerformanceCurvePoint[],
        ),
        runOptional(
          () => clients.analytics.abilityMaxFirstStats({
            heroId,
            gameMode: apiGameMode,
            minAverageBadge: badgeMin,
            minUnixTimestamp,
            minMatches: 30,
          }, { signal: upstreamSignal }),
          [] as AnalyticsAbilityMaxFirstStats[],
        ),
        isNormal
          ? runOptional(
              () => clients.analytics.abilityOrderTree({
                heroId,
                gameMode: apiGameMode,
                minAverageBadge: badgeMin,
                minUnixTimestamp,
                minMatches: 50,
              }, { signal: upstreamSignal }),
              [] as AnalyticsAbilityOrderTreeNode[],
            )
          : Promise.resolve([] as AnalyticsAbilityOrderTreeNode[]),
        isNormal
          ? runOptional(
              () => clients.analytics.buffStats({
                heroIds: [heroId],
                gameMode: apiGameMode,
                minAverageBadge: badgeMin,
                maxAverageBadge: coachBadgeMax,
                minUnixTimestamp,
              }, { signal: upstreamSignal }),
              [] as AnalyticsBuffStats[],
            )
          : Promise.resolve([] as AnalyticsBuffStats[]),
        runOptional(
          () => clients.analytics.playerStatsMetrics({
            heroIds: String(heroId),
            gameMode: apiGameMode,
            minAverageBadge: badgeMin,
            maxAverageBadge: coachBadgeMax,
            minUnixTimestamp,
            includeBuffMetrics: false,
          }, { signal: upstreamSignal }),
          null as PlayerStatsMetricsResponse | null,
        ),
      ])

      const bundle: HeroCoreAnalyticsBundle = {
        baselineStats: mapItemStats(rawStats),
        enemyBucketStats: mapEnemyBucketItemStats(rawEnemyBuckets),
        imbuedAbilityStats: mapImbuedAbilityStats(rawImbued),
        flowData: mapItemFlowData(rawFlow),
        pairStats: mapItemPairs(rawPairs),
        wpaStats: mapWpaStats(rawWpa),
        stateWpaStats: mapStateWpaStats(rawStateWpa),
        performanceCurve: mapPerformanceCurve(rawPerfCurve),
        abilityMaxFirstStats: mapAbilityMaxFirst(rawAbilityMax),
        abilityOrderTree: mapAbilityOrderTree(rawAbilityTree),
        buffAnalytics: mapBuffAnalytics(rawBuffStats),
        metricsBenchmarks: mapMetricsBenchmarks(rawMetrics),
        hadPartialFailure,
        hadOverloadFailure,
      }

      // Short cooldown on partial/total failures prevents hammering ClickHouse without poisoning the 2h cache
      const ttlMs = hadPartialFailure
        ? PARTIAL_HERO_ANALYTICS_TTL_MS
        : HERO_ANALYTICS_TTL_MS
      heroAnalyticsCache.set(cacheKey, bundle, ttlMs)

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
              maxBoughtAtS: sameLaneFilter ? 600 : undefined,
              gameMode: apiGameMode,
              minAverageBadge: apiGameMode === 'normal'
                ? tierBadge
                : undefined,
              minMatches,
              minUnixTimestamp,
            }, { signal: upstreamSignal }),
          )
          const mapped = mapItemStats(rows)
          scopedItemStatsCache.set(
            cacheKey,
            mapped,
            mapped.length > 0
              ? ttlMs
              : EMPTY_SCOPED_TTL_MS,
          )
          return mapped
        }, upstreamSignal)
      }
      catch (err: unknown) {
        if (isAbortError(err))
          throw err
        return []
      }
    },
    signal,
  )
}

async function fetchLaneMatchupSafe(params: {
  allyLaneHeroIds: number[]
  enemyLaneHeroIds: number[]
  tierBadge: number
  apiGameMode: 'normal' | 'street_brawl'
  minUnixTimestamp: number
  signal?: AbortSignal
}): Promise<LaneMatchupBenchmark | null> {
  const { allyLaneHeroIds, enemyLaneHeroIds, tierBadge, apiGameMode, minUnixTimestamp, signal } = params
  if (apiGameMode !== 'normal' || allyLaneHeroIds.length !== 2 || enemyLaneHeroIds.length !== 2)
    return null

  const sortedAllies = [...allyLaneHeroIds].sort((a, b) => a - b)
  const sortedEnemies = [...enemyLaneHeroIds].sort((a, b) => a - b)
  const cacheKey = `laneMatchup:${sortedAllies.join(',')}vs${sortedEnemies.join(',')}:${tierBadge}:${minUnixTimestamp}`
  const cached = laneMatchupCache.get(cacheKey)
  if (cached !== undefined)
    return cached

  return inFlightLaneMatchup.run(
    cacheKey,
    async (upstreamSignal): Promise<LaneMatchupBenchmark | null> => {
      try {
        const rows = await withClickhouseSlot(() =>
          runApiCall(() =>
            getApiClients().analytics.laneMatchupStats({
              gameMode: apiGameMode,
              minAverageBadge: tierBadge,
              minUnixTimestamp,
              sampleTimeS: 540,
              heroIds: sortedAllies,
              enemyHeroIds: sortedEnemies,
              groupBy: 'hero_ids,enemy_hero_ids',
              minMatches: 20,
            }, { signal: upstreamSignal }),
          ), upstreamSignal)

        const exact = Array.isArray(rows)
          ? rows.find((r: LaneMatchupStats) =>
              Array.isArray(r.hero_ids)
              && Array.isArray(r.enemy_hero_ids)
              && r.hero_ids.length === 2
              && r.enemy_hero_ids.length === 2
              && r.hero_ids[0] === sortedAllies[0]
              && r.hero_ids[1] === sortedAllies[1]
              && r.enemy_hero_ids[0] === sortedEnemies[0]
              && r.enemy_hero_ids[1] === sortedEnemies[1]
              && r.sample_matches >= 15,
            )
          : undefined

        const parsed: LaneMatchupBenchmark | null = exact
          ? {
              matchesPlayed: exact.matches_played,
              sampleMatches: exact.sample_matches,
              sampleTimeS: exact.sample_time_s,
              expectedNetWorthDiff: Math.round(exact.net_worth_diff),
              expectedNetWorthDiffStd: null,
            }
          : null

        laneMatchupCache.set(cacheKey, parsed, LANE_MATCHUP_TTL_MS)
        return parsed
      }
      catch (err: unknown) {
        if (isAbortError(err))
          throw err
        return null
      }
    },
    signal,
  )
}

async function fetchHeroCountersSafe(params: {
  tierBadge: number
  apiGameMode: 'normal' | 'street_brawl'
  minUnixTimestamp: number
  signal?: AbortSignal
}): Promise<HeroCounterStatEntry[]> {
  const { tierBadge, apiGameMode, minUnixTimestamp, signal } = params
  const badgeMin = apiGameMode === 'normal'
    ? tierBadge
    : undefined
  const cacheKey = `heroCounters:${badgeMin ?? 'all'}:${apiGameMode}:${minUnixTimestamp}`
  const cached = heroCountersCache.get(cacheKey)
  if (cached)
    return cached

  return inFlightHeroCounters.run(
    cacheKey,
    async (upstreamSignal): Promise<HeroCounterStatEntry[]> => {
      try {
        const rows = await withClickhouseSlot(() =>
          runApiCall(() =>
            getApiClients().analytics.heroCountersStats({
              gameMode: apiGameMode,
              minAverageBadge: badgeMin,
              minUnixTimestamp,
              minMatches: 25,
            }, { signal: upstreamSignal }),
          ), upstreamSignal)

        const mapped = Array.isArray(rows)
          ? mapHeroCounters(rows)
          : []
        heroCountersCache.set(
          cacheKey,
          mapped,
          mapped.length > 0
            ? HERO_COUNTERS_TTL_MS
            : PARTIAL_HERO_ANALYTICS_TTL_MS,
        )
        return mapped
      }
      catch (err: unknown) {
        if (isAbortError(err))
          throw err
        return []
      }
    },
    signal,
  )
}

export async function fetchPlayerHeroBaseline(params: {
  accountId: number
  heroId: number
  gameMode: number
  signal?: AbortSignal
}): Promise<PlayerHeroBaseline | null> {
  const { accountId, heroId, gameMode, signal } = params
  if (accountId <= 0 || heroId <= 0)
    return null

  const apiGameMode = toApiGameMode(gameMode)
  const minUnixTimestamp = quantizeMinTimestampDays(90)
  const cacheKey = `playerHero:${accountId}:${heroId}:${apiGameMode}:${minUnixTimestamp}`
  const cached = playerBaselineCache.get(cacheKey)
  if (cached !== undefined)
    return cached

  return inFlightPlayerBaseline.run(
    cacheKey,
    async (upstreamSignal): Promise<PlayerHeroBaseline | null> => {
      try {
        const rows = await withClickhouseSlot(() =>
          runApiCall(() =>
            getApiClients().players.playerHeroStats({
              accountIds: [accountId],
              heroIds: String(heroId),
              gameMode: apiGameMode,
              minUnixTimestamp,
            }, { signal: upstreamSignal }),
          ), upstreamSignal)

        const baseline = Array.isArray(rows)
          ? mapPlayerHeroBaseline(rows, heroId)
          : null
        playerBaselineCache.set(cacheKey, baseline, PLAYER_BASELINE_TTL_MS)
        return baseline
      }
      catch (err: unknown) {
        if (isAbortError(err))
          throw err
        return null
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
  laneAllyHeroIds?: number[]
  gameMode: number
  latestBigPatchTs?: number | null
  signal?: AbortSignal
}): Promise<{
  effectiveMinBadge: number
  rankTierExpanded: boolean
  timeWindowExpanded: boolean
  hadPartialFailure: boolean
  baselineStats: ItemStatEntry[]
  matchupStats: ItemStatEntry[]
  enemyBucketStats: EnemyHeroItemStatEntry[]
  imbuedAbilityStats: ImbuedAbilityStatEntry[]
  laneStats: ItemStatEntry[]
  flowData: ItemFlowData | null
  pairStats: ItemPairStat[]
  wpaStats: ItemWpaEntry[]
  stateWpaStats: ItemWpaStateEntry[]
  performanceCurve: PerformanceCurvePoint[]
  abilityMaxFirstStats: AbilityMaxFirstEntry[]
  abilityOrderTree: AbilityOrderTreeEntry[]
  buffAnalytics: BuffAnalyticsSummary | null
  metricsBenchmarks: PlayerHeroMetricsBenchmarks | null
  laneMatchupBenchmark: LaneMatchupBenchmark | null
  heroCounterStats: HeroCounterStatEntry[]
}> {
  const {
    heroId,
    requestedMinBadge,
    enemyHeroIds,
    laneEnemyHeroIds,
    laneAllyHeroIds = [],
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

  // Only widen window/rank on genuine sparse HTTP 200 samples; never amplify ClickHouse 429/503 outages
  const canWiden = !core.hadOverloadFailure && !(core.hadPartialFailure && core.baselineStats.length === 0)

  if (
    canWiden
    && activeMinTs > fallbackMinTs
    && (core.flowData?.totalMatches ?? 0) < 150
    && core.baselineStats.length < 12
  ) {
    activeMinTs = fallbackMinTs
    core = await fetchHeroCoreAnalytics(heroId, effectiveMinBadge, apiGameMode, activeMinTs, signal)
  }

  const canStepDownRank = !core.hadOverloadFailure && !(core.hadPartialFailure && core.baselineStats.length === 0)
  if (
    canStepDownRank
    && (core.flowData?.totalMatches ?? 0) < 150
    && core.baselineStats.length < 12
    && effectiveMinBadge >= 81
  ) {
    effectiveMinBadge = Math.max(61, effectiveMinBadge - 10)
    core = await fetchHeroCoreAnalytics(heroId, effectiveMinBadge, apiGameMode, activeMinTs, signal)
  }

  const enemySet = new Set(enemyHeroIds)
  const matchEnemyBuckets = core.enemyBucketStats.filter(row => enemySet.has(row.enemyHeroId))

  const skipScopedOnOverload = core.hadOverloadFailure
  const [matchupStats, laneStats, laneMatchupBenchmark, allHeroCounters] = skipScopedOnOverload
    ? [
        [] as ItemStatEntry[],
        [] as ItemStatEntry[],
        null,
        [] as HeroCounterStatEntry[],
      ]
    : await Promise.all([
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
        fetchLaneMatchupSafe({
          allyLaneHeroIds: laneAllyHeroIds,
          enemyLaneHeroIds: laneEnemyHeroIds,
          tierBadge: effectiveMinBadge,
          apiGameMode,
          minUnixTimestamp: activeMinTs,
          signal,
        }),
        fetchHeroCountersSafe({
          tierBadge: effectiveMinBadge,
          apiGameMode,
          minUnixTimestamp: activeMinTs,
          signal,
        }),
      ])

  const heroCounterStats = allHeroCounters.filter(
    row => row.heroId === heroId && enemySet.has(row.enemyHeroId),
  )

  return {
    effectiveMinBadge,
    rankTierExpanded: effectiveMinBadge < initialTierBadge,
    timeWindowExpanded: activeMinTs < initialMinTs,
    hadPartialFailure: core.hadPartialFailure,
    baselineStats: core.baselineStats,
    matchupStats,
    enemyBucketStats: matchEnemyBuckets,
    imbuedAbilityStats: core.imbuedAbilityStats,
    laneStats,
    flowData: core.flowData,
    pairStats: core.pairStats,
    wpaStats: core.wpaStats,
    stateWpaStats: core.stateWpaStats,
    performanceCurve: core.performanceCurve,
    abilityMaxFirstStats: core.abilityMaxFirstStats,
    abilityOrderTree: core.abilityOrderTree,
    buffAnalytics: core.buffAnalytics,
    metricsBenchmarks: core.metricsBenchmarks,
    laneMatchupBenchmark,
    heroCounterStats,
  }
}

function pickBenchmarkMetric(
  record: Record<string, unknown>,
  keys: readonly string[],
): HeroBenchmarkMetric | null {
  for (const key of keys) {
    const raw = record[key]
    if (!raw || typeof raw !== 'object' || !('avg' in raw))
      continue
    const val = raw as MetricValues
    if (typeof val.avg !== 'number' || !Number.isFinite(val.avg))
      continue
    const std = typeof val.std === 'number' && Number.isFinite(val.std) && val.std > 0
      ? val.std
      : null
    return { avg: val.avg, std }
  }
  return null
}

function extractBucketMatchCount(row: PlayerStatsMetricsBucket): number | null {
  if (typeof row.total_matches === 'number')
    return row.total_matches
  if (typeof row.matches === 'number')
    return row.matches
  return null
}

function combineMitigatedMetrics(
  mitigated: HeroBenchmarkMetric | null,
  absorbed: HeroBenchmarkMetric | null,
): HeroBenchmarkMetric | null {
  if (!mitigated)
    return absorbed
  if (!absorbed)
    return mitigated
  const std = mitigated.std !== null && absorbed.std !== null
    ? Math.hypot(mitigated.std, absorbed.std)
    : null
  return { avg: mitigated.avg + absorbed.avg, std }
}

function mapSingleHeroBenchmarkRow(row: PlayerStatsMetricsBucket): HeroRoleBenchmark | null {
  if (typeof row.bucket !== 'number' || row.bucket <= 0)
    return null
  const netWorthPerMin = pickBenchmarkMetric(row, ['net_worth_per_min', 'networth_per_min'])
  const playerDamagePerMin = pickBenchmarkMetric(row, ['player_damage_per_min', 'damage_per_min'])
  if (!netWorthPerMin && !playerDamagePerMin)
    return null

  const reportedMatches = extractBucketMatchCount(row)
  if (reportedMatches !== null && reportedMatches < HERO_BENCHMARK_MIN_MATCHES)
    return null
  const hasReliableSpread = (netWorthPerMin?.std ?? 0) > 0 || (playerDamagePerMin?.std ?? 0) > 0
  if (reportedMatches === null && !hasReliableSpread)
    return null

  return {
    heroId: row.bucket,
    matches: reportedMatches ?? HERO_BENCHMARK_MIN_MATCHES,
    avgDurationS: null,
    netWorthPerMin,
    playerDamagePerMin,
    bossDamagePerMin: pickBenchmarkMetric(row, ['boss_damage_per_min', 'obj_damage_per_min']),
    deathsPerMin: pickBenchmarkMetric(row, ['deaths_per_min']),
    damagePerSoul: pickBenchmarkMetric(row, ['damage_per_soul']),
    mitigatedPerMin: combineMitigatedMetrics(
      pickBenchmarkMetric(row, ['damage_mitigated_per_min']),
      pickBenchmarkMetric(row, ['damage_absorbed_per_min']),
    ),
    teammateHealingPerMin: pickBenchmarkMetric(row, ['teammate_healing_per_min']),
    healPreventedPerMin: pickBenchmarkMetric(row, ['heal_prevented_per_min']),
  }
}

function mapHeroBenchmarksFromMetrics(
  raw: PlayerStatsMetricsResponse | null,
): Record<number, HeroRoleBenchmark> | null {
  if (!Array.isArray(raw) || raw.length === 0)
    return null

  const byHero: Record<number, HeroRoleBenchmark> = {}
  let usableCount = 0

  for (const row of raw as PlayerStatsMetricsBucket[]) {
    const mapped = mapSingleHeroBenchmarkRow(row)
    if (!mapped)
      continue
    usableCount += 1
    byHero[mapped.heroId] = mapped
  }

  return usableCount >= 8
    ? byHero
    : null
}

function mapHeroBenchmarksFromGameStats(
  rows: AnalyticsGameStats[],
): Record<number, HeroRoleBenchmark> | null {
  if (!Array.isArray(rows) || rows.length === 0)
    return null

  const byHero: Record<number, HeroRoleBenchmark> = {}
  let usableCount = 0

  for (const row of rows) {
    const heroId = row.bucket
    if (typeof heroId !== 'number' || heroId <= 0)
      continue
    if (row.total_matches < HERO_BENCHMARK_MIN_MATCHES || row.avg_duration_s < 180)
      continue

    const durMin = row.avg_duration_s / 60
    const teammateHeal = Math.max(0, row.avg_player_healing - row.avg_self_healing)
    const mitigated = Math.max(0, row.avg_damage_mitigated + row.avg_damage_absorbed)
    const damagePerSoul = row.avg_net_worth > 0
      ? row.avg_player_damage / row.avg_net_worth
      : null

    usableCount += 1
    byHero[heroId] = {
      heroId,
      matches: row.total_matches,
      avgDurationS: Math.round(row.avg_duration_s),
      netWorthPerMin: { avg: row.avg_net_worth / durMin, std: null },
      playerDamagePerMin: { avg: row.avg_player_damage / durMin, std: null },
      bossDamagePerMin: { avg: row.avg_boss_damage / durMin, std: null },
      deathsPerMin: { avg: row.avg_deaths / durMin, std: null },
      damagePerSoul: damagePerSoul !== null
        ? { avg: damagePerSoul, std: null }
        : null,
      mitigatedPerMin: { avg: mitigated / durMin, std: null },
      teammateHealingPerMin: { avg: teammateHeal / durMin, std: null },
      healPreventedPerMin: { avg: row.avg_heal_prevented / durMin, std: null },
    }
  }

  return usableCount >= 8
    ? byHero
    : null
}

/**
 * Fetches globally cached per-hero rank benchmarks in 1 ClickHouse request (`playerStatsMetrics`
 * with `bucket="hero"` and typed `gameStats(bucket="hero")` fallback on schema misses).
 * Degrades cleanly to `null` on `429`/`503`/`504` with short 90s retry cooldown.
 */
export async function fetchHeroRoleBenchmarks(params: {
  requestedMinBadge: number
  gameMode: number
  latestBigPatchTs?: number | null
  signal?: AbortSignal
}): Promise<Record<number, HeroRoleBenchmark> | null> {
  const { requestedMinBadge, gameMode, latestBigPatchTs, signal } = params
  const apiGameMode = toApiGameMode(gameMode)
  const isNormal = apiGameMode === 'normal'
  const tierBadge = quantizeBadgeToTier(requestedMinBadge)
  const minAverageBadge = isNormal
    ? (tierBadge >= 21
        ? tierBadge - 10
        : 11)
    : undefined
  const maxAverageBadge = isNormal && tierBadge < 101
    ? Math.min(116, tierBadge + 15)
    : undefined
  const minUnixTimestamp = computePatchAwareMinTimestamp(latestBigPatchTs)
  const cacheKey = `heroBench:${minAverageBadge ?? 'all'}:${maxAverageBadge ?? 'open'}:${apiGameMode}:${minUnixTimestamp}`

  const cached = heroBenchmarksCache.get(cacheKey)
  if (cached !== undefined)
    return cached

  return inFlightHeroBenchmarks.run(
    cacheKey,
    async (upstreamSignal): Promise<Record<number, HeroRoleBenchmark> | null> => {
      const clients = getApiClients()

      try {
        const rawMetrics = await withClickhouseSlot(() =>
          runApiCall(() =>
            clients.analytics.playerStatsMetrics({
              bucket: 'hero',
              gameMode: apiGameMode,
              minAverageBadge,
              maxAverageBadge,
              minUnixTimestamp,
              includeBuffMetrics: false,
            }, { signal: upstreamSignal }),
          ), upstreamSignal)

        const fromMetrics = mapHeroBenchmarksFromMetrics(rawMetrics)
        if (fromMetrics) {
          heroBenchmarksCache.set(cacheKey, fromMetrics, HERO_ANALYTICS_TTL_MS)
          return fromMetrics
        }
      }
      catch (err: unknown) {
        if (isAbortError(err))
          throw err
        if (isOverloadError(err)) {
          heroBenchmarksCache.set(cacheKey, null, PARTIAL_HERO_ANALYTICS_TTL_MS)
          return null
        }
      }

      try {
        const rawGameStats = await withClickhouseSlot(() =>
          runApiCall(() =>
            clients.analytics.gameStats({
              bucket: 'hero',
              gameMode: apiGameMode,
              minAverageBadge,
              maxAverageBadge,
              minUnixTimestamp,
            }, { signal: upstreamSignal }),
          ), upstreamSignal)

        const fromGameStats = mapHeroBenchmarksFromGameStats(rawGameStats)
        if (fromGameStats) {
          heroBenchmarksCache.set(cacheKey, fromGameStats, HERO_ANALYTICS_TTL_MS)
          return fromGameStats
        }
      }
      catch (err: unknown) {
        if (isAbortError(err))
          throw err
      }

      heroBenchmarksCache.set(cacheKey, null, PARTIAL_HERO_ANALYTICS_TTL_MS)
      return null
    },
    signal,
  )
}
