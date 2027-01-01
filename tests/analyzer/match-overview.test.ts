import type {
  CatalogHero,
  DeadlockCatalog,
  MatchPlayer,
  MatchPlayerStatSnapshot,
  NormalizedMatch,
} from '../../shared/types/deadlock'
import { describe, expect, it } from 'vitest'
import {
  buildMatchOverview,
  buildMatchTimeline,
  computeFlexSlotDeficitMinutes,
  samplePlayerNetWorthAtTime,
} from '../../shared/analyzer/match-overview'

function makeSnap(timeStampS: number, netWorth: number, overrides: Partial<MatchPlayerStatSnapshot> = {}): MatchPlayerStatSnapshot {
  return {
    timeStampS,
    netWorth,
    level: 10,
    kills: 2,
    deaths: 2,
    assists: 4,
    creepKills: 50,
    neutralKills: 10,
    possibleCreeps: 65,
    denies: 4,
    playerDamage: 14000,
    playerDamageTaken: 14000,
    creepDamage: 9000,
    neutralDamage: 4000,
    bossDamage: 3000,
    playerHealing: 5000,
    selfHealing: 3500,
    teammateHealing: 1500,
    healPrevented: 600,
    healLost: 0,
    damageMitigated: 3500,
    damageAbsorbed: 500,
    playerBarriering: 500,
    maxHealth: 2200,
    shotsHit: 200,
    shotsMissed: 200,
    heroBulletsHit: 120,
    heroBulletsHitCrit: 20,
    goldLaneCreep: 9000,
    goldLaneCreepOrbs: 2500,
    goldNeutralCreep: 3500,
    goldPlayer: 2500,
    goldAssists: 1000,
    goldPlayerIncludesAssists: true,
    goldBoss: 1200,
    goldTreasure: 800,
    goldBreakable: 800,
    goldDenied: 400,
    goldDeathLoss: 400,
    goldTeamBonus: 300,
    ...overrides,
  }
}

function makeCatalog(): DeadlockCatalog {
  const heroes: Record<number, CatalogHero> = {}
  for (let i = 1; i <= 12; i++) {
    heroes[i] = {
      id: i,
      className: `hero_${i}`,
      name: `Hero ${i}`,
      heroType: 'marksman',
      cardImage: '',
      smallImage: '',
      verticalImage: '',
      backgroundImage: '',
      nameSvg: null,
      accentColor: null,
      costBonuses: { weapon: [], vitality: [], spirit: [] },
    }
  }
  return {
    heroes,
    items: {},
    ranks: {},
    lanes: {
      1: { index: 1, name: 'Yellow', cssClass: 'yellow' },
      4: { index: 4, name: 'Blue', cssClass: 'blue' },
      6: { index: 6, name: 'Green', cssClass: 'green' },
    },
  }
}

function makePlayer(slot: number, team: 0 | 1, lane: number, nwSeries: Array<[number, number]>): MatchPlayer {
  const finalNw = nwSeries.at(-1)?.[1] ?? 30000
  return {
    accountId: 2000 + slot,
    personaName: `Player ${slot}`,
    avatarUrl: null,
    playerSlot: slot,
    team,
    heroId: slot,
    kills: 5,
    deaths: 4,
    assists: 6,
    netWorth: finalNw,
    lastHits: 110,
    denies: 5,
    assignedLane: lane,
    level: 19,
    rankBadge: 71,
    items: [],
    statSnapshots: nwSeries.map(([t, nw]) => makeSnap(t, nw)),
    deathDetails: [],
    buffs: [
      {
        type: 'statue',
        count: 3,
        isPermanent: true,
        totalStatValue: 6,
      },
    ],
    totals: {
      playerDamage: 24000,
      playerDamageTaken: 24000,
      playerHealing: 6000,
      selfHealing: 4500,
      teammateHealing: 1500,
      healPrevented: 1000,
      damageMitigated: 4000,
      bossDamage: 5000,
      weaponPower: 40,
      techPower: 30,
      bulletKills: 3,
      abilityKills: 2,
      meleeKills: 0,
    },
  }
}

