import type {
  AbilityMaxFirstEntry,
  DeadlockCatalog,
  NormalizedMatch,
  PerformanceCurvePoint,
} from '../../shared/types/deadlock'
import { describe, expect, it } from 'vitest'
import { buildMatchCoachingReport } from '../../shared/analyzer/coaching'
import { DEFAULT_HERO_COST_BONUSES } from '../../shared/analyzer/investments'
import { buildThreatProfile } from '../../shared/analyzer/threat-profile'

function createCoachingCatalog(): DeadlockCatalog {
  return {
    heroes: {
      3: {
        id: 3,
        className: 'hero_hornet',
        name: 'Vindicta',
        heroType: 'marksman',
        cardImage: '',
        smallImage: '',
        verticalImage: '',
        backgroundImage: '',
        nameSvg: null,
        accentColor: null,
        costBonuses: DEFAULT_HERO_COST_BONUSES,
      },
      1: {
        id: 1,
        className: 'hero_inferno',
        name: 'Infernus',
        heroType: 'mystic',
        cardImage: '',
        smallImage: '',
        verticalImage: '',
        backgroundImage: '',
        nameSvg: null,
        accentColor: null,
        costBonuses: DEFAULT_HERO_COST_BONUSES,
      },
    },
    items: {},
    ranks: {},
    abilities: {
      101: {
        id: 101,
        className: 'ab_stake',
        name: 'Stake',
        heroId: 3,
        abilityType: 'signature',
        image: '',
      },
      102: {
        id: 102,
        className: 'ab_flight',
        name: 'Flight',
        heroId: 3,
        abilityType: 'signature',
        image: '',
      },
      103: {
        id: 103,
        className: 'ab_crow',
        name: 'Crow Familiar',
        heroId: 3,
        abilityType: 'signature',
        image: '',
      },
      104: {
        id: 104,
        className: 'ab_snipe',
        name: 'Assassinate',
        heroId: 3,
        abilityType: 'ultimate',
        image: '',
      },
    },
    lanes: {
      1: { index: 1, name: 'Желтая', cssClass: 'yellow' },
    },
    permanentBuffs: {
      spirit_permanent_pickup_lv2: {
        className: 'spirit_permanent_pickup_lv2',
        name: '+3 Spirit',
        buffTypeName: 'Spirit Power',
        unit: null,
      },
    },
    map: {
      radius: 10752,
      midImage: 'https://example.com/mid.png',
      frameImage: 'https://example.com/frame.png',
    },
  }
}

