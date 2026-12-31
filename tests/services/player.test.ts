import type { DeadlockCatalog, HeroRoleBenchmark } from '../../shared/types/deadlock'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mockSteam = vi.fn()
const mockSteamSearch = vi.fn()
const mockRank = vi.fn()
const mockMatchHistory = vi.fn()
const mockPlayerHeroStats = vi.fn()
const mockMateStats = vi.fn()
const mockFetchDeadlockCatalog = vi.fn()
const mockFetchHeroRoleBenchmarks = vi.fn()

vi.mock('../../app/services/deadlock/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../app/services/deadlock/api')>()
  return {
    ...actual,
    getApiClients: () => ({
      steam: {
        steam: mockSteam,
        steamSearch: mockSteamSearch,
      },
      players: {
        rank: mockRank,
        matchHistory: mockMatchHistory,
        playerHeroStats: mockPlayerHeroStats,
        mateStats: mockMateStats,
      },
    }),
  }
})

vi.mock('../../app/services/deadlock/catalog', () => ({
  fetchDeadlockCatalog: mockFetchDeadlockCatalog,
}))

vi.mock('../../app/services/deadlock/analytics', () => ({
  fetchHeroRoleBenchmarks: mockFetchHeroRoleBenchmarks,
}))

const { loadPlayerProfile, searchPlayers } = await import('../../app/services/deadlock/player')

const MOCK_CATALOG: DeadlockCatalog = {
  heroes: {
    1: {
      id: 1,
      className: 'hero_inferno',
      name: 'Infernus',
      heroType: 'marksman',
      cardImage: '/game-assets/heroes/hero_inferno-card.webp',
      smallImage: '/game-assets/heroes/hero_inferno-small.webp',
      verticalImage: '',
      backgroundImage: '',
      nameSvg: null,
      accentColor: '#d9871e',
      costBonuses: { weapon: [], vitality: [], spirit: [] },
    },
  },
  items: {},
  ranks: {
    7: {
      tier: 7,
      name: 'Archon',
      color: '#888',
      images: {},
    },
  },
  abilities: {},
  abilitiesByClass: {},
  permanentBuffs: {},
  lanes: {},
  map: null,
  latestBigPatchTs: 1_700_000_000,
}

const MOCK_BENCHMARKS: Record<number, HeroRoleBenchmark> = {
  1: {
    heroId: 1,
    matches: 500,
    avgDurationS: 1800,
    netWorthPerMin: { avg: 1000, std: 150 },
    playerDamagePerMin: { avg: 900, std: 180 },
    bossDamagePerMin: { avg: 250, std: 90 },
    deathsPerMin: { avg: 0.25, std: 0.08 },
    damagePerSoul: { avg: 0.9, std: 0.18 },
    mitigatedPerMin: null,
    teammateHealingPerMin: null,
    healPreventedPerMin: null,
  },
}

function makeHistoryEntry(matchId: number, gameMode = 1) {
  return {
    match_id: matchId,
    hero_id: 1,
    start_time: 1_700_000_000 + matchId,
    match_duration_s: 1800,
    game_mode: gameMode,
    match_mode: 4,
    match_result: 0,
    player_team: 0,
    player_match_outcome: 1,
    player_kills: 8,
    player_deaths: 3,
    player_assists: 9,
    net_worth: 34000,
    last_hits: 110,
    denies: 8,
  }
}

