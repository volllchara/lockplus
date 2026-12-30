import type {
  AbilityMaxFirstEntry,
  BuffAnalyticsSummary,
  DeadlockCatalog,
  ImbuedAbilityStatEntry,
  NormalizedMatch,
  PerformanceCurvePoint,
  PlayerHeroBaseline,
} from '../../shared/types/deadlock'
import { describe, expect, it } from 'vitest'
import { buildMatchCoachingReport, computeItemChurn, overlapsEnemyMidBossKill } from '../../shared/analyzer/coaching'
import { estimateMetricPercentile } from '../../shared/analyzer/coaching-combat'
import { resolveObjectiveLaneForAssignedLane } from '../../shared/analyzer/coaching-laning'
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
          },
          {
            gameTimeS: 480,
            timeToKillS: 3.0,
            killerSlot: 7,
            deathDurationS: 26,
            deathPos: { x: 1200, y: 2400, z: 0 },
          },
          {
            gameTimeS: 1100,
            timeToKillS: 2.4,
            killerSlot: 7,
            deathDurationS: 44,
            deathPos: { x: -3000, y: 500, z: 0 },
          },
          {
            gameTimeS: 1520,
            timeToKillS: 1.9,
            killerSlot: 7,
            deathDurationS: 55,
            deathPos: { x: 0, y: -4000, z: 0 },
          },
        ],
        buffs: [
          {
            type: 'spirit_permanent_pickup_lv2',
            count: 2,
            isPermanent: true,
            totalStatValue: 6,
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
    // Lobby median now excludes targetPlayer -> equals enemy laner's 1700
    expect(report.economy.lobbyAvgUnspentSouls).toBe(1700)
    expect(report.scores.combat).toBeGreaterThanOrEqual(15)
    expect(report.scores.combat).toBeLessThanOrEqual(100)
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

  it('guards 2v2 laning gold, objective blowout, Mid Boss death timing, Imbue audit, corrupted item churn, Street Brawl, and personal habits', () => {
    const match = createRichMatch()
    const catalog = createCoachingCatalog()
    catalog.items = {
      500: {
        id: 500,
        className: 'upgrade_improved_burst',
        name: 'Improved Burst',
        slotType: 'spirit',
        tier: 3,
        cost: 3200,
        isActive: false,
        shopable: true,
        image: '',
        shopImage: '',
        summary: '',
        componentClasses: [],
      },
      501: {
        id: 501,
        className: 'upgrade_some_t3',
        name: 'Corrupted T3',
        slotType: 'weapon',
        tier: 3,
        cost: 3200,
        isActive: false,
        shopable: true,
        image: '',
        shopImage: '',
        summary: '',
        componentClasses: [],
      },
    }

    const target = match.players[0]!
    // Player has low individual CS% (47%), but healthy wave gold (6000 vs 6000 bench) -> must NOT fire lane-gold warning
    // Also has Improved Burst imbued on ability 101 (47% WR) vs 104 (55% WR), and corrupted item swap on 501
    target.items = [
      {
        itemId: 500,
        gameTimeS: 700,
        soldTimeS: 0,
        imbuedAbilityId: 101,
      },
      {
        itemId: 501,
        gameTimeS: 800,
        soldTimeS: 1400,
        isUpgraded: false,
        isCorrupted: false,
      },
      {
        itemId: 501,
        gameTimeS: 1400,
        soldTimeS: 0,
        isUpgraded: false,
        isCorrupted: true,
      },
    ]
    // Enemy killed Mid Boss while player was dead (death at 1520s, duration 55s -> dead until 1575s)
    match.midBoss = [
      { teamKilled: 1, teamClaimed: 1, destroyedTimeS: 1550 },
    ]
    // Blowout team boss damage = 6000 (< 12000 threshold -> must NOT fire action-objective-damage)
    match.objectives = [
      {
        team: 0,
        objectiveId: 1,
        kind: 'guardian',
        lane: 1,
        destroyedTimeS: 500,
        firstDamageTimeS: 300,
        playerDamage: 2000,
        creepDamage: 1000,
      },
      {
        team: 0,
        objectiveId: 3,
        kind: 'guardian',
        lane: 3,
        destroyedTimeS: 0,
        firstDamageTimeS: 0,
        playerDamage: 0,
        creepDamage: 0,
      },
      {
        team: 0,
        objectiveId: 4,
        kind: 'guardian',
        lane: 4,
        destroyedTimeS: 0,
        firstDamageTimeS: 0,
        playerDamage: 0,
        creepDamage: 0,
      },
    ]

    // Verify assigned_lane 1, 4, 6 -> objective lane 1, 3, 4 mapping
    expect(resolveObjectiveLaneForAssignedLane(match, 1)).toBe(1)
    expect(resolveObjectiveLaneForAssignedLane(match, 4)).toBe(3)
    expect(resolveObjectiveLaneForAssignedLane(match, 6)).toBe(4)

    const curve: PerformanceCurvePoint[] = [
      {
        gameTimeS: 540,
        netWorthAvg: 7200,
        netWorthStd: 1000,
        creepKillsAvg: 34,
        neutralKillsAvg: 2,
        deniesAvg: 2,
        playerDamageAvg: 5000,
        bossDamageAvg: 500,
        deathsAvg: 1.0,
        goldLaneCreepAvg: 4200,
        goldLaneCreepOrbsAvg: 1800,
        goldNeutralCreepAvg: 400,
        goldBreakableAvg: 300,
        goldBossAvg: 0,
        permanentBuffsAvg: 3,
        samples: 500,
      },
      {
        gameTimeS: 1800,
        netWorthAvg: 38000,
        netWorthStd: 5000,
        creepKillsAvg: 150,
        neutralKillsAvg: 35,
        deniesAvg: 8,
        playerDamageAvg: 30000,
        bossDamageAvg: 15000,
        deathsAvg: 4.0,
        goldLaneCreepAvg: 13000,
        goldLaneCreepOrbsAvg: 5000,
        goldNeutralCreepAvg: 7500,
        goldBreakableAvg: 2000,
        goldBossAvg: 3000,
        permanentBuffsAvg: 14, // Biased curve average
        samples: 500,
      },
    ]

    const buffAnalytics: BuffAnalyticsSummary = {
      avgPermanentBuffs: 6.5, // Unbiased buffStats average
      avgTempBuffs: 2.0,
      avgFirstPermanentBuffTimeS: 600,
      matches: 1000,
    }

    const imbuedAbilityStats: ImbuedAbilityStatEntry[] = [
      {
        itemId: 500,
        abilityId: 101,
        wins: 94,
        losses: 106,
        matches: 200,
      }, // 47% WR
      {
        itemId: 500,
        abilityId: 104,
        wins: 220,
        losses: 180,
        matches: 400,
      }, // 55% WR
    ]

    const playerBaseline: PlayerHeroBaseline = {
      matchesPlayed: 24,
      wins: 12,
      winRatePct: 50,
      avgNetworthPerMin: 940, // Consistently below 1267/min rank bench -> recurring
      avgDeathsPerMin: 0.22,
      avgObjDamagePerMin: 300,
      avgDamagePerMin: 1000,
      avgDamagePerSoul: 1.0,
      avgAccuracyPct: 44,
      avgCritRatePct: 22,
      avgPermanentBuffsPerMin: 0.25,
      mvpRatePct: 18,
    }

    const report = buildMatchCoachingReport({
      match,
      targetPlayer: target,
      catalog,
      threatProfile: buildThreatProfile(match, target, catalog),
      insights: [],
      buildAlignmentScore: 82,
      performanceCurve: curve,
      imbuedAbilityStats,
      buffAnalytics,
      playerBaseline,
    })

    // Corrupted swap must NOT count as item churn
    expect(report.economy.itemChurnSoldCount).toBe(0)
    expect(report.economy.itemChurnLostSouls).toBe(0)
    // Unbiased buffStats (6.5) replaces biased curve (14)
    expect(report.economy.benchPermanentBuffs).toBe(6.5)
    // `goldPlayer` (2900) without double-counting `goldAssists` (1600)
    expect(report.economy.goldSources.killsAndAssists).toBe(2900)
    // Imbue audit detected
    expect(report.abilities.imbueAudits?.[0]?.bestAbilityId).toBe(104)
    // Mid Boss death detected
    expect(report.positioning.deathsBeforeEnemyMidBoss).toBe(1)
    expect(report.topActions.some(a => a.id === 'action-midboss-death')).toBe(true)
    // Blowout guard prevents objective damage action when team boss damage < 12k
    expect(report.topActions.some(a => a.id === 'action-objective-damage')).toBe(false)
    // Personal habit badge applied on farm pace
    const farmAction = report.topActions.find(a => a.id === 'action-farm-pace')
    expect(farmAction?.habitContext?.kind).toBe('recurring')

    // Street Brawl mode disables laning/statue/midboss actions
    const brawlMatch: NormalizedMatch = { ...match, gameMode: 4 }
    const brawlReport = buildMatchCoachingReport({
      match: brawlMatch,
      targetPlayer: target,
      catalog,
      threatProfile: buildThreatProfile(brawlMatch, target, catalog),
      insights: [],
      buildAlignmentScore: 82,
      performanceCurve: curve,
      buffAnalytics,
    })
    expect(brawlReport.isBrawlMode).toBe(true)
    expect(brawlReport.topActions.some(a => a.dimension === 'laning')).toBe(false)
    expect(brawlReport.topActions.some(a => a.id === 'action-midboss-death')).toBe(false)
    expect(brawlReport.topActions.some(a => a.id === 'action-permanent-buffs')).toBe(false)
  })

  it('keeps percentile monotonicity when p10 <= 1 on percent scale and bounds partial anchors', () => {
    // Percent-scale anchors with small p10 = 0.8% (must NOT be scaled to 80%)
    const pctBench = {
      avg: 12,
      std: null,
      p10: 0.8,
      p25: 4,
      p50: 10,
      p75: 18,
      p90: 26,
    }
    expect(estimateMetricPercentile(50, pctBench, true)).toBe(95)
    expect(estimateMetricPercentile(10, pctBench, true)).toBe(50)

    // Partial anchors stopping at p50 must NOT jump to 95 at the median
    const partialBench = {
      avg: 25,
      std: null,
      p10: 15,
      p25: 22,
      p50: 30,
      p75: null,
      p90: null,
    }
    expect(estimateMetricPercentile(30, partialBench, true)).toBe(55)
    expect(estimateMetricPercentile(Number.NaN, pctBench, true)).toBeNull()
  })

  it('tracks enemy lane-swap consistently, rounds clipped deadTimeS, and rejects noisy imbue swaps', () => {
    const match = createRichMatch()
    const catalog = createCoachingCatalog()
    catalog.items = {
      500: {
        id: 500,
        className: 'upgrade_improved_burst',
        name: 'Improved Burst',
        slotType: 'spirit',
        tier: 3,
        cost: 3200,
        isActive: false,
        shopable: true,
        image: '',
        shopImage: '',
        summary: '',
        componentClasses: [],
      },
    }

    // Realistic 2v2 lane swap: enemy 7 (assigned lane 1, 9100 NW) swaps to lane 4,
    // enemy 8 (assigned lane 1, 6800 NW) stays in lane 1,
    // and enemy 9 (assigned lane 4, 6200 NW) swaps into lane 1 against target (slot 1, 7200 NW) + ally 2.
    const stayingEnemy = {
      ...match.players[1]!,
      accountId: 100,
      personaName: 'StayingEnemy',
      playerSlot: 8,
      assignedLane: 1,
      statSnapshots: [
        {
          ...match.players[1]!.statSnapshots![0]!,
          netWorth: 6800,
        },
      ],
    }
    const swappedEnemy = {
      ...match.players[1]!,
      accountId: 101,
      personaName: 'SwappedEnemy',
      playerSlot: 9,
      assignedLane: 4,
      statSnapshots: [
        {
          ...match.players[1]!.statSnapshots![0]!,
          netWorth: 6200,
        },
      ],
    }
    match.players.push(
      stayingEnemy,
      swappedEnemy,
      {
        ...match.players[0]!,
        accountId: 43,
        personaName: 'AllyLane1',
        playerSlot: 2,
        assignedLane: 1,
      },
      {
        ...match.players[0]!,
        accountId: 44,
        personaName: 'AllyLane4',
        playerSlot: 3,
        assignedLane: 4,
      },
    )
    match.damageMatrix = [
      {
        dealerSlot: 1,
        sources: [
          {
            sourceName: 'Bullet',
            statType: 0,
            targets: [
              { targetSlot: 8, finalValue: 4500, laneValue: 4500 },
              { targetSlot: 9, finalValue: 1800, laneValue: 1800 },
            ],
          },
        ],
      },
      {
        dealerSlot: 9,
        sources: [
          {
            sourceName: 'Bullet',
            statType: 0,
            targets: [
              { targetSlot: 1, finalValue: 2200, laneValue: 2200 },
              { targetSlot: 2, finalValue: 3400, laneValue: 3400 },
            ],
          },
        ],
      },
      {
        dealerSlot: 7,
        sources: [
          {
            sourceName: 'Bullet',
            statType: 0,
            targets: [
              { targetSlot: 3, finalValue: 4500, laneValue: 4500 },
            ],
          },
        ],
      },
    ]

    const target = match.players[0]!
    // Fractional post-match clipped death duration must produce an integer totalDeadTimeS
    target.deathDetails = [
      {
        gameTimeS: 1791.4,
        timeToKillS: 2.5,
        killerSlot: 8,
        deathDurationS: 50,
        deathPos: { x: 0, y: 0, z: 0 },
      },
    ]
    target.items = [
      {
        itemId: 500,
        gameTimeS: 700,
        soldTimeS: 0,
        imbuedAbilityId: 101,
      },
    ]

    // Tiny difference on small samples -> two-proportion z-test rejects the swap
    const noisyImbueStats: ImbuedAbilityStatEntry[] = [
      {
        itemId: 500,
        abilityId: 101,
        wins: 50,
        losses: 50,
        matches: 100,
      }, // 50%
      {
        itemId: 500,
        abilityId: 104,
        wins: 54,
        losses: 46,
        matches: 100,
      }, // 54% (z ~ 0.57 < 1.65)
    ]

    const report = buildMatchCoachingReport({
      match,
      targetPlayer: target,
      catalog,
      threatProfile: buildThreatProfile(match, target, catalog),
      insights: [],
      buildAlignmentScore: 80,
      imbuedAbilityStats: noisyImbueStats,
    })

    // Target 7200 vs effective-lane enemies median(6800, 6200) = 6500 => +700 (not -1900 vs swapped-out enemy 7)
    expect(report.laning.laneDiffAt9m).toBe(700)
    expect(report.positioning.totalDeadTimeS).toBe(9)
    expect(Number.isInteger(report.positioning.totalDeadTimeS)).toBe(true)
    expect(report.abilities.imbueAudits ?? []).toEqual([])
  })

  it('ignores 10s shop undo in item churn, ignores pit-contest & ally-steal Mid Boss deaths, and extracts 4-skill unlock order with T1-before-Ult', () => {
    const match = createRichMatch()
    const catalog = createCoachingCatalog()
    catalog.items = {
      501: {
        id: 501,
        className: 'upgrade_bullet_armor',
        name: 'Bullet Armor',
        slotType: 'vitality',
        tier: 2,
        cost: 1600,
        isActive: false,
        shopable: true,
        image: '',
        shopImage: '',
        summary: '',
        componentClasses: [],
      },
      502: {
        id: 502,
        className: 'upgrade_sprint_boots',
        name: 'Sprint Boots',
        slotType: 'vitality',
        tier: 1,
        cost: 800,
        isActive: false,
        shopable: true,
        image: '',
        shopImage: '',
        summary: '',
        componentClasses: [],
      },
    }

    const target = match.players[0]!
    // 1) Accidental buy & immediate undo (6s) -> 0 churn! 2) Real T2 sell later -> counted & named
    target.items = [
      {
        itemId: 502,
        gameTimeS: 200,
        soldTimeS: 206,
        isUpgraded: false,
      },
      {
        itemId: 501,
        gameTimeS: 400,
        soldTimeS: 1200,
        isUpgraded: false,
      },
    ]
    const churn = computeItemChurn(target, catalog, match.durationS, 12)
    expect(churn.soldCount).toBe(1)
    expect(churn.lostSouls).toBe(800)
    expect(churn.soldItemNames).toEqual(['Bullet Armor'])

    // Mid Boss: enemy killed at 1500s, enemy claimed -> dying inside pit (0.5, 0.5) 8s before kill is pit-contest (NOT blamed)
    match.midBoss = [
      { teamKilled: 1, teamClaimed: 1, destroyedTimeS: 1500 },
    ]
    expect(overlapsEnemyMidBossKill(1492, 45, match, 0, { xNorm: 0.5, yNorm: 0.5 })).toBe(false)
    // Dying far away in sidelane 35s before enemy Mid Boss IS blamed
    expect(overlapsEnemyMidBossKill(1465, 45, match, 0, { xNorm: 0.15, yNorm: 0.2 })).toBe(true)
    // Ally stole Rejuvenator -> NOT blamed
    match.midBoss = [
      { teamKilled: 1, teamClaimed: 0, destroyedTimeS: 1500 },
    ]
    expect(overlapsEnemyMidBossKill(1465, 45, match, 0, { xNorm: 0.15, yNorm: 0.2 })).toBe(false)

    // Unlock order tree where meta takes a T1 upgrade (101 twice) before unlocking Ult (104)
    const report = buildMatchCoachingReport({
      match,
      targetPlayer: target,
      catalog,
      threatProfile: buildThreatProfile(match, target, catalog),
      insights: [],
      buildAlignmentScore: 80,
      abilityOrderTree: [
        {
          abilities: [101, 102, 103, 101, 104],
          wins: 120,
          losses: 80,
          matches: 200,
          avgUpgradeTimeS: 420,
        },
      ],
    })
    expect(report.abilities.recommendedUnlockOrder?.map(a => a.abilityId)).toEqual([101, 102, 103, 104])
  })
})
