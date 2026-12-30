import type {
  EnemyHeroItemStatEntry,
  ItemStatEntry,
  ItemWpaEntry,
  ItemWpaStateEntry,
  NormalizedMatch,
} from '../../shared/types/deadlock'
import { describe, expect, it } from 'vitest'
import {
  buildStateConditionedWpaMap,
  computeEmpiricalBayesMatchupLift,
  computeEnemyThreatWeights,
  indexEnemyBucketStats,
} from '../../shared/analyzer/matchup-bayes'

function createTwoEnemyMatch(): NormalizedMatch {
  return {
    matchId: 1001,
    durationS: 1800,
    startTime: 1797000000,
    winningTeam: 0,
    gameMode: 1,
    matchMode: 1,
    averageBadge: 85,
    players: [
      {
        accountId: 1,
        personaName: 'Self',
        avatarUrl: null,
        playerSlot: 1,
        team: 0,
        heroId: 3,
        kills: 6,
        deaths: 5,
        assists: 8,
        netWorth: 35000,
        lastHits: 150,
        denies: 8,
        assignedLane: 1,
        level: 22,
        rankBadge: 85,
        items: [],
        totals: {
          playerDamage: 30000,
          playerDamageTaken: 35000,
          playerHealing: 3000,
          selfHealing: 3000,
          teammateHealing: 0,
          healPrevented: 0,
          damageMitigated: 5000,
          weaponPower: 160,
          techPower: 80,
          bulletKills: 5,
          abilityKills: 1,
          meleeKills: 0,
        },
      },
      {
        accountId: 2,
        personaName: 'FedCarry',
        avatarUrl: null,
        playerSlot: 7,
        team: 1,
        heroId: 1, // Infernus
        kills: 15,
        deaths: 2,
        assists: 8,
        netWorth: 56000,
        lastHits: 240,
        denies: 12,
        assignedLane: 1,
        level: 28,
        rankBadge: 88,
        items: [],
        totals: {
          playerDamage: 62000,
          playerDamageTaken: 32000,
          playerHealing: 20000,
          selfHealing: 20000,
          teammateHealing: 0,
          healPrevented: 0,
          damageMitigated: 8000,
          weaponPower: 250,
          techPower: 180,
          bulletKills: 10,
          abilityKills: 5,
          meleeKills: 0,
        },
      },
      {
        accountId: 3,
        personaName: 'LowImpactSupport',
        avatarUrl: null,
        playerSlot: 8,
        team: 1,
        heroId: 11, // Dynamo
        kills: 1,
        deaths: 9,
        assists: 10,
        netWorth: 22000,
        lastHits: 80,
        denies: 3,
        assignedLane: 2,
        level: 19,
        rankBadge: 82,
        items: [],
        totals: {
          playerDamage: 12000,
          playerDamageTaken: 28000,
          playerHealing: 8000,
          selfHealing: 4000,
          teammateHealing: 4000,
          healPrevented: 0,
          damageMitigated: 3000,
          weaponPower: 60,
          techPower: 100,
          bulletKills: 0,
          abilityKills: 1,
          meleeKills: 0,
        },
      },
    ],
    damageMatrix: [
      {
        dealerSlot: 7,
        sources: [
          {
            statType: 0,
            sourceName: 'Bullet',
            targets: [
              { targetSlot: 1, finalValue: 18000 },
            ],
          },
          {
            statType: 3,
            sourceName: 'Bullet',
            targets: [
              { targetSlot: 1, finalValue: 9000 },
            ],
          },
        ],
      },
      {
        dealerSlot: 8,
        sources: [
          {
            statType: 0,
            sourceName: 'Ability',
            targets: [
              { targetSlot: 1, finalValue: 3000 },
            ],
          },
        ],
      },
    ],
  }
}

describe('computeEnemyThreatWeights', () => {
  it('assigns much higher weight to the fed carry dealing most pre-mitigation damage and normalizes to 1', () => {
    const match = createTwoEnemyMatch()
    const weights = computeEnemyThreatWeights(match, match.players[0]!)

    const carryWeight = weights.get(1) ?? 0
    const supportWeight = weights.get(11) ?? 0
    expect(carryWeight + supportWeight).toBeCloseTo(1, 5)
    expect(carryWeight).toBeGreaterThan(0.75)
    expect(supportWeight).toBeLessThan(0.25)
  })
})