function createRichMatch(): NormalizedMatch {
  return {
    matchId: 2026,
    durationS: 1800,
    startTime: 1797000000,
    winningTeam: 1,
    gameMode: 1,
    matchMode: 1,
    averageBadge: 85,
    players: [
      {
        accountId: 42,
        personaName: 'PlayerOne',
        avatarUrl: null,
        playerSlot: 1,
        team: 0,
        heroId: 3,
        kills: 5,
        deaths: 8,
        assists: 7,
        netWorth: 28000,
        lastHits: 120,
        denies: 4,
        assignedLane: 1,
        level: 22,
        rankBadge: 85,
        items: [],
        abilityOrder: [
          { abilityId: 101, gameTimeS: 10, level: 1 },
          { abilityId: 102, gameTimeS: 60, level: 1 },
          { abilityId: 103, gameTimeS: 130, level: 1 },
          { abilityId: 104, gameTimeS: 280, level: 1 },
          { abilityId: 101, gameTimeS: 500, level: 4 }, // Maxed Stake first (suboptimal in mock meta)
        ],
        statSnapshots: [
          {
            timeStampS: 540,
            netWorth: 7200,
            level: 9,
            kills: 0,
            deaths: 2,
            assists: 1,
            creepKills: 34,
            neutralKills: 2,
            possibleCreeps: 72,
            denies: 2,
            playerDamage: 5000,
            playerDamageTaken: 6500,
            creepDamage: 9000,
            neutralDamage: 1200,
            bossDamage: 500,
            playerHealing: 800,
            selfHealing: 800,
            teammateHealing: 0,
            healPrevented: 0,
            healLost: 0,
            damageMitigated: 600,
            damageAbsorbed: 0,
            playerBarriering: 0,
            maxHealth: 1100,
            shotsHit: 120,
            shotsMissed: 180,
            heroBulletsHit: 40,
            heroBulletsHitCrit: 8,
            goldLaneCreep: 4200,
            goldLaneCreepOrbs: 1800,
            goldNeutralCreep: 400,
            goldPlayer: 300,
            goldAssists: 200,
            goldBoss: 0,
            goldTreasure: 0,
            goldBreakable: 300,
            goldDenied: 200,
            goldDeathLoss: 300,
            goldTeamBonus: 0,
          },
          {
            timeStampS: 1800,
            netWorth: 28000,
            level: 22,
            kills: 5,
            deaths: 8,
            assists: 7,
            creepKills: 120,
            neutralKills: 22,
            possibleCreeps: 210,
            denies: 4,
            playerDamage: 29000,
            playerDamageTaken: 41000,
            creepDamage: 28000,
            neutralDamage: 12000,
            bossDamage: 6000,
            playerHealing: 3200,
            selfHealing: 3200,
            teammateHealing: 0,
            healPrevented: 0,
            healLost: 0,
            damageMitigated: 3000,
            damageAbsorbed: 0,
            playerBarriering: 0,
            maxHealth: 2200,
            shotsHit: 540,
            shotsMissed: 660,
            heroBulletsHit: 210,
            heroBulletsHitCrit: 52,
            goldLaneCreep: 12000,
            goldLaneCreepOrbs: 4800,
            goldNeutralCreep: 3800,
            goldPlayer: 2900,
            goldAssists: 1600,
            goldBoss: 1900,
            goldTreasure: 500,
            goldBreakable: 500,
            goldDenied: 400,
            goldDeathLoss: 1100,
            goldTeamBonus: 0,
          },
        ],
        deathDetails: [
          {
            gameTimeS: 260,
            timeToKillS: 2.1,
            killerSlot: 7,
            deathDurationS: 20,
            deathPos: { x: 1000, y: 2000, z: 0 },
            killerPos: null,
          },
          {
            gameTimeS: 480,
            timeToKillS: 3.0,
            killerSlot: 7,
            deathDurationS: 26,
            deathPos: { x: 1200, y: 2400, z: 0 },
            killerPos: null,
          },
          {
            gameTimeS: 1100,
            timeToKillS: 2.4,
            killerSlot: 7,
            deathDurationS: 44,
            deathPos: { x: -3000, y: 500, z: 0 },
            killerPos: null,
          },
          {
            gameTimeS: 1520,
            timeToKillS: 1.9,
            killerSlot: 7,
            deathDurationS: 55,
            deathPos: { x: 0, y: -4000, z: 0 },
            killerPos: null,
          },
        ],
        buffs: [
          {
            type: 'spirit_permanent_pickup_lv2',
            count: 2,
            isPermanent: true,
            totalStatValue: 6,
            firstPickupTimeS: 700,
          },
        ],
        customStats: {
          unspentGoldMinutes: 90300, // 90300 soul-min / 30 min = 3010 avg unspent souls in pocket
          unspentApMinutes: 42, // 42 AP-min / 30 min = 1.4 avg unspent AP (normal)
          parrySuccess: 2,
          parryMiss: 3,
          heroHitRatePct: 45,
          headshotRatePct: 24.8,
        },
        totals: {
          playerDamage: 29000,
          playerDamageTaken: 41000,
          playerHealing: 3200,
          selfHealing: 3200,
          teammateHealing: 0,
          healPrevented: 0,
          damageMitigated: 3000,
          weaponPower: 140,
          techPower: 90,
          bulletKills: 4,
          abilityKills: 1,
          meleeKills: 0,
        },
      },
      {
        accountId: 99,
        personaName: 'EnemyLaner',
        avatarUrl: null,
        playerSlot: 7,
        team: 1,
        heroId: 1,
        kills: 12,
        deaths: 2,
        assists: 8,
        netWorth: 44000,
        lastHits: 190,
        denies: 11,
        assignedLane: 1,
        level: 26,
        rankBadge: 86,
        items: [],
        customStats: {
          unspentGoldMinutes: 51000, // 1700 avg souls in pocket (normal Ascendant lobby baseline)
          unspentApMinutes: 36,
          parrySuccess: 3,
          parryMiss: 2,
          heroHitRatePct: 35,
          headshotRatePct: 18,
        },
        statSnapshots: [
          {
            timeStampS: 540,
            netWorth: 9100,
            level: 10,
            kills: 2,
            deaths: 0,
            assists: 1,
            creepKills: 56,
            neutralKills: 4,
            possibleCreeps: 72,
            denies: 7,
            playerDamage: 9000,
            playerDamageTaken: 4000,
            creepDamage: 12000,
            neutralDamage: 2500,
            bossDamage: 1500,
            playerHealing: 2000,
            selfHealing: 2000,
            teammateHealing: 0,
            healPrevented: 0,
            healLost: 0,
            damageMitigated: 800,
            damageAbsorbed: 0,
            playerBarriering: 0,
            maxHealth: 1200,
            shotsHit: 180,
            shotsMissed: 120,
            heroBulletsHit: 80,
            heroBulletsHitCrit: 18,
            goldLaneCreep: 5500,
            goldLaneCreepOrbs: 2200,
            goldNeutralCreep: 600,
            goldPlayer: 800,
            goldAssists: 0,
            goldBoss: 0,
            goldTreasure: 0,
            goldBreakable: 0,
            goldDenied: 600,
            goldDeathLoss: 0,
            goldTeamBonus: 0,
          },
        ],
        totals: {
          playerDamage: 52000,
          playerDamageTaken: 30000,
          playerHealing: 14000,
          selfHealing: 14000,
          teammateHealing: 0,
          healPrevented: 0,
          damageMitigated: 6000,
          weaponPower: 220,
          techPower: 160,
          bulletKills: 8,
          abilityKills: 4,
          meleeKills: 0,
        },
      },
    ],
    damageMatrix: [],
  }
}

