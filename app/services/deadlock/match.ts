import type {
  RawDamageMatrixPayload,
  RawDeathDetailPayload,
  RawMatchPathsPayload,
  RawMidBossPayload,
  RawObjectivePayload,
  RawPlayerItemPayload,
  RawPlayerStatPayload,
  RawPowerUpBuffPayload,
} from '~~/shared/analyzer/match-normalizer'
import type { MatchPlayer, NormalizedMatch } from '~~/shared/types/deadlock'
import {
  extractPlayerCustomStats,
  extractPlayerTotals,
  normalizeDamageMatrix,
  normalizeMatchPaths,
  normalizeMidBossEvents,
  normalizeObjectivesAndFlexSlots,
  normalizePlayerBuffs,
  normalizePlayerDeaths,
  normalizePlayerItemsAndAbilities,
  normalizePlayerStatSnapshots,
} from '~~/shared/analyzer/match-normalizer'
import { computeMedianBadge } from '~~/shared/analyzer/ranks'
import { isAbortError } from '~~/shared/utils/abort'
import { sanitizeHttpsImageUrl } from '~~/shared/utils/search-query'
import { DeadlockClientError, getApiClients, parsePositiveSafeInt, runApiCall } from './api'
import { BoundedTtlCache } from './cache'
import { CancellableInFlightMap } from './concurrency'

const MATCH_TTL_MS = 10 * 60 * 1000
const PARTIAL_MATCH_TTL_MS = 90 * 1000
const MAX_CACHED_MATCHES = 32

const matchCache = new BoundedTtlCache<NormalizedMatch>(MAX_CACHED_MATCHES)
const inFlightMatches = new CancellableInFlightMap<NormalizedMatch>()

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
  match_paths?: RawMatchPathsPayload
  custom_user_stats?: Array<{ id?: number, name?: string }>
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
  abandon_match_time_s?: number
  player_rank_data?: {
    initial_display_rank?: number
  }
  items?: RawPlayerItemPayload[]
  stats?: RawPlayerStatPayload[]
  death_details?: RawDeathDetailPayload[]
  power_up_buffs?: RawPowerUpBuffPayload[]
}

async function fetchSteamProfilesSafe(
  accountIds: number[],
  signal?: AbortSignal,
): Promise<{ map: Map<number, { name: string, avatar: string | null }>, failed: boolean }> {
  const map = new Map<number, { name: string, avatar: string | null }>()
  if (accountIds.length === 0)
    return { map, failed: false }

  try {
    const clients = getApiClients()
    const profiles = await runApiCall(() => clients.steam.steam({ accountIds }, { signal }))
    for (const p of profiles) {
      const name = p.personaname?.trim() || ''
      const avatar = sanitizeHttpsImageUrl(p.avatarmedium || p.avatar)
      if (name || avatar) {
        map.set(p.account_id, {
          name,
          avatar,
        })
      }
    }
    return { map, failed: false }
  }
  catch (err: unknown) {
    if (isAbortError(err))
      throw err
    return { map, failed: true }
  }
}

async function fetchPlayerRanksSafe(
  accountIds: number[],
  signal?: AbortSignal,
): Promise<{ map: Map<number, number>, failed: boolean }> {
  const map = new Map<number, number>()
  if (accountIds.length === 0)
    return { map, failed: false }

  try {
    const clients = getApiClients()
    const ranks = await runApiCall(() => clients.players.rankBatch({ accountIds }, { signal }))
    for (const r of ranks) {
      if (typeof r.badge === 'number' && r.badge >= 11) {
        map.set(r.account_id, r.badge)
      }
    }
    return { map, failed: false }
  }
  catch (err: unknown) {
    if (isAbortError(err))
      throw err
    return { map, failed: true }
  }
}