describe('timeline carry-forward & flex slot deficit', () => {
  it('carries forward last netWorth when a leaver stops producing snapshots', () => {
    const snaps = [
      makeSnap(0, 0),
      makeSnap(300, 4500),
      makeSnap(600, 9000),
    ]
    // At 1200s (10 minutes after final snapshot), should stay at 9000 instead of dropping to 0
    expect(samplePlayerNetWorthAtTime(snaps, 1200, 9000, 1800)).toBe(9000)

    const match: NormalizedMatch = {
      matchId: 5001,
      durationS: 1800,
      startTime: 1735000000,
      winningTeam: 0,
      gameMode: 1,
      matchMode: 4,
      averageBadge: 71,
      players: [
        makePlayer(1, 0, 1, [
          [0, 0],
          [600, 9000],
          [1800, 30000],
        ]),
        makePlayer(2, 1, 1, [
          [0, 0],
          [600, 9000],
        ]), // abandoned at 10m with 9000
      ],
      damageMatrix: [],
    }
    const timeline = buildMatchTimeline(match)
    const min15 = timeline.find(p => p.minute === 15)!
    expect(min15.team1NetWorth).toBe(9000)
  })

  it('integrates exact minutes of Flex-slot deficit from Walker destruction times', () => {
    const match: NormalizedMatch = {
      matchId: 5002,
      durationS: 1800,
      startTime: 1735000000,
      winningTeam: 0,
      gameMode: 1,
      matchMode: 4,
      averageBadge: 71,
      objectives: [
        // Team 0 destroys Team 1's Walker at 10m (600s) -> Team 0 has 10 slots vs 9
        {
          team: 1,
          objectiveId: 5,
          kind: 'walker',
          lane: 1,
          destroyedTimeS: 600,
          firstDamageTimeS: 540,
          playerDamage: 5000,
          creepDamage: 1000,
        },
        // Team 1 destroys Team 0's Walker at 20m (1200s) -> back to 10 vs 10
        {
          team: 0,
          objectiveId: 5,
          kind: 'walker',
          lane: 1,
          destroyedTimeS: 1200,
          firstDamageTimeS: 1140,
          playerDamage: 5000,
          creepDamage: 1000,
        },
      ],
      players: [],
      damageMatrix: [],
    }
    const [deficit0, deficit1] = computeFlexSlotDeficitMinutes(match)
    expect(deficit0).toBe(0)
    expect(deficit1).toBe(10)
  })
})