describe('computeEmpiricalBayesMatchupLift', () => {
  it('shrinks tiny noisy samples toward baseline while preserving proven counter lift against key threats', () => {
    const baseStat: ItemStatEntry = {
      itemId: 35,
      wins: 5000,
      losses: 5000,
      matches: 10000,
      sold: 400,
      avgBuyTimeS: 1200,
      avgSellTimeS: 0,
    }
    const enemyWeights = new Map<number, number>([
      [1, 0.8],
      [11, 0.2],
    ])

    // Tiny noisy sample (8/10 = 80%) vs hero 1 -> must shrink heavily toward 50%
    const noisyRows: EnemyHeroItemStatEntry[] = [
      {
        enemyHeroId: 1,
        itemId: 35,
        wins: 8,
        losses: 2,
        matches: 10,
        sold: 0,
        avgBuyTimeS: 1200,
        avgSellTimeS: 0,
      },
    ]
    const noisyRes = computeEmpiricalBayesMatchupLift({
      baseStat,
      perEnemyStats: indexEnemyBucketStats(noisyRows).get(35),
      enemyWeights,
    })

    // Proven strong sample (406/700 = 58%) vs hero 1 -> strong positive lift & named enemy
    const provenRows: EnemyHeroItemStatEntry[] = [
      {
        enemyHeroId: 1,
        itemId: 35,
        wins: 406,
        losses: 294,
        matches: 700,
        sold: 20,
        avgBuyTimeS: 1200,
        avgSellTimeS: 0,
      },
      {
        enemyHeroId: 11,
        itemId: 35,
        wins: 245,
        losses: 255,
        matches: 500,
        sold: 15,
        avgBuyTimeS: 1200,
        avgSellTimeS: 0,
      },
    ]
    const provenRes = computeEmpiricalBayesMatchupLift({
      baseStat,
      perEnemyStats: indexEnemyBucketStats(provenRows).get(35),
      enemyWeights,
    })

    expect(provenRes.vsDelta).toBeGreaterThan(noisyRes.vsDelta)
    expect(noisyRes.topCounteredEnemy).toBeNull()
    expect(provenRes.topCounteredEnemy?.enemyHeroId).toBe(1)
    expect(provenRes.topCounteredEnemy?.liftPct).toBeGreaterThanOrEqual(5)
  })
})