describe('buildMatchCoachingReport', () => {
  it('produces 5-dimensional scores, minimap death points, ability max-first ranking, and Top-3 concrete actions', () => {
    const match = createRichMatch()
    const catalog = createCoachingCatalog()
    const target = match.players[0]!
    const threat = buildThreatProfile(match, target, catalog)

    const performanceCurve: PerformanceCurvePoint[] = [
      {
        gameTimeS: 540,
        netWorthAvg: 8800,
        netWorthStd: 1400,
        creepKillsAvg: 50,
        neutralKillsAvg: 5,
        deniesAvg: 5,
        playerDamageAvg: 7000,
        bossDamageAvg: 1200,
        deathsAvg: 1.1,
        goldLaneCreepAvg: 5200,
        goldNeutralCreepAvg: 900,
        goldBreakableAvg: 600,
        goldBossAvg: 500,
        permanentBuffsAvg: 3,
        samples: 2000,
      },
      {
        gameTimeS: 1800,
        netWorthAvg: 37000,
        netWorthStd: 6000,
        creepKillsAvg: 160,
        neutralKillsAvg: 40,
        deniesAvg: 9,
        playerDamageAvg: 38000,
        bossDamageAvg: 11000,
        deathsAvg: 4.5,
        goldLaneCreepAvg: 15000,
        goldNeutralCreepAvg: 6500,
        goldBreakableAvg: 2400,
        goldBossAvg: 3500,
        permanentBuffsAvg: 11,
        samples: 2000,
      },
    ]

    const abilityMaxFirstStats: AbilityMaxFirstEntry[] = [
      {
        abilityId: 101,
        wins: 470,
        losses: 530,
        matches: 1000,
        players: 800,
      }, // 47.0% WR (player choice)
      {
        abilityId: 104,
        wins: 1076,
        losses: 924,
        matches: 2000,
        players: 1600,
      }, // 53.8% WR (meta best)
    ]

    const report = buildMatchCoachingReport({
      match,
      targetPlayer: target,
      catalog,
      threatProfile: threat,
      insights: [],
      buildAlignmentScore: 76,
      performanceCurve,
      abilityMaxFirstStats,
    })

    expect(report.usedPerformanceCurve).toBe(true)
    expect(report.usedAbilityStats).toBe(true)
    expect(report.topActions.length).toBe(3)
    expect(report.laning.verdict).toBe('lost')
    expect(report.laning.laneDiffAt9m).toBe(-1900)
    expect(report.laning.csEfficiencyPct).toBe(47)
    expect(report.economy.avgUnspentSouls).toBe(3010)
    expect(report.economy.lobbyAvgUnspentSouls).toBe(2355)
    expect(report.abilities.avgUnspentAp).toBe(1.4)
    expect(report.economy.permanentBuffsCount).toBe(2)
    expect(report.economy.curveComparison.length).toBe(2)
    expect(report.abilities.maxedFirstAbilityId).toBe(101)
    expect(report.abilities.metaBestMaxFirst?.abilityId).toBe(104)
    expect(report.positioning.burstDeaths).toBe(4)
    expect(report.positioning.deathPoints.length).toBe(4)
    for (const pt of report.positioning.deathPoints) {
      expect(pt.xNorm).toBeGreaterThanOrEqual(0.04)
      expect(pt.xNorm).toBeLessThanOrEqual(0.96)
      expect(pt.yNorm).toBeGreaterThanOrEqual(0.04)
      expect(pt.yNorm).toBeLessThanOrEqual(0.96)
    }
    expect(report.scores.overall).toBeGreaterThanOrEqual(15)
    expect(report.scores.overall).toBeLessThanOrEqual(100)
  })

  it('handles sparse/legacy matches without statSnapshots, deathDetails, or curves gracefully', () => {
    const match = createRichMatch()
    match.players[0]!.statSnapshots = undefined
    match.players[0]!.deathDetails = undefined
    match.players[0]!.abilityOrder = undefined
    match.players[0]!.buffs = undefined
    match.players[0]!.customStats = undefined
    match.players[0]!.deaths = 2
    const catalog = createCoachingCatalog()
    const target = match.players[0]!
    const threat = buildThreatProfile(match, target, catalog)

    const report = buildMatchCoachingReport({
      match,
      targetPlayer: target,
      catalog,
      threatProfile: threat,
      insights: [],
      buildAlignmentScore: 88,
    })

    expect(report.usedPerformanceCurve).toBe(false)
    expect(report.usedAbilityStats).toBe(false)
    expect(report.topActions.length).toBeGreaterThanOrEqual(1)
    expect(report.positioning.deathPoints).toEqual([])
  })

  it('does not flag unspent-gold action for normal pocket saving around lobby baseline', () => {
    const match = createRichMatch()
    const catalog = createCoachingCatalog()
    // Target is the enemy laner who held 51000 soul-min over 30 min = 1700 avg souls in pocket
    const normalPlayer = match.players[1]!
    const threat = buildThreatProfile(match, normalPlayer, catalog)

    const report = buildMatchCoachingReport({
      match,
      targetPlayer: normalPlayer,
      catalog,
      threatProfile: threat,
      insights: [],
      buildAlignmentScore: 86,
    })

    expect(report.economy.avgUnspentSouls).toBe(1700)
    expect(report.abilities.avgUnspentAp).toBe(1.2)
    expect(report.topActions.some(a => a.id === 'action-unspent-gold')).toBe(false)
  })

  it('interpolates absolute-time performance curves accurately on short and long matches', () => {
    const catalog = createCoachingCatalog()
    const absoluteCurve: PerformanceCurvePoint[] = [
      {
        gameTimeS: 540,
        netWorthAvg: 8400,
        netWorthStd: 1200,
        creepKillsAvg: 48,
        neutralKillsAvg: 4,
        deniesAvg: 5,
        playerDamageAvg: 6500,
        bossDamageAvg: 1000,
        deathsAvg: 1.0,
        goldLaneCreepAvg: 5000,
        goldNeutralCreepAvg: 800,
        goldBreakableAvg: 500,
        goldBossAvg: 400,
        permanentBuffsAvg: 2,
        samples: 1500,
      },
      {
        gameTimeS: 1080,
        netWorthAvg: 19800,
        netWorthStd: 3000,
        creepKillsAvg: 95,
        neutralKillsAvg: 18,
        deniesAvg: 7,
        playerDamageAvg: 18000,
        bossDamageAvg: 4500,
        deathsAvg: 2.5,
        goldLaneCreepAvg: 9000,
        goldNeutralCreepAvg: 3000,
        goldBreakableAvg: 1200,
        goldBossAvg: 1500,
        permanentBuffsAvg: 5,
        samples: 1200,
      },
      {
        gameTimeS: 2700,
        netWorthAvg: 54000,
        netWorthStd: 7000,
        creepKillsAvg: 220,
        neutralKillsAvg: 65,
        deniesAvg: 11,
        playerDamageAvg: 58000,
        bossDamageAvg: 18000,
        deathsAvg: 6.4,
        goldLaneCreepAvg: 19000,
        goldNeutralCreepAvg: 11000,
        goldBreakableAvg: 3500,
        goldBossAvg: 6000,
        permanentBuffsAvg: 15,
        samples: 400,
      },
      {
        gameTimeS: 4200,
        netWorthAvg: 120000,
        netWorthStd: 500,
        creepKillsAvg: 400,
        neutralKillsAvg: 120,
        deniesAvg: 15,
        playerDamageAvg: 120000,
        bossDamageAvg: 35000,
        deathsAvg: 14,
        goldLaneCreepAvg: 30000,
        goldNeutralCreepAvg: 20000,
        goldBreakableAvg: 5000,
        goldBossAvg: 10000,
        permanentBuffsAvg: 20,
        samples: 2, // noisy low-sample tail should be ignored
      },
    ]

    const shortMatch = createRichMatch()
    shortMatch.durationS = 1080 // 18 min
    shortMatch.players[0]!.netWorth = 19800
    const shortTarget = shortMatch.players[0]!
    const shortReport = buildMatchCoachingReport({
      match: shortMatch,
      targetPlayer: shortTarget,
      catalog,
      threatProfile: buildThreatProfile(shortMatch, shortTarget, catalog),
      insights: [],
      buildAlignmentScore: 80,
      performanceCurve: absoluteCurve,
    })

    // 19800 / 18m = 1100 souls/min; 9:00 benchmark stays at 540s (8400), not shifted to 50% of avg match
    expect(shortReport.laning.benchNetWorthAt9m).toBe(8400)
    expect(shortReport.economy.benchSoulsPerMin).toBe(1100)
    expect(shortReport.economy.netWorthZScore).toBe(0)
    expect(shortReport.positioning.benchDeaths).toBe(2.5)

    const longMatch = createRichMatch()
    longMatch.durationS = 2700 // 45 min
    longMatch.players[0]!.netWorth = 54000
    const longTarget = longMatch.players[0]!
    const longReport = buildMatchCoachingReport({
      match: longMatch,
      targetPlayer: longTarget,
      catalog,
      threatProfile: buildThreatProfile(longMatch, longTarget, catalog),
      insights: [],
      buildAlignmentScore: 80,
      performanceCurve: absoluteCurve,
    })

    // 54000 / 45m = 1200 souls/min; positioning benchDeaths interpolates at 2700s (6.4)
    expect(longReport.laning.benchNetWorthAt9m).toBe(8400)
    expect(longReport.economy.benchSoulsPerMin).toBe(1200)
    expect(longReport.economy.netWorthZScore).toBe(0)
    expect(longReport.positioning.benchDeaths).toBe(6.4)
  })
})