describe('buildMatchOverview', () => {
  it('identifies comeback scenario, turning point, Rejuvenator steal, and Mid-Boss deaths', () => {
    const lanes = [1, 1, 4, 4, 6, 6]
    const players: MatchPlayer[] = []
    for (let i = 0; i < 6; i++) {
      // Team 0 trails at 10m and 15m (-6000 total), then surges between 18m and 22m (+18000 swing)
      players.push(makePlayer(i + 1, 0, lanes[i]!, [
        [0, 0],
        [540, 7500],
        [900, 12000],
        [1080, 15000],
        [1320, 24000],
        [1800, 34000],
      ]))
      const enemy = makePlayer(i + 7, 1, lanes[i]!, [
        [0, 0],
        [540, 8800],
        [900, 13200],
        [1080, 16200],
        [1320, 19500],
        [1800, 27000],
      ])
      if (i < 2) {
        enemy.deathDetails = [
          {
            gameTimeS: 1190,
            timeToKillS: 4,
            killerSlot: 1,
            deathDurationS: 50,
            deathPos: { x: 0, y: 0, z: 0 },
          },
        ]
      }
      players.push(enemy)
    }

    const match: NormalizedMatch = {
      matchId: 6001,
      durationS: 1800,
      startTime: 1735000000,
      winningTeam: 0,
      gameMode: 1,
      matchMode: 4,
      averageBadge: 71,
      unlockedSlotsByTeam: [12, 10],
      objectives: [
        {
          team: 1,
          objectiveId: 5,
          kind: 'walker',
          lane: 1,
          destroyedTimeS: 1200,
          firstDamageTimeS: 1150,
          playerDamage: 6000,
          creepDamage: 1000,
        },
        {
          team: 1,
          objectiveId: 7,
          kind: 'walker',
          lane: 3,
          destroyedTimeS: 1260,
          firstDamageTimeS: 1220,
          playerDamage: 6000,
          creepDamage: 1000,
        },
      ],
      midBoss: [
        // Team 1 killed Mid-Boss at 1220s, but Team 0 stole Rejuvenator!
        { teamKilled: 1, teamClaimed: 0, destroyedTimeS: 1220 },
      ],
      players,
      damageMatrix: [],
    }

    const overview = buildMatchOverview({
      match,
      catalog: makeCatalog(),
    })
    expect(overview.scenario).toBe('comeback')
    expect(overview.peakLeadTeam1).toBeGreaterThanOrEqual(5000)
    expect(overview.turningPoint).not.toBeNull()
    expect(overview.turningPoint!.swingSouls).toBeGreaterThan(10000)
    expect(overview.events.some(e => e.kind === 'rejuvenator_steal')).toBe(true)
    expect(overview.teams[0].midBossSteals).toBe(1)
    expect(overview.teams[1].flexSlotDeficitMin).toBe(10)
    expect(overview.lanes).toHaveLength(3)
    expect(overview.rootCausesByTeam[1].some(c => c.category === 'mid_boss' || c.category === 'objectives')).toBe(true)

    // Winner (Team 0) lost laning but won via comeback -> must show positive comeback driver, NEVER laning-deficit
    const winnerFactors = overview.rootCausesByTeam[0]
    expect(winnerFactors.length).toBeGreaterThan(0)
    expect(winnerFactors.some(c => c.id === 'laning-deficit' || c.title.includes('Проигранная'))).toBe(false)
    expect(winnerFactors.some(c => c.id === 'comeback-turning-point' && c.metricLabel.startsWith('+'))).toBe(true)
    expect(winnerFactors.some(c => c.category === 'mid_boss' || c.category === 'objectives')).toBe(true)

    // Loser (Team 1) threw a +5k+ lead -> must show unconverted-lead instead of a mirrored turning-point copy
    const loserFactors = overview.rootCausesByTeam[1]
    expect(loserFactors.some(c => c.id === 'unconverted-lead')).toBe(true)
    expect(loserFactors.some(c => c.id === 'turning-point')).toBe(false)
  })

  it('produces positive combat, economy, and objective win factors for comeback winner without leaking deficits', () => {
    const players: MatchPlayer[] = []
    const lanes = [1, 1, 3, 3, 4, 4]
    for (let i = 0; i < 6; i++) {
      // Team 0 loses laning (-4800 total at 9m), then dominates economy, objectives, Hard CC, and tavern time
      const winner = makePlayer(i + 1, 0, lanes[i]!, [
        [0, 0],
        [540, 7200],
        [900, 14000],
        [1200, 26000],
        [1800, 42000],
      ])
      winner.totals.bossDamage = 9000
      winner.statSnapshots![winner.statSnapshots!.length - 1]!.goldLaneCreep = 18000
      winner.deathDetails = [
        {
          gameTimeS: 600,
          timeToKillS: 5,
          killerSlot: 7,
          deathDurationS: 25,
          deathPos: { x: 0, y: 0, z: 0 },
        },
      ]
      players.push(winner)

      const loser = makePlayer(i + 7, 1, lanes[i]!, [
        [0, 0],
        [540, 8000],
        [900, 13000],
        [1200, 19000],
        [1800, 32000],
      ])
      loser.totals.bossDamage = 3000
      loser.statSnapshots![loser.statSnapshots!.length - 1]!.goldLaneCreep = 12000
      loser.deathDetails = [
        {
          gameTimeS: 1250,
          timeToKillS: 3,
          killerSlot: 1,
          deathDurationS: 60,
          deathPos: { x: 0, y: 0, z: 0 },
        },
        {
          gameTimeS: 1500,
          timeToKillS: 3,
          killerSlot: 1,
          deathDurationS: 65,
          deathPos: { x: 0, y: 0, z: 0 },
        },
      ]
      players.push(loser)
    }

    const match: NormalizedMatch = {
      matchId: 6003,
      durationS: 1800,
      startTime: 1735000000,
      winningTeam: 0,
      gameMode: 1,
      matchMode: 4,
      averageBadge: 71,
      unlockedSlotsByTeam: [12, 9],
      objectives: [
        {
          team: 1,
          objectiveId: 5,
          kind: 'walker',
          lane: 1,
          destroyedTimeS: 1000,
          firstDamageTimeS: 960,
          playerDamage: 8000,
          creepDamage: 1000,
        },
        {
          team: 1,
          objectiveId: 7,
          kind: 'walker',
          lane: 3,
          destroyedTimeS: 1100,
          firstDamageTimeS: 1050,
          playerDamage: 8000,
          creepDamage: 1000,
        },
      ],
      midBoss: [
        { teamKilled: 0, teamClaimed: 0, destroyedTimeS: 1300 },
        { teamKilled: 0, teamClaimed: 0, destroyedTimeS: 1650 },
      ],
      players,
      damageMatrix: [
        {
          dealerSlot: 1,
          sources: [
            {
              sourceName: 'Citadel_Graph_CrowdControl_Stun',
              statType: 0,
              targets: [
                { targetSlot: 7, finalValue: 80 },
              ],
            },
          ],
        },
      ],
    }

    const overview = buildMatchOverview({
      match,
      catalog: makeCatalog(),
    })

    const winFactors = overview.rootCausesByTeam[0]
    expect(winFactors.length).toBeGreaterThanOrEqual(3)
    expect(winFactors.some(c => c.id === 'laning-deficit' || c.title.includes('Проигранная'))).toBe(false)
    expect(winFactors.some(c => c.category === 'mid_boss' && c.metricLabel.startsWith('2:0'))).toBe(true)
    expect(winFactors.some(c => c.category === 'objectives' || c.category === 'economy' || c.category === 'combat')).toBe(true)

    // Loser (Team 1) retains deficit causes
    const loseFactors = overview.rootCausesByTeam[1]
    expect(loseFactors.some(c => c.id === 'mid-boss')).toBe(true)
    expect(loseFactors.some(c => c.id === 'laning-deficit')).toBe(false)
  })

  it('cleanly omits lanes, Flex-slots, and structure events in Street Brawl', () => {
    const match: NormalizedMatch = {
      matchId: 6002,
      durationS: 900,
      startTime: 1735000000,
      winningTeam: 1,
      gameMode: 4,
      matchMode: 1,
      averageBadge: 61,
      players: [
        makePlayer(1, 0, 0, [
          [0, 0],
          [900, 14000],
        ]),
        makePlayer(2, 0, 0, [
          [0, 0],
          [900, 13500],
        ]),
        makePlayer(3, 0, 0, [
          [0, 0],
          [900, 13000],
        ]),
        makePlayer(7, 1, 0, [
          [0, 0],
          [900, 16000],
        ]),
        makePlayer(8, 1, 0, [
          [0, 0],
          [900, 15500],
        ]),
        makePlayer(9, 1, 0, [
          [0, 0],
          [900, 15000],
        ]),
      ],
      damageMatrix: [],
    }

    const overview = buildMatchOverview({
      match,
      catalog: makeCatalog(),
    })
    expect(overview.isBrawlMode).toBe(true)
    expect(overview.lanes).toEqual([])
    expect(overview.events).toEqual([])
    expect(overview.rootCausesByTeam[0].every(c => c.category !== 'laning' && c.category !== 'objectives' && c.category !== 'mid_boss')).toBe(true)
    expect(overview.rootCausesByTeam[1].every(c => c.category !== 'laning' && c.category !== 'objectives' && c.category !== 'mid_boss')).toBe(true)
  })

  it('produces asymmetric non-mirrored causes for leaver, anti-heal counter-play, and death gold leaks', () => {
    const players: MatchPlayer[] = []
    const lanes = [1, 1, 3, 3, 4, 4]
    for (let i = 0; i < 6; i++) {
      const winner = makePlayer(i + 1, 0, lanes[i]!, [
        [0, 0],
        [540, 7500],
        [1200, 21000],
        [1800, 34000],
      ])
      // Winner actively countered enemy sustain with anti-heal and dealt high damage per soul
      winner.totals.playerDamage = 36000
      winner.totals.playerHealing = 3000
      winner.totals.healPrevented = 3600
      winner.statSnapshots![winner.statSnapshots!.length - 1]!.goldDeathLoss = 300
      players.push(winner)

      const loser = makePlayer(i + 7, 1, lanes[i]!, [
        [0, 0],
        [540, 7400],
        [1200, 19500],
        [1800, 30000],
      ])
      // Loser relied on heavy healing that got countered, plus bled unsecured souls on deaths
      loser.totals.playerDamage = 24000
      loser.totals.playerHealing = 7500
      loser.totals.healPrevented = 500
      loser.statSnapshots![loser.statSnapshots!.length - 1]!.goldDeathLoss = 1600
      if (i === 5)
        loser.abandonMatchTimeS = 780
      players.push(loser)
    }

    const match: NormalizedMatch = {
      matchId: 6004,
      durationS: 1800,
      startTime: 1735000000,
      winningTeam: 0,
      gameMode: 1,
      matchMode: 4,
      averageBadge: 71,
      unlockedSlotsByTeam: [10, 9],
      objectives: [],
      midBoss: [],
      players,
      damageMatrix: [],
    }

    const overview = buildMatchOverview({
      match,
      catalog: makeCatalog(),
    })

    const winnerIds = overview.rootCausesByTeam[0].map(c => c.id)
    const loserIds = overview.rootCausesByTeam[1].map(c => c.id)

    // Winner-specific drivers: anti-heal counter-play & combat efficiency (not mirrored on loser)
    expect(winnerIds).toContain('anti-heal-counterplay-win')
    expect(winnerIds.some(id => id === 'combat-efficiency-win' || id === 'combat-carry-engine')).toBe(true)
    expect(winnerIds).not.toContain('roster-leaver')
    expect(winnerIds).not.toContain('economy-lead-deathLoss')

    // Loser-specific bottlenecks: 5v6 leaver & death gold leak (not mirrored on winner)
    expect(loserIds).toContain('roster-leaver')
    expect(loserIds).toContain('economy-leak-deathLoss')
    expect(loserIds).not.toContain('anti-heal-deficit')
    expect(loserIds).not.toContain('anti-heal-counterplay-win')
  })

  it('prevents non-comeback mirroring of turning_point and separates winner farm/CC drivers from loser tavern/objective failures', () => {
    const players: MatchPlayer[] = []
    const lanes = [1, 1, 3, 3, 4, 4]
    for (let i = 0; i < 6; i++) {
      // Team 1 (winner) stays near-even in laning, spikes at 25-30m, farms neutrals heavily, lands more Hard CC
      const winner = makePlayer(i + 7, 1, lanes[i]!, [
        [0, 0],
        [540, 8000],
        [1500, 30000],
        [1800, 46000],
      ])
      winner.statSnapshots![winner.statSnapshots!.length - 1]!.goldNeutralCreep = 14000
      winner.deathDetails = [
        {
          gameTimeS: 1300,
          timeToKillS: 5,
          killerSlot: 1,
          deathDurationS: 45,
          deathPos: { x: 0, y: 0, z: 0 },
        },
        {
          gameTimeS: 1550,
          timeToKillS: 5,
          killerSlot: 1,
          deathDurationS: 50,
          deathPos: { x: 0, y: 0, z: 0 },
        },
      ]
      players.push(winner)

      // Team 0 (loser) has massive late deaths and tavern time, normal neutrals
      const loser = makePlayer(i + 1, 0, lanes[i]!, [
        [0, 0],
        [540, 7700],
        [1500, 29000],
        [1800, 39000],
      ])
      loser.statSnapshots![loser.statSnapshots!.length - 1]!.goldNeutralCreep = 11500
      loser.deathDetails = [
        {
          gameTimeS: 1250,
          timeToKillS: 3,
          killerSlot: 7,
          deathDurationS: 60,
          deathPos: { x: 0, y: 0, z: 0 },
        },
        {
          gameTimeS: 1450,
          timeToKillS: 3,
          killerSlot: 7,
          deathDurationS: 65,
          deathPos: { x: 0, y: 0, z: 0 },
        },
        {
          gameTimeS: 1620,
          timeToKillS: 3,
          killerSlot: 7,
          deathDurationS: 70,
          deathPos: { x: 0, y: 0, z: 0 },
        },
      ]
      players.push(loser)
    }

    const match: NormalizedMatch = {
      matchId: 6005,
      durationS: 1800,
      startTime: 1735000000,
      winningTeam: 1,
      gameMode: 1,
      matchMode: 4,
      averageBadge: 71,
      unlockedSlotsByTeam: [12, 12],
      objectives: [],
      midBoss: [
        { teamKilled: 1, teamClaimed: 1, destroyedTimeS: 1600 },
      ],
      players,
      damageMatrix: [
        {
          dealerSlot: 7,
          sources: [
            {
              sourceName: 'Citadel_Graph_CrowdControl_Stun',
              statType: 6,
              targets: [
                { targetSlot: 1, finalValue: 65000 },
              ],
            },
          ],
        },
      ],
    }

    const overview = buildMatchOverview({
      match,
      catalog: makeCatalog(),
    })

    const winnerIds = overview.rootCausesByTeam[1].map(c => c.id)
    const loserIds = overview.rootCausesByTeam[0].map(c => c.id)

    // Winner gets turning-point-win, economy-lead-neutrals, hard-cc-lead; does NOT mirror tavern-time-win
    expect(winnerIds).toContain('turning-point-win')
    expect(winnerIds).toContain('economy-lead-neutrals')
    expect(winnerIds).toContain('hard-cc-lead')
    expect(winnerIds).not.toContain('tavern-time-win')

    // Loser gets tavern-time and mid-boss; does NOT mirror turning-point verbatim
    expect(loserIds).toContain('tavern-time')
    expect(loserIds).toContain('mid-boss')
    expect(loserIds).not.toContain('turning-point')
  })

  it('does not emit malformed tavern-time cause when only deathsBeforeEnemyMidBoss is elevated', () => {
    const players: MatchPlayer[] = []
    const lanes = [1, 1, 3, 3, 4, 4]
    for (let i = 0; i < 6; i++) {
      const winner = makePlayer(i + 1, 0, lanes[i]!, [
        [0, 0],
        [540, 8000],
        [1200, 22000],
        [1800, 36000],
      ])
      // Winner actually spent MORE time in tavern and had MORE late deaths
      winner.deathDetails = [
        {
          gameTimeS: 1260,
          timeToKillS: 4,
          killerSlot: 7,
          deathDurationS: 50,
          deathPos: { x: 0, y: 0, z: 0 },
        },
        {
          gameTimeS: 1500,
          timeToKillS: 4,
          killerSlot: 7,
          deathDurationS: 50,
          deathPos: { x: 0, y: 0, z: 0 },
        },
      ]
      players.push(winner)

      const loser = makePlayer(i + 7, 1, lanes[i]!, [
        [0, 0],
        [540, 8000],
        [1200, 21000],
        [1800, 32000],
      ])
      // Only 2 deaths right before enemy Mid-Boss at 1190s (before 20:00), less total dead time than winner
      if (i < 2) {
        loser.deathDetails = [
          {
            gameTimeS: 1170,
            timeToKillS: 3,
            killerSlot: 1,
            deathDurationS: 40,
            deathPos: { x: 0, y: 0, z: 0 },
          },
        ]
      }
      players.push(loser)
    }

    const match: NormalizedMatch = {
      matchId: 6006,
      durationS: 1800,
      startTime: 1735000000,
      winningTeam: 0,
      gameMode: 1,
      matchMode: 4,
      averageBadge: 71,
      unlockedSlotsByTeam: [10, 10],
      objectives: [],
      midBoss: [
        { teamKilled: 0, teamClaimed: 0, destroyedTimeS: 1190 },
      ],
      players,
      damageMatrix: [],
    }

    const overview = buildMatchOverview({
      match,
      catalog: makeCatalog(),
    })

    const loserCauses = overview.rootCausesByTeam[1]
    expect(loserCauses.some(c => c.id === 'mid-boss')).toBe(true)
    expect(loserCauses.some(c => c.id === 'tavern-time')).toBe(false)
  })
})