describe('buildStateConditionedWpaMap', () => {
  it('pools win_probability buckets via inverse-variance weighting for behind vs ahead economy states', () => {
    const overallWpa: ItemWpaEntry[] = [
      {
        itemId: 30,
        wpa: 1.0,
        wpaLow: 0.4,
        wpaHigh: 1.6,
        grade: 'better',
        purchases: 1000,
        effectivePurchases: 600,
      },
    ]
    const stateWpa: ItemWpaStateEntry[] = [
      // Garbage time 0% bucket (must be ignored!)
      {
        itemId: 30,
        bucket: 0,
        standardError: 2.0,
        wpa: 25.0,
        wpaLow: 20.0,
        wpaHigh: 30.0,
        grade: 'clearly_better',
        purchases: 40,
        effectivePurchases: 20,
      },
      // Behind buckets (20, 30) -> strong comeback defensive item (+3.8 pp)
      {
        itemId: 30,
        bucket: 20,
        standardError: 0.7,
        wpa: 3.8,
        wpaLow: 2.0,
        wpaHigh: 5.6,
        grade: 'clearly_better',
        purchases: 250,
        effectivePurchases: 180,
      },
      {
        itemId: 30,
        bucket: 30,
        standardError: 0.6,
        wpa: 3.6,
        wpaLow: 2.1,
        wpaHigh: 5.1,
        grade: 'clearly_better',
        purchases: 300,
        effectivePurchases: 220,
      },
      // Ahead buckets (60, 70) -> weak when snowballing (-0.8 pp)
      {
        itemId: 30,
        bucket: 60,
        standardError: 0.6,
        wpa: -0.8,
        wpaLow: -2.3,
        wpaHigh: 0.7,
        grade: 'worse',
        purchases: 300,
        effectivePurchases: 220,
      },
      {
        itemId: 30,
        bucket: 70,
        standardError: 0.7,
        wpa: -1.0,
        wpaLow: -2.7,
        wpaHigh: 0.7,
        grade: 'worse',
        purchases: 240,
        effectivePurchases: 170,
      },
    ]

    const behindMap = buildStateConditionedWpaMap({ overallWpa, stateWpa, economyState: 'behind' })
    const aheadMap = buildStateConditionedWpaMap({ overallWpa, stateWpa, economyState: 'ahead' })

    const behindEntry = behindMap.get(30)!
    const aheadEntry = aheadMap.get(30)!

    expect(behindEntry.usedStateConditioning).toBe(true)
    expect(aheadEntry.usedStateConditioning).toBe(true)
    expect(behindEntry.effectiveWpaLow).toBeGreaterThan(2.0)
    expect(behindEntry.effectiveWpaLow).toBeLessThan(5.0) // Garbage-time bucket 0 was NOT included!
    expect(aheadEntry.effectiveWpaLow).toBeLessThan(0)
    expect(behindEntry.effectiveWpaLow).toBeGreaterThan(aheadEntry.effectiveWpaLow + 2.5)
  })

  it('shrinks WPA point estimates without negative small-sample collapse and keeps Empirical Bayes lift monotonic', () => {
    // Positive overall + positive small-sample state must stay positive (no LCB-blend collapse)
    const overallWpa: ItemWpaEntry[] = [
      {
        itemId: 50,
        wpa: 2.0,
        wpaLow: 0.67,
        wpaHigh: 3.33,
        grade: 'better',
        purchases: 800,
        effectivePurchases: 600,
      },
    ]
    const stateWpa: ItemWpaStateEntry[] = [
      {
        itemId: 50,
        bucket: 20,
        standardError: 2.5,
        wpa: 2.0,
        wpaLow: -3.25,
        wpaHigh: 7.25,
        grade: 'better',
        purchases: 20,
        effectivePurchases: 15,
      },
    ]
    const res = buildStateConditionedWpaMap({
      overallWpa,
      stateWpa,
      economyState: 'behind',
    })
    expect(res.get(50)!.effectiveWpaLow).toBeGreaterThan(0.3)

    // Monotonicity: adding a second enemy with positive lift must increase vsDelta
    const baseStat: ItemStatEntry = {
      itemId: 10,
      wins: 5000,
      losses: 5000,
      matches: 10000,
      sold: 0,
      avgBuyTimeS: 600,
      avgSellTimeS: 0,
    }
    const enemyWeights = new Map<number, number>([
      [1, 0.5],
      [2, 0.5],
    ])
    const oneEnemy = new Map<number, ItemStatEntry>([
      [
        1,
        {
          itemId: 10,
          wins: 580,
          losses: 420,
          matches: 1000,
          sold: 0,
          avgBuyTimeS: 600,
          avgSellTimeS: 0,
        },
      ],
    ])
    const twoEnemies = new Map<number, ItemStatEntry>([
      ...oneEnemy,
      [
        2,
        {
          itemId: 10,
          wins: 530,
          losses: 470,
          matches: 1000,
          sold: 0,
          avgBuyTimeS: 600,
          avgSellTimeS: 0,
        },
      ],
    ])
    const lift1 = computeEmpiricalBayesMatchupLift({
      baseStat,
      perEnemyStats: oneEnemy,
      enemyWeights,
    })
    const lift2 = computeEmpiricalBayesMatchupLift({
      baseStat,
      perEnemyStats: twoEnemies,
      enemyWeights,
    })
    expect(lift2.vsDelta).toBeGreaterThan(lift1.vsDelta)
  })

  it('applies Difference-in-Differences base-rate adjustment and correlated state-WPA standard error blending', () => {
    // Hard counter enemy (hero only wins 42% vs hero overall 50%), item achieves 48% (+6% DiD lift!)
    const baseStat: ItemStatEntry = {
      itemId: 35,
      wins: 5000,
      losses: 5000,
      matches: 10000,
      sold: 100,
      avgBuyTimeS: 1200,
      avgSellTimeS: 0,
    }
    const enemyWeights = new Map<number, number>([
      [1, 1.0],
    ])
    const hardMatchupItemStats = new Map<number, ItemStatEntry>([
      [
        1,
        {
          itemId: 35,
          wins: 480,
          losses: 520,
          matches: 1000,
          sold: 10,
          avgBuyTimeS: 1200,
          avgSellTimeS: 0,
        },
      ],
    ])
    const heroCounterByEnemy = new Map([
      [
        1,
        {
          heroId: 3,
          enemyHeroId: 1,
          wins: 420,
          losses: 580,
          matches: 1000,
          heroWinRate: 0.5,
          enemyWinRate: 0.5,
        },
      ],
    ])

    const naiveRes = computeEmpiricalBayesMatchupLift({
      baseStat,
      perEnemyStats: hardMatchupItemStats,
      enemyWeights,
    })
    const didRes = computeEmpiricalBayesMatchupLift({
      baseStat,
      perEnemyStats: hardMatchupItemStats,
      enemyWeights,
      heroCounterByEnemy,
      heroBaselineWr: 0.5,
    })

    // Without DiD, 48% looks negative (-2%); with DiD against 42% base-rate, it is strongly positive (+4%+)
    expect(naiveRes.vsDelta).toBeLessThan(0)
    expect(didRes.vsDelta).toBeGreaterThan(0.03)
    expect(didRes.topCounteredEnemy?.enemyHeroId).toBe(1)

    // Correlated state-WPA SE blend must not collapse SE below both inputs when state and overall match
    const overallWpa: ItemWpaEntry[] = [
      {
        itemId: 90,
        wpa: 1.5,
        wpaLow: 0.5,
        wpaHigh: 2.5,
        standardError: 0.5,
        grade: 'better',
        purchases: 600,
        effectivePurchases: 450,
      },
    ]
    const stateWpa: ItemWpaStateEntry[] = [
      {
        itemId: 90,
        bucket: 20,
        standardError: 0.5,
        wpa: 1.5,
        wpaLow: 0.5,
        wpaHigh: 2.5,
        grade: 'better',
        purchases: 300,
        effectivePurchases: 220,
      },
    ]
    const pooled = buildStateConditionedWpaMap({
      overallWpa,
      stateWpa,
      economyState: 'behind',
    }).get(90)!
    // With correlated SE = sqrt(a^2*se_s^2 + (1-a^2)*se_o^2) = 0.5, wpaLow stays <= 1.5 - 1.96*0.5 = 0.52
    expect(pooled.effectiveWpaLow).toBeLessThanOrEqual(0.55)
  })
})