function normalizeMatchPlayer(
  p: MatchMetadataPlayer,
  index: number,
  profileMap: Map<number, { name: string, avatar: string | null }>,
  currentRankMap: Map<number, number>,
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
  const currentRankBadge = currentRankMap.get(p.account_id) ?? null
  const { items, abilityOrder } = normalizePlayerItemsAndAbilities(p.items)
  const statSnapshots = normalizePlayerStatSnapshots(p.stats)
  const deathDetails = normalizePlayerDeaths(p.death_details)
  const buffs = normalizePlayerBuffs(p.power_up_buffs)
  const customStats = extractPlayerCustomStats(lastStat, customStatNames)
  const abandonMatchTimeS = typeof p.abandon_match_time_s === 'number' && p.abandon_match_time_s > 0
    ? p.abandon_match_time_s
    : null

  return {
    accountId: p.account_id,
    personaName: profile?.name || `Игрок #${p.player_slot ?? index + 1}`,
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
    currentRankBadge,
    abandonMatchTimeS,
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

function resolveMatchAverageBadge(info: MatchMetadataInfo, players: MatchPlayer[]): number | null {
  const validPlayerBadges = players.map(p => p.rankBadge).filter((b): b is number => typeof b === 'number' && b >= 11)
  const playerMedianBadge = validPlayerBadges.length >= 6
    ? computeMedianBadge(validPlayerBadges)
    : null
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
  const fallbackPlayerMedian = computeMedianBadge(validPlayerBadges)
  return playerMedianBadge ?? matchAverageBadge ?? teamMedianBadge ?? fallbackPlayerMedian
}

function resolveTeamAverageBadges(
  info: MatchMetadataInfo,
  players: MatchPlayer[],
): [number | null, number | null] {
  const resolveForTeam = (team: 0 | 1, deprecatedBadge?: number): number | null => {
    const teamPlayers = players.filter(p => p.team === team)
    const matchBadges = teamPlayers.map(p => p.rankBadge)
    const fromMatch = computeMedianBadge(matchBadges)
    if (fromMatch !== null)
      return fromMatch
    if (typeof deprecatedBadge === 'number' && deprecatedBadge >= 11)
      return deprecatedBadge
    return computeMedianBadge(teamPlayers.map(p => p.currentRankBadge))
  }

  return [
    resolveForTeam(0, info.average_badge_team0),
    resolveForTeam(1, info.average_badge_team1),
  ]
}

export async function fetchNormalizedMatch(
  rawId: string,
  signal?: AbortSignal,
): Promise<NormalizedMatch> {
  const numericId = parsePositiveSafeInt(
    rawId,
    'Некорректный Match ID. Введите числовой идентификатор матча (например, 157818363).',
  )

  const cacheKey = String(numericId)
  const cached = matchCache.get(cacheKey)
  if (cached) {
    return cached
  }

  return inFlightMatches.run(
    cacheKey,
    async (upstreamSignal): Promise<NormalizedMatch> => {
      const clients = getApiClients()
      const payload = (await runApiCall(
        () => clients.matches.metadata({ matchId: numericId }, { signal: upstreamSignal }),
        { notFoundMessage: 'Матч с таким ID не найден или ещё не проиндексирован в Deadlock API.' },
      )) as MatchMetadataPayload

      const info = payload.match_info
      if (!info || !Array.isArray(info.players) || info.players.length === 0) {
        throw new DeadlockClientError(404, 'Метаданные матча не содержат списка игроков.')
      }

      const accountIds = info.players.map(p => p.account_id).filter(id => id > 0)
      const [
        { map: profileMap, failed: steamLookupFailed },
        { map: currentRankMap, failed: rankLookupFailed },
      ] = await Promise.all([
        fetchSteamProfilesSafe(accountIds, upstreamSignal),
        fetchPlayerRanksSafe(accountIds, upstreamSignal),
      ])
      const customStatNames = buildCustomStatNameMap(info.custom_user_stats)
      const players = info.players.map((p, index) =>
        normalizeMatchPlayer(p, index, profileMap, currentRankMap, customStatNames),
      )

      const averageBadge = resolveMatchAverageBadge(info, players)
      const teamAverageBadges = resolveTeamAverageBadges(info, players)
      const { objectives, unlockedSlotsByTeam, walkerUnlockTimesByTeam } = normalizeObjectivesAndFlexSlots(info.objectives)
      const midBoss = normalizeMidBossEvents(info.mid_boss)
      const durationS = info.duration_s ?? 1800
      const deathTimesBySlot = new Map(
        players.map(p => [
          p.playerSlot,
          (p.deathDetails ?? []).map(d => d.gameTimeS),
        ]),
      )
      const matchPaths = normalizeMatchPaths(info.match_paths, deathTimesBySlot, durationS)

      const normalized: NormalizedMatch = {
        matchId: info.match_id || numericId,
        durationS,
        startTime: info.start_time ?? 0,
        winningTeam: info.winning_team === 1
          ? 1
          : 0,
        gameMode: info.game_mode ?? 1,
        matchMode: info.match_mode ?? 1,
        averageBadge,
        teamAverageBadges,
        unlockedSlotsByTeam,
        walkerUnlockTimesByTeam,
        objectives: objectives.length > 0
          ? objectives
          : undefined,
        midBoss: midBoss.length > 0
          ? midBoss
          : undefined,
        matchPaths,
        players,
        damageMatrix: normalizeDamageMatrix(info.damage_matrix),
      }

      const ttlMs = steamLookupFailed || rankLookupFailed
        ? PARTIAL_MATCH_TTL_MS
        : MATCH_TTL_MS
      matchCache.set(cacheKey, normalized, ttlMs)
      return normalized
    },
    signal,
  )
}
