import { describe, expect, it } from 'vitest'
import {
  computePatchAwareMinTimestamp,
  normalizeDamageMatrix,
  normalizeObjectivesAndFlexSlots,
  normalizePlayerItemsAndAbilities,
  parseLatestBigPatchTimestamp,
  sliceDamageMatrixSeries,
} from '../../shared/analyzer/match-normalizer'

describe('patch-aware analytics timestamp window', () => {
  it('parses latest big patch date independent of array sort order', () => {
    const desc = ['2026-09-29T20:25:11Z', '2026-05-22T21:51:02Z']
    const asc = ['2026-05-22T21:51:02Z', '2026-09-29T20:25:11Z']
    const expected = Math.floor(Date.parse('2026-09-29T20:25:11Z') / 1000)

    expect(parseLatestBigPatchTimestamp(desc)).toBe(expected)
    expect(parseLatestBigPatchTimestamp(asc)).toBe(expected)
    expect(parseLatestBigPatchTimestamp([])).toBeNull()
  })

  it('uses UTC-midnight patch day when patch is 3..30 days old, and falls back to 30d when fresh or stale', () => {
    const nowMs = Date.parse('2026-10-10T15:30:00Z')
    const nowDayStartS = Math.floor(nowMs / 86_400_000) * 86_400
    const thirtyDaysAgoS = nowDayStartS - 30 * 86_400

    // 10 days old -> quantized to patch day UTC midnight
    const patch10d = Math.floor(Date.parse('2026-09-30T18:00:00Z') / 1000)
    const patch10dMidnight = Math.floor(Date.parse('2026-09-30T00:00:00Z') / 1000)
    expect(computePatchAwareMinTimestamp(patch10d, { nowMs })).toBe(patch10dMidnight)

    // 1 day old -> too fresh (< 3 days), falls back to 30d
    const patch1d = Math.floor(Date.parse('2026-10-09T12:00:00Z') / 1000)
    expect(computePatchAwareMinTimestamp(patch1d, { nowMs })).toBe(thirtyDaysAgoS)

    // 45 days old -> older than 30d window, uses 30d
    const patch45d = Math.floor(Date.parse('2026-08-26T12:00:00Z') / 1000)
    expect(computePatchAwareMinTimestamp(patch45d, { nowMs })).toBe(thirtyDaysAgoS)
  })
})

describe('sliceDamageMatrixSeries (right-aligned phase slicing)', () => {
  it('aligns shorter cumulative series from the right of sample_time_s and conserves total damage', () => {
    const sampleTimes = [
      180,
      360,
      540,
      720,
      900,
      1080,
      1260,
      1440,
      1620,
      1820,
    ]

    // Full 10-point series
    const full = sliceDamageMatrixSeries([
      100,
      300,
      600,
      900,
      1200,
      1500,
      1900,
      2200,
      2500,
      3000,
    ], sampleTimes)
    expect(full.laneValue).toBe(600) // at t=540
    expect(full.midValue).toBe(900) // at t=1080 (<=1200) -> 1500 - 600
    expect(full.lateValue).toBe(1500) // 3000 - 1500
    expect(full.laneValue! + full.midValue! + full.lateValue!).toBe(full.finalValue)

    // Short 4-point series starting at t=1260 (right-aligned!) -> zero lane and zero mid
    const lateOnly = sliceDamageMatrixSeries([200, 500, 900, 1400], sampleTimes)
    expect(lateOnly.laneValue).toBe(0)
    expect(lateOnly.midValue).toBe(0)
    expect(lateOnly.lateValue).toBe(1400)
    expect(lateOnly.finalValue).toBe(1400)
  })

  it('strips modifier_citadel_in_fountain from stat_type 5 while keeping stat_type 0..7', () => {
    const normalized = normalizeDamageMatrix({
      sample_time_s: [180, 540, 1200, 1800],
      source_details: {
        stat_type: [0, 3, 5, 5],
        source_name: [
          'Bullet',
          'Bullet',
          'modifier_citadel_in_fountain',
          'upgrade_endurance',
        ],
      },
      damage_dealers: [
        {
          dealer_player_slot: 7,
          damage_sources: [
            {
              source_details_index: 0,
              damage_to_players: [
                {
                  target_player_slot: 1,
                  damage: [500, 1200, 3000, 5000],
                },
              ],
            },
            {
              source_details_index: 1,
              damage_to_players: [
                {
                  target_player_slot: 1,
                  damage: [100, 300, 1000, 2000],
                },
              ],
            },
            {
              source_details_index: 2,
              damage_to_players: [
                {
                  target_player_slot: 7,
                  damage: [4000, 9000],
                },
              ],
            },
            {
              source_details_index: 3,
              damage_to_players: [
                {
                  target_player_slot: 7,
                  damage: [300, 800, 1400],
                },
              ],
            },
          ],
        },
      ],
    })

    const sources = normalized[0]!.sources
    expect(sources.map(s => `${s.statType}:${s.sourceName}`)).toEqual([
      '0:Bullet',
      '3:Bullet',
      '5:upgrade_endurance',
    ])
    expect(sources[0]!.targets[0]!.laneValue).toBe(1200)
  })
})