describe('player service (searchPlayers & loadPlayerProfile)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-31T10:00:00Z'))
    mockFetchDeadlockCatalog.mockResolvedValue(MOCK_CATALOG)
    mockFetchHeroRoleBenchmarks.mockResolvedValue(MOCK_BENCHMARKS)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('passes gameMode: "normal" to recent performance playerHeroStats to isolate Street Brawl', async () => {
    const accountId = 900001
    mockSteam.mockResolvedValue({
      data: [
        {
          account_id: accountId,
          personaname: 'TestPlayer',
          avatarmedium: 'https://avatars.steamstatic.com/test.jpg',
          profileurl: 'https://steamcommunity.com/id/testplayer/',
          matches_played_last_30d: 12,
        },
      ],
    })
    mockRank.mockResolvedValue({
      data: { badge: 73, last_match: null },
    })
    mockMatchHistory.mockResolvedValue({
      data: [
        makeHistoryEntry(5004, 4), // Street Brawl
        makeHistoryEntry(5003, 1),
        makeHistoryEntry(5002, 1),
        makeHistoryEntry(5001, 1),
      ],
    })
    mockPlayerHeroStats.mockResolvedValue({
      data: [
        {
          hero_id: 1,
          matches_played: 3,
          wins: 3,
          kills: 24,
          deaths: 9,
          assists: 27,
          last_played: 1_700_005_003,
          networth_per_min: 1150,
          damage_per_min: 1050,
          damage_per_soul: 1.0,
          obj_damage_per_min: 310,
          deaths_per_min: 0.17,
        },
      ],
    })
    mockMateStats.mockResolvedValue({ data: [] })

    const profile = await loadPlayerProfile(accountId)

    expect(profile.hadPartialFailure).toBe(false)
    expect(profile.recentPerformance?.usedBenchmarks).toBe(true)

    // One call for all-time hero stats, one call for 20-game performance with gameMode: 'normal'
    const scopedCall = mockPlayerHeroStats.mock.calls.find(
      ([args]) => args && typeof args.minMatchId === 'number',
    )
    expect(scopedCall).toBeDefined()
    expect(scopedCall![0]).toMatchObject({
      accountIds: [accountId],
      minMatchId: 5001,
      gameMode: 'normal',
    })
  })

  it('marks hadPartialFailure and uses short 90s TTL when mateStats or recent performance fails', async () => {
    const accountId = 900002
    mockSteam.mockResolvedValue({
      data: [
        {
          account_id: accountId,
          personaname: 'PartialPlayer',
        },
      ],
    })
    mockRank.mockResolvedValue({
      data: { badge: 71, last_match: null },
    })
    mockMatchHistory.mockResolvedValue({
      data: [
        makeHistoryEntry(6003, 1),
        makeHistoryEntry(6002, 1),
        makeHistoryEntry(6001, 1),
      ],
    })
    mockPlayerHeroStats.mockResolvedValue({ data: [] })
    mockMateStats.mockRejectedValueOnce({
      response: { status: 503 },
    })

    const first = await loadPlayerProfile(accountId)
    expect(first.hadPartialFailure).toBe(true)
    expect(first.teammates).toEqual([])

    // Still cached within 90s partial TTL
    vi.advanceTimersByTime(60_000)
    await loadPlayerProfile(accountId)
    expect(mockMatchHistory).toHaveBeenCalledTimes(1)

    // Expired after 90s partial TTL -> refetches and recovers
    vi.advanceTimersByTime(31_000)
    mockMateStats.mockResolvedValue({ data: [] })
    const second = await loadPlayerProfile(accountId)
    expect(mockMatchHistory).toHaveBeenCalledTimes(2)
    expect(second.hadPartialFailure).toBe(false)
  })

  it('does not poison searchCache when Steam lookup fails transiently for direct SteamID64', async () => {
    const steam64 = '76561197961165731' // accountId = 900003
    mockSteam.mockRejectedValueOnce({
      response: { status: 503 },
    })

    const first = await searchPlayers(steam64)
    expect(first).toHaveLength(1)
    expect(first[0]!.personaName).toBe('Игрок #900003')

    // Next attempt should NOT return the cached fallback; it should retry and get real profile
    mockSteam.mockResolvedValueOnce({
      data: [
        {
          account_id: 900003,
          personaname: 'RecoveredUser',
          avatarmedium: 'https://avatars.steamstatic.com/ok.jpg',
        },
      ],
    })

    const second = await searchPlayers(steam64)
    expect(mockSteam).toHaveBeenCalledTimes(2)
    expect(second[0]!.personaName).toBe('RecoveredUser')
  })

  it('throws when both Steam ID lookup and text search fail for numeric_candidate', async () => {
    mockSteam.mockRejectedValueOnce({
      response: { status: 429 },
    })
    mockSteamSearch.mockRejectedValueOnce({
      response: { status: 429 },
    })

    await expect(searchPlayers('123456')).rejects.toMatchObject({
      name: 'DeadlockClientError',
      statusCode: 429,
    })
  })
})