describe('normalizeObjectivesAndFlexSlots (3-lane Walker rules)', () => {
  it('unlocks Flex Slots strictly from enemy Walkers (ids 5..8), never Guardians or Core (id 0)', () => {
    // Team 1 lost Core (0) + 3 Guardians (1, 3, 4) + 1 Walker (5); Team 0 lost 3 Walkers (5, 7, 8)
    const { unlockedSlotsByTeam, walkerUnlockTimesByTeam } = normalizeObjectivesAndFlexSlots([
      { team: 1, team_objective_id: 0, destroyed_time_s: 1800 },
      { team: 1, team_objective_id: 1, destroyed_time_s: 400 },
      { team: 1, team_objective_id: 3, destroyed_time_s: 500 },
      { team: 1, team_objective_id: 4, destroyed_time_s: 600 },
      { team: 1, team_objective_id: 5, destroyed_time_s: 900 },
      { team: 0, team_objective_id: 5, destroyed_time_s: 700 },
      { team: 0, team_objective_id: 7, destroyed_time_s: 1100 },
      { team: 0, team_objective_id: 8, destroyed_time_s: 1400 },
    ])

    // Team 0 destroyed only 1 enemy Walker -> 9 + 1 = 10 slots (NOT inflated by Guardians!)
    expect(unlockedSlotsByTeam?.[0]).toBe(10)
    expect(walkerUnlockTimesByTeam?.[0]).toEqual([900])

    // Team 1 destroyed all 3 enemy Walkers -> 9 + 3 = 12 slots
    expect(unlockedSlotsByTeam?.[1]).toBe(12)
    expect(walkerUnlockTimesByTeam?.[1]).toEqual([700, 1100, 1400])
  })
})

describe('normalizePlayerItemsAndAbilities', () => {
  it('decodes ability upgrade levels from upgrade_info bitmask and distinguishes upgraded vs sold items', () => {
    const { items, abilityOrder } = normalizePlayerItemsAndAbilities([
      {
        item_id: 1001,
        game_time_s: 15,
        upgrade_id: 0,
        upgrade_info: 1 << 16,
        flags: 0,
        sold_time_s: 0,
      },
      {
        item_id: 1001,
        game_time_s: 120,
        upgrade_id: 207534,
        upgrade_info: 3 << 16,
        flags: 0,
        sold_time_s: 0,
      },
      {
        item_id: 1001,
        game_time_s: 260,
        upgrade_id: 550799,
        upgrade_info: 7 << 16,
        flags: 0,
        sold_time_s: 0,
      },
      {
        item_id: 1001,
        game_time_s: 520,
        upgrade_id: 990123,
        upgrade_info: 15 << 16,
        flags: 0,
        sold_time_s: 0,
      },
      // Upgraded shop item (flags=1, sold_time_s > 0)
      {
        item_id: 500,
        game_time_s: 100,
        upgrade_id: 1,
        upgrade_info: 65536,
        flags: 1,
        sold_time_s: 320,
      },
      // Sold shop item for refund (flags=0, sold_time_s > 0)
      {
        item_id: 501,
        game_time_s: 140,
        upgrade_id: 1,
        upgrade_info: 65536,
        flags: 0,
        sold_time_s: 900,
      },
    ])

    expect(abilityOrder).toEqual([
      { abilityId: 1001, gameTimeS: 15, level: 1 },
      { abilityId: 1001, gameTimeS: 120, level: 2 },
      { abilityId: 1001, gameTimeS: 260, level: 3 },
      { abilityId: 1001, gameTimeS: 520, level: 4 },
    ])

    const upgradedItem = items.find(i => i.itemId === 500)
    const soldItem = items.find(i => i.itemId === 501)
    expect(upgradedItem?.isUpgraded).toBe(true)
    expect(soldItem?.isUpgraded).toBe(false)
  })
})
