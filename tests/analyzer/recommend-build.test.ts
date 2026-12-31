import type {
  CatalogItem,
  DeadlockCatalog,
  ItemFlowData,
  ItemPairStat,
  ItemStatEntry,
  NormalizedMatch,
} from '../../shared/types/deadlock'
import { describe, expect, it } from 'vitest'
import { evaluateActualBuild } from '../../shared/analyzer/build-evaluator'
import { wilsonLowerBound } from '../../shared/analyzer/candidate-pool'
import { DEFAULT_HERO_COST_BONUSES } from '../../shared/analyzer/investments'
import { COUNTER_KEYS } from '../../shared/analyzer/optimizer'
import { analyzeMatchBuild } from '../../shared/analyzer/recommend-build'
import { buildUpgradeGraph } from '../../shared/analyzer/upgrade-chains'

function item(
  id: number,
  className: string,
  name: string,
  slotType: CatalogItem['slotType'],
  tier: number,
  cost: number,
  componentClasses: string[] = [],
): CatalogItem {
  return {
    id,
    className,
    name,
    slotType,
    tier,
    cost,
    isActive: false,
    shopable: true,
    image: '',
    shopImage: '',
    summary: '',
    componentClasses,
  }
}

function buildVindictaCatalog(): DeadlockCatalog {
  const itemsList: CatalogItem[] = [
    // Weapon core & upgrades
    item(1, 'upgrade_long_range', 'Long Range', 'weapon', 2, 1600),
    item(2, 'upgrade_sharpshooter', 'Sharpshooter', 'weapon', 3, 3200, ['upgrade_long_range']),
    item(3, 'upgrade_burst_fire', 'Burst Fire', 'weapon', 3, 3200),
    item(4, 'upgrade_blitz_bullets', 'Swift Striker', 'weapon', 2, 1600),
    item(5, 'upgrade_titan_round', 'Titanic Magazine', 'weapon', 2, 1600),
    item(6, 'upgrade_fleetfoot_boots', 'Fleetfoot', 'weapon', 2, 1600),
    item(7, 'upgrade_enchanted_holsters', 'Spellslinger', 'weapon', 4, 6400),
    item(8, 'upgrade_aprounds', 'Armor Piercer', 'weapon', 4, 6400),
    item(9, 'upgrade_toxic_bullets', 'Toxic Bullets', 'weapon', 3, 3200),
    item(10, 'upgrade_critshot', 'Lucky Shot', 'weapon', 4, 6400),
    item(11, 'upgrade_clip_size', 'Extended Magazine', 'weapon', 1, 800),

    // Spirit core & upgrades
    item(20, 'upgrade_extra_charge', 'Extra Charge', 'spirit', 1, 800),
    item(21, 'upgrade_rapid_recharge', 'Rapid Recharge', 'spirit', 3, 3200, ['upgrade_extra_charge']),
    item(22, 'upgrade_soaring_spirit', 'Improved Spirit', 'spirit', 2, 1600),
    item(23, 'upgrade_ethereal_bullets', 'Mercurial Magnum', 'spirit', 4, 6400),

    // Vitality counters & sustain
    item(30, 'upgrade_counterspell', 'Counterspell', 'vitality', 3, 3200),
    item(31, 'upgrade_regenerating_bullet_shield', 'Battle Vest', 'vitality', 2, 1600),
    item(32, 'upgrade_healbane', 'Healbane', 'vitality', 2, 1600),
    item(33, 'upgrade_auto_cleanse', 'Indomitable', 'vitality', 4, 6400),
    item(34, 'upgrade_surging_power', 'Vampiric Burst', 'vitality', 4, 6400),
    item(35, 'upgrade_spellbreaker', 'Spellbreaker', 'vitality', 4, 6400),
    item(36, 'upgrade_improved_bullet_armor', 'Bullet Resilience', 'vitality', 3, 3200),
    item(37, 'upgrade_tech_purge', 'Spirit Resilience', 'vitality', 3, 3200),

    // Street Brawl T5 item (must be excluded in normal mode)
    item(99, 'upgrade_omnicharge_pendant', 'Omnicharge Signet', 'spirit', 5, 9999),
  ]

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
      2: {
        id: 2,
        className: 'hero_gigawatt',
        name: 'Seven',
        heroType: 'spirit',
        cardImage: '',
        smallImage: '',
        verticalImage: '',
        backgroundImage: '',
        nameSvg: null,
        accentColor: null,
        costBonuses: DEFAULT_HERO_COST_BONUSES,
      },
    },
    items: Object.fromEntries(itemsList.map(i => [i.id, i])),
    ranks: {
      8: {
        tier: 8,
        name: 'Oracle',
        color: '#955138',
        images: {},
      },
    },
  }
}

function buildVindictaStats(): {
  baseStats: ItemStatEntry[]
  flowData: ItemFlowData
  pairStats: ItemPairStat[]
} {
  const specs: Array<[number, number, number, number]> = [
    // [itemId, matches, wr, soldRatio]
    [1, 6000, 0.51, 0.85], // Long Range (upgraded into Sharpshooter)
    [2, 8200, 0.525, 0.08], // Sharpshooter
    [3, 7300, 0.53, 0.1], // Burst Fire
    [4, 7800, 0.518, 0.18], // Swift Striker
    [5, 5200, 0.535, 0.15], // Titanic Magazine
    [6, 2900, 0.522, 0.2], // Fleetfoot
    [7, 2400, 0.555, 0.04], // Spellslinger
    [8, 1600, 0.535, 0.05], // Armor Piercer
    [9, 1400, 0.528, 0.08], // Toxic Bullets
    [10, 1200, 0.545, 0.05], // Lucky Shot
    [11, 2000, 0.49, 0.8], // Extended Magazine (T1 usually sold)
    [20, 9100, 0.505, 0.9], // Extra Charge (upgraded into Rapid Recharge)
    [21, 9000, 0.52, 0.05], // Rapid Recharge
    [22, 4300, 0.512, 0.3], // Improved Spirit
    [23, 1800, 0.538, 0.04], // Mercurial Magnum
    [30, 7200, 0.52, 0.1], // Counterspell
    [31, 4000, 0.522, 0.25], // Battle Vest
    [32, 1600, 0.525, 0.25], // Healbane
    [33, 2100, 0.545, 0.04], // Indomitable
    [34, 2200, 0.552, 0.04], // Vampiric Burst
    [35, 1300, 0.54, 0.05], // Spellbreaker
    [36, 1200, 0.525, 0.08], // Bullet Resilience
    [37, 1100, 0.525, 0.08], // Spirit Resilience
    [99, 500, 0.65, 0.01], // T5 Street Brawl
  ]

  const baseStats: ItemStatEntry[] = specs.map(([itemId, matches, wr, soldRatio]) => ({
    itemId,
    wins: Math.round(matches * wr),
    losses: Math.round(matches * (1 - wr)),
    matches,
    sold: Math.round(matches * soldRatio),
    avgBuyTimeS: 900,
    avgSellTimeS: 2000,
  }))

  const flowData: ItemFlowData = {
    totalMatches: 10000,
    avgNetWorth: 42000,
    reachedPerColumn: [10000, 9800, 9200, 6000],
    reachedWinsPerColumn: [5000, 4900, 4600, 3000],
    nodes: specs.map(([itemId, matches, wr]) => ({
      column: 2,
      itemId,
      wins: Math.round(matches * wr),
      losses: Math.round(matches * (1 - wr)),
      matches,
      adjustedWinRate: wr,
      avgNetWorthAtBuy: 22000,
    })),
  }

  const pairStats: ItemPairStat[] = [
    {
      itemA: 2,
      itemB: 3,
      wins: 3400,
      losses: 2800,
      matches: 6200,
    },
    {
      itemA: 2,
      itemB: 21,
      wins: 3900,
      losses: 3500,
      matches: 7400,
    },
    {
      itemA: 3,
      itemB: 4,
      wins: 3300,
      losses: 2900,
      matches: 6200,
    },
    {
      itemA: 3,
      itemB: 5,
      wins: 2500,
      losses: 2000,
      matches: 4500,
    },
    {
      itemA: 7,
      itemB: 21,
      wins: 1300,
      losses: 950,
      matches: 2250,
    },
    {
      itemA: 30,
      itemB: 21,
      wins: 3400,
      losses: 3100,
      matches: 6500,
    },
  ]

  return { baseStats, flowData, pairStats }
}

function createVindictaMatch(scenario: 'spirit_heal_cc' | 'bullet_armor'): NormalizedMatch {
  const isSpirit = scenario === 'spirit_heal_cc'

  return {
    matchId: 157818363,
    durationS: 2100,
    startTime: 1797000000,
    winningTeam: 1,
    gameMode: 1,
    matchMode: 1,
    averageBadge: 85,
    players: [
      {
        accountId: 42,
        personaName: 'VindictaPlayer',
        avatarUrl: null,
        playerSlot: 1,
        team: 0,
        heroId: 3,
        kills: 7,
        deaths: 8,
        assists: 10,
        netWorth: 46000,
        lastHits: 210,
        denies: 12,
        assignedLane: 1,
        level: 25,
        rankBadge: 85,
        items: [
          { itemId: 11, gameTimeS: 120, soldTimeS: 0 }, // T1 kept late
          { itemId: 3, gameTimeS: 1000, soldTimeS: 0 },
          { itemId: 21, gameTimeS: 750, soldTimeS: 0 },
        ],
        totals: {
          playerDamage: 39000,
          playerDamageTaken: 46000,
          playerHealing: 5000,
          selfHealing: 5000,
          teammateHealing: 0,
          healPrevented: 0,
          damageMitigated: 2500,
          weaponPower: 220,
          techPower: 100,
          bulletKills: 6,
          abilityKills: 1,
          meleeKills: 0,
        },
      },
      {
        accountId: 99,
        personaName: 'EnemyCarry',
        avatarUrl: null,
        playerSlot: 7,
        team: 1,
        heroId: 2,
        kills: 13,
        deaths: 3,
        assists: 12,
        netWorth: 50000,
        lastHits: 230,
        denies: 14,
        assignedLane: 1,
        level: 27,
        rankBadge: 86,
        items: isSpirit
          ? [
              { itemId: 37, gameTimeS: 1200, soldTimeS: 0 },
            ]
          : [
              { itemId: 36, gameTimeS: 1100, soldTimeS: 0 },
              { itemId: 31, gameTimeS: 700, soldTimeS: 0 },
            ],
        totals: {
          playerDamage: 54000,
          playerDamageTaken: 38000,
          playerHealing: isSpirit ? 150000 : 12000,
          selfHealing: isSpirit ? 90000 : 8000,
          teammateHealing: 0,
          healPrevented: 0,
          damageMitigated: 10000,
          weaponPower: isSpirit ? 110 : 280,
          techPower: isSpirit ? 270 : 90,
          bulletKills: isSpirit ? 2 : 11,
          abilityKills: isSpirit ? 11 : 2,
          meleeKills: 0,
        },
      },
      {
        accountId: 100,
        personaName: 'EnemyFrontline',
        avatarUrl: null,
        playerSlot: 8,
        team: 1,
        heroId: 2,
        kills: 5,
        deaths: 4,
        assists: 15,
        netWorth: 44000,
        lastHits: 170,
        denies: 8,
        assignedLane: 2,
        level: 25,
        rankBadge: 85,
        items: isSpirit
          ? []
          : [
              { itemId: 36, gameTimeS: 1000, soldTimeS: 0 },
              { itemId: 31, gameTimeS: 800, soldTimeS: 0 },
            ],
        totals: {
          playerDamage: 34000,
          playerDamageTaken: 45000,
          playerHealing: isSpirit ? 80000 : 8000,
          selfHealing: isSpirit ? 40000 : 5000,
          teammateHealing: 0,
          healPrevented: 0,
          damageMitigated: 9000,
          weaponPower: isSpirit ? 100 : 240,
          techPower: isSpirit ? 210 : 80,
          bulletKills: isSpirit ? 1 : 5,
          abilityKills: isSpirit ? 4 : 0,
          meleeKills: 0,
        },
      },
    ],
    damageMatrix: [
      {
        dealerSlot: 7,
        sources: isSpirit
          ? [
              {
                statType: 0,
                sourceName: 'Ability',
                targets: [
                  { targetSlot: 1, finalValue: 33000 },
                ],
              },
              {
                statType: 0,
                sourceName: 'Bullet',
                targets: [
                  { targetSlot: 1, finalValue: 10000 },
                ],
              },
              {
                statType: 6,
                sourceName: 'Citadel_Graph_CrowdControl_Stun',
                targets: [
                  { targetSlot: 1, finalValue: 36000 },
                ],
              },
            ]
          : [
              {
                statType: 0,
                sourceName: 'Bullet',
                targets: [
                  { targetSlot: 1, finalValue: 34000 },
                ],
              },
              {
                statType: 0,
                sourceName: 'Ability',
                targets: [
                  { targetSlot: 1, finalValue: 9000 },
                ],
              },
            ],
      },
      {
        dealerSlot: 1,
        sources: [
          {
            statType: 0,
            sourceName: 'Bullet',
            targets: [
              { targetSlot: 7, finalValue: 28000 },
            ],
          },
          {
            statType: 0,
            sourceName: 'Ability',
            targets: [
              { targetSlot: 7, finalValue: 9000 },
            ],
          },
        ],
      },
    ],
  }
}

describe('wilsonLowerBound', () => {
  it('penalizes tiny sample sizes compared to large proven samples', () => {
    const tinyPerfect = wilsonLowerBound(3, 3)
    const provenGood = wilsonLowerBound(560, 1000)
    expect(provenGood).toBeGreaterThan(tinyPerfect)
  })
})

describe('analyzeMatchBuild (Optimizer v2)', () => {
  it('builds a Weapon-focused Vindicta with 4.8k spikes, zero upgrade collisions, and no green soup', () => {
    const catalog = buildVindictaCatalog()
    const { baseStats, flowData, pairStats } = buildVindictaStats()
    const match = createVindictaMatch('spirit_heal_cc')

    const result = analyzeMatchBuild({
      match,
      targetAccountId: 42,
      catalog,
      baselineItemStats: baseStats,
      matchupItemStats: baseStats,
      flowData,
      pairStats,
      minBadgeUsed: 85,
    })

    const recIds = result.recommendedBuild.map(r => r.item.id)

    // Excludes T5 Street Brawl item
    expect(recIds).not.toContain(99)

    // Zero upgrade-chain collisions (Long Range vs Sharpshooter, Extra Charge vs Rapid Recharge)
    expect(recIds.includes(1) && recIds.includes(2)).toBe(false)
    expect(recIds.includes(20) && recIds.includes(21)).toBe(false)

    // Respects marksman Vitality slot cap (no green soup!) and keeps high Weapon investment
    expect(result.investments.recommended.vitality.slotCount).toBeLessThanOrEqual(4)
    expect(result.investments.recommended.weapon.souls).toBeGreaterThanOrEqual(16000)

    // Hits 4,800 Investment Spike on primary & secondary branches
    expect(result.investments.recommended.weapon.hitSpike4800).toBe(true)
    expect(result.investments.recommended.vitality.hitSpike4800).toBe(true)
    expect(result.investments.recommended.spirit.hitSpike4800).toBe(true)

    // Keeps true Vindicta core items
    expect(recIds).toContain(2) // Sharpshooter
    expect(recIds).toContain(3) // Burst Fire
    expect(recIds).toContain(21) // Rapid Recharge

    // Resolves match average rank badge
    expect(result.matchRank?.label).toBe('Oracle V')
    expect(result.statsMeta.minBadgeUsed).toBe(85)
    expect(result.statsMeta.optimizerRuntimeMs).toBeGreaterThanOrEqual(0)
  })

  it('adapts situational slots counterfactually between Spirit+Heal+CC and Bullet+Armor matches', () => {
    const catalog = buildVindictaCatalog()
    const { baseStats, flowData, pairStats } = buildVindictaStats()

    const resSpirit = analyzeMatchBuild({
      match: createVindictaMatch('spirit_heal_cc'),
      targetAccountId: 42,
      catalog,
      baselineItemStats: baseStats,
      matchupItemStats: baseStats,
      flowData,
      pairStats,
      minBadgeUsed: 85,
    })

    const resBullet = analyzeMatchBuild({
      match: createVindictaMatch('bullet_armor'),
      targetAccountId: 42,
      catalog,
      baselineItemStats: baseStats,
      matchupItemStats: baseStats,
      flowData,
      pairStats,
      minBadgeUsed: 85,
    })

    const idsSpirit = new Set(resSpirit.recommendedBuild.map(r => r.item.id))
    const idsBullet = new Set(resBullet.recommendedBuild.map(r => r.item.id))

    // Spirit+Heal+CC match must include anti-heal (Toxic Bullets or Healbane) & anti-CC (Indomitable or Counterspell)
    expect(idsSpirit.has(9) || idsSpirit.has(32)).toBe(true)
    expect(idsSpirit.has(33) || idsSpirit.has(30)).toBe(true)

    // Bullet+Armor match must adapt with Armor Piercer (8) and/or Bullet defense (31/36)
    expect(idsBullet.has(8) || idsBullet.has(36) || idsBullet.has(31)).toBe(true)

    // The two builds must genuinely differ in situational slots while sharing core
    const sharedCount = [...idsSpirit].filter(id => idsBullet.has(id)).length
    expect(sharedCount).toBeGreaterThanOrEqual(7)
    expect(sharedCount).toBeLessThan(idsSpirit.size)
  })

  it('fills all 10 slots with intermediate items at 20k mid-game budget instead of 5 T4 items', () => {
    const catalog = buildVindictaCatalog()
    const { baseStats, flowData, pairStats } = buildVindictaStats()
    const match = createVindictaMatch('spirit_heal_cc')
    match.durationS = 1140 // 19 minutes
    match.players[0]!.netWorth = 20000
    match.players[0]!.items = [
      { itemId: 11, gameTimeS: 120, soldTimeS: 0 },
      { itemId: 1, gameTimeS: 260, soldTimeS: 0 },
      { itemId: 4, gameTimeS: 410, soldTimeS: 0 },
      { itemId: 5, gameTimeS: 540, soldTimeS: 0 },
      { itemId: 6, gameTimeS: 680, soldTimeS: 0 },
      { itemId: 20, gameTimeS: 180, soldTimeS: 0 },
      { itemId: 22, gameTimeS: 480, soldTimeS: 0 },
      { itemId: 31, gameTimeS: 600, soldTimeS: 0 },
      { itemId: 32, gameTimeS: 800, soldTimeS: 0 },
      { itemId: 3, gameTimeS: 960, soldTimeS: 0 },
    ]

    // Ensure flowData has column 1 entries so mid-game phase ceiling matches
    flowData.nodes = flowData.nodes.map(n => ({ ...n, column: 1 }))

    const result = analyzeMatchBuild({
      match,
      targetAccountId: 42,
      catalog,
      baselineItemStats: baseStats,
      matchupItemStats: baseStats,
      flowData,
      pairStats,
      minBadgeUsed: 85,
    })

    // Must fill all 10 slots (never collapse to 5 T4 slots!)
    expect(result.recommendedBuild.length).toBe(10)
    const totalCost = result.recommendedBuild.reduce((s, r) => s + r.item.cost, 0)
    expect(totalCost).toBeLessThanOrEqual(21000)
    // Must not waste the entire 20k budget on multiple 6,400 T4 items
    const t4Count = result.recommendedBuild.filter(r => r.item.tier === 4).length
    expect(t4Count).toBeLessThanOrEqual(1)
  })

  it('enforces Deadlock hard cap of at most 4 active items and recognizes sold mid-game counters', () => {
    const catalog = buildVindictaCatalog()
    // Mark 7 high-value items as active to stress-test the 4-active cap
    for (const id of [6, 30, 33, 34, 35, 36, 37]) {
      catalog.items[id]!.isActive = true
    }

    const { baseStats, flowData, pairStats } = buildVindictaStats()
    const match = createVindictaMatch('spirit_heal_cc')
    match.unlockedSlotsByTeam = [11, 12]
    // Player bought Healbane (32) at 10m and sold at 28m
    match.players[0]!.items.push({ itemId: 32, gameTimeS: 600, soldTimeS: 1680 })

    const result = analyzeMatchBuild({
      match,
      targetAccountId: 42,
      catalog,
      baselineItemStats: baseStats,
      matchupItemStats: baseStats,
      flowData,
      pairStats,
      minBadgeUsed: 85,
    })

    const activeCount = result.recommendedBuild.filter(r => r.item.isActive).length
    expect(activeCount).toBeLessThanOrEqual(4)
    expect(result.recommendedBuild.length).toBeLessThanOrEqual(11)

    const antiHealInsight = result.insights.find(ins => ins.id === 'anti-heal')
    expect(antiHealInsight?.title).toContain('продан')
  })

  it('integrates WPA stats, preserves low-pickrate critical counters, computes local LOO impacts, and generates purchaseOrder', () => {
    const catalog = buildVindictaCatalog()
    const { baseStats, flowData, pairStats } = buildVindictaStats()
    const match = createVindictaMatch('spirit_heal_cc')

    // Give a critical anti-heal counter (Healbane, id 32) a tiny 1.5% hero average pickrate
    // to verify high-threat situational counters are NOT pruned by average-hero pickrate
    const healbaneStat = baseStats.find(s => s.itemId === 32)
    if (healbaneStat) {
      healbaneStat.matches = 220 // 220 / 15000 = 1.46%
      healbaneStat.wins = 115
      healbaneStat.losses = 105
    }

    const result = analyzeMatchBuild({
      match,
      targetAccountId: 42,
      catalog,
      baselineItemStats: baseStats,
      matchupItemStats: baseStats,
      flowData,
      pairStats,
      wpaStats: [
        {
          itemId: 33, // Spellbreaker
          wpa: 2.6,
          wpaLow: 1.9,
          wpaHigh: 3.3,
          grade: 'clearly_better',
          purchases: 800,
          effectivePurchases: 650,
        },
      ],
      minBadgeUsed: 85,
    })

    expect(result.statsMeta.usedWpaStats).toBe(true)
    expect(result.purchaseOrder.length).toBeGreaterThanOrEqual(result.recommendedBuild.length)
    expect(result.purchaseOrder[0]!.step).toBe(1)

    const spellbreaker = result.recommendedBuild.find(r => r.item.id === 33)
    expect(spellbreaker?.wpaLow).toBe(1.9)
    expect(spellbreaker?.wpaGrade).toBe('clearly_better')

    // Local Leave-One-Out marginal impact should be computed for actual build items
    expect(result.actualBuild.some(a => a.marginalImpact !== null)).toBe(true)
  })

  it('integrates bucketed enemy_hero Empirical Bayes lift, state-conditioned WPA, and archetype-aware Build Efficiency Score', () => {
    const catalog = buildVindictaCatalog()
    const { baseStats, flowData, pairStats } = buildVindictaStats()
    const match = createVindictaMatch('spirit_heal_cc')
    // Player is behind in economy -> stateWpa behind buckets should boost Spellbreaker (35)
    match.players[0]!.netWorth = 34000

    const result = analyzeMatchBuild({
      match,
      targetAccountId: 42,
      catalog,
      baselineItemStats: baseStats,
      matchupItemStats: [],
      enemyBucketStats: [
        {
          enemyHeroId: 2, // Seven
          itemId: 35, // Spellbreaker
          wins: 590,
          losses: 410,
          matches: 1000,
          sold: 20,
          avgBuyTimeS: 1400,
          avgSellTimeS: 0,
        },
      ],
      flowData,
      pairStats,
      wpaStats: [
        {
          itemId: 35,
          wpa: 1.8,
          wpaLow: 1.1,
          wpaHigh: 2.5,
          grade: 'better',
          purchases: 800,
          effectivePurchases: 600,
        },
      ],
      stateWpaStats: [
        {
          itemId: 35,
          bucket: 20,
          standardError: 0.5,
          wpa: 3.4,
          wpaLow: 2.1,
          wpaHigh: 4.7,
          grade: 'clearly_better',
          purchases: 320,
          effectivePurchases: 240,
        },
        {
          itemId: 35,
          bucket: 30,
          standardError: 0.5,
          wpa: 3.2,
          wpaLow: 1.9,
          wpaHigh: 4.5,
          grade: 'clearly_better',
          purchases: 340,
          effectivePurchases: 260,
        },
      ],
      minBadgeUsed: 85,
    })

    expect(result.statsMeta.usedBucketedEnemyStats).toBe(true)
    expect(result.statsMeta.usedStateWpaStats).toBe(true)
    expect(result.efficiencyBreakdown).toBeDefined()
    expect(result.efficiencyBreakdown?.overallScore).toBe(result.buildAlignmentScore)

    const spellbreaker = result.recommendedBuild.find(r => r.item.id === 35)
    expect(spellbreaker).toBeDefined()
    expect(spellbreaker?.reasons.some(r => r.includes('Seven'))).toBe(true)

    // Verify exact copy of recommended build achieves 100% utility ratio and high overall efficiency
    const perfectMatch = createVindictaMatch('spirit_heal_cc')
    perfectMatch.players[0]!.netWorth = 34000
    perfectMatch.players[0]!.items = result.recommendedBuild.map((rec, idx) => ({
      itemId: rec.item.id,
      gameTimeS: 180 + idx * 140,
      soldTimeS: 0,
    }))
    const perfectRes = analyzeMatchBuild({
      match: perfectMatch,
      targetAccountId: 42,
      catalog,
      baselineItemStats: baseStats,
      matchupItemStats: [],
      flowData,
      pairStats,
      minBadgeUsed: 85,
    })
    expect(perfectRes.efficiencyBreakdown?.utilityRatioPct).toBeGreaterThanOrEqual(90)
    expect(perfectRes.buildAlignmentScore).toBeGreaterThan(result.buildAlignmentScore)
  })
})

function inflateCatalogPastPoolLimit(
  catalog: DeadlockCatalog,
  baseStats: ItemStatEntry[],
): void {
  const tierCosts = [0, 800, 1600, 3200, 6400] as const
  const slots: CatalogItem['slotType'][] = ['weapon', 'vitality', 'spirit']
  for (let extraId = 200; extraId < 245; extraId++) {
    const tier = (extraId % 4) + 1
    const cost = tierCosts[tier]!
    const slot = slots[extraId % 3]!
    catalog.items[extraId] = item(extraId, `upgrade_extra_${extraId}`, `Extra ${extraId}`, slot, tier, cost)
    baseStats.push({
      itemId: extraId,
      wins: 2100,
      losses: 1900,
      matches: 4000,
      sold: 100,
      avgBuyTimeS: 900,
      avgSellTimeS: 0,
    })
  }
}

describe('analyzeMatchBuild (large pool & upgraded items)', () => {
  it('evaluates all actual owned items even when catalog exceeds 44-slot search pool and ignores upgraded items in soldMidGameTags', () => {
    const catalog = buildVindictaCatalog()
    const { baseStats, flowData, pairStats } = buildVindictaStats()
    inflateCatalogPastPoolLimit(catalog, baseStats)

    // Add an off-meta low-pickrate owned item (id 500) + upgraded Healbane (isUpgraded: true)
    catalog.items[500] = item(500, 'upgrade_niche_custom', 'Niche Owned', 'vitality', 3, 3200)
    const match = createVindictaMatch('spirit_heal_cc')
    match.players[0]!.totals.maxHealth = 2600
    match.players[0]!.items = [
      { itemId: 11, gameTimeS: 120, soldTimeS: 0 }, // Late-game T1 kept
      { itemId: 3, gameTimeS: 900, soldTimeS: 0 },
      { itemId: 21, gameTimeS: 700, soldTimeS: 0 },
      { itemId: 500, gameTimeS: 1100, soldTimeS: 0 }, // Off-meta item outside top-44 pool
      {
        itemId: 32,
        gameTimeS: 400,
        soldTimeS: 1200,
        isUpgraded: true,
      },
    ]

    const result = analyzeMatchBuild({
      match,
      targetAccountId: 42,
      catalog,
      baselineItemStats: baseStats,
      matchupItemStats: baseStats,
      flowData,
      pairStats,
      minBadgeUsed: 81,
      rankTierExpanded: true,
      timeWindowExpanded: false,
    })

    for (const owned of result.actualBuild) {
      expect(owned.marginalImpact).not.toBeNull()
    }

    const actualEhp = result.efficiencyBreakdown?.actualEhp ?? 0
    const profileEhp = result.threatProfile.playerCombatEhp?.weightedEhp ?? 0
    expect(Math.abs(actualEhp - profileEhp)).toBeLessThanOrEqual(25)

    const antiHealInsight = result.insights.find(i => i.id === 'anti-heal')
    expect(antiHealInsight?.title).not.toContain('продан')
    expect(result.statsMeta.rankTierExpanded).toBe(true)
    expect(result.statsMeta.timeWindowExpanded).toBe(false)
  })

  it('adapts recommendations and efficiency for committed off-meta gun build on a spirit-dominant hero', () => {
    const catalog = buildVindictaCatalog()
    catalog.heroes[3] = {
      ...catalog.heroes[3]!,
      name: 'Rem',
      heroType: 'healer',
    }
    // Build stats where ~90% of hero matches are Spirit/Vitality and weapon items have 2-4% pick rate
    const spiritHeavyBaseStats: ItemStatEntry[] = [
      {
        itemId: 11,
        wins: 130,
        losses: 120,
        matches: 250,
        sold: 30,
        avgBuyTimeS: 200,
        avgSellTimeS: 0,
      },
      {
        itemId: 2,
        wins: 160,
        losses: 140,
        matches: 300,
        sold: 20,
        avgBuyTimeS: 600,
        avgSellTimeS: 0,
      },
      {
        itemId: 3,
        wins: 190,
        losses: 140,
        matches: 330,
        sold: 10,
        avgBuyTimeS: 1000,
        avgSellTimeS: 0,
      },
      {
        itemId: 4,
        wins: 150,
        losses: 130,
        matches: 280,
        sold: 10,
        avgBuyTimeS: 500,
        avgSellTimeS: 0,
      },
      {
        itemId: 5,
        wins: 140,
        losses: 130,
        matches: 270,
        sold: 10,
        avgBuyTimeS: 550,
        avgSellTimeS: 0,
      },
      {
        itemId: 8,
        wins: 145,
        losses: 105,
        matches: 250,
        sold: 5,
        avgBuyTimeS: 1500,
        avgSellTimeS: 0,
      },
      {
        itemId: 10,
        wins: 155,
        losses: 95,
        matches: 250,
        sold: 5,
        avgBuyTimeS: 1600,
        avgSellTimeS: 0,
      },
      {
        itemId: 20,
        wins: 4100,
        losses: 3900,
        matches: 8000,
        sold: 100,
        avgBuyTimeS: 200,
        avgSellTimeS: 0,
      },
      {
        itemId: 21,
        wins: 3600,
        losses: 3300,
        matches: 6900,
        sold: 100,
        avgBuyTimeS: 900,
        avgSellTimeS: 0,
      },
      {
        itemId: 22,
        wins: 3900,
        losses: 3600,
        matches: 7500,
        sold: 100,
        avgBuyTimeS: 500,
        avgSellTimeS: 0,
      },
      {
        itemId: 23,
        wins: 2800,
        losses: 2400,
        matches: 5200,
        sold: 50,
        avgBuyTimeS: 1500,
        avgSellTimeS: 0,
      },
      {
        itemId: 31,
        wins: 2100,
        losses: 2000,
        matches: 4100,
        sold: 100,
        avgBuyTimeS: 450,
        avgSellTimeS: 0,
      },
      {
        itemId: 32,
        wins: 1900,
        losses: 1800,
        matches: 3700,
        sold: 100,
        avgBuyTimeS: 900,
        avgSellTimeS: 0,
      },
      {
        itemId: 33,
        wins: 1800,
        losses: 1500,
        matches: 3300,
        sold: 50,
        avgBuyTimeS: 1300,
        avgSellTimeS: 0,
      },
      {
        itemId: 35,
        wins: 1700,
        losses: 1400,
        matches: 3100,
        sold: 50,
        avgBuyTimeS: 1500,
        avgSellTimeS: 0,
      },
    ]

    const match = createVindictaMatch('spirit_heal_cc')
    match.winningTeam = 0
    match.players[0]!.kills = 12
    match.players[0]!.deaths = 3
    match.players[0]!.netWorth = 46000
    // Committed Gun build: 16000 weapon (66.7%) + 4800 vitality (20%) + 3200 spirit (13.3%)
    match.players[0]!.items = [
      { itemId: 4, gameTimeS: 300, soldTimeS: 0 },
      { itemId: 5, gameTimeS: 480, soldTimeS: 0 },
      { itemId: 2, gameTimeS: 800, soldTimeS: 0 },
      { itemId: 3, gameTimeS: 1050, soldTimeS: 0 },
      { itemId: 10, gameTimeS: 1450, soldTimeS: 0 },
      { itemId: 31, gameTimeS: 650, soldTimeS: 0 },
      { itemId: 32, gameTimeS: 1150, soldTimeS: 0 },
      { itemId: 22, gameTimeS: 900, soldTimeS: 0 },
    ]

    const result = analyzeMatchBuild({
      match,
      targetAccountId: 42,
      catalog,
      baselineItemStats: spiritHeavyBaseStats,
      matchupItemStats: spiritHeavyBaseStats,
      minBadgeUsed: 71,
    })

    expect(result.investments.empiricalShare.weapon).toBeLessThan(0.18)
    expect(result.investments.recommended.weapon.souls).toBeGreaterThanOrEqual(4800)
    expect(result.buildAlignmentScore).toBeGreaterThanOrEqual(45)
    expect(result.offMetaFlair?.kind).toBe('chef')
    expect(result.offMetaFlair?.archetype).toBe('weapon')
    expect(result.offMetaFlair?.label).toBe('Шеф-повар')
  })

  it('keeps high-LOO off-meta slots even when pickRatePct is above 4%', () => {
    const catalog = buildVindictaCatalog()
    const upgradeGraph = buildUpgradeGraph(catalog.items)
    // Item 10 = Lucky Shot (weapon T4, 6400), pickRate = 4.2%, WR = 51.4%, LOO = +0.47
    const baseMap = new Map<number, ItemStatEntry>([
      [
        10,
        {
          itemId: 10,
          wins: 216,
          losses: 204,
          matches: 420,
          sold: 10,
          avgBuyTimeS: 1600,
          avgSellTimeS: 0,
        },
      ],
    ])

    const actual = evaluateActualBuild({
      targetPlayerItems: [
        { itemId: 10, gameTimeS: 1600, soldTimeS: 0 },
      ],
      catalog,
      baseMap,
      baselineSampleMatches: 10000,
      selectedIds: new Set<number>(),
      upgradeGraph,
      threatIntensity: new Float64Array(COUNTER_KEYS.length),
      actualLooImpacts: new Map<number, number>([
        [10, 0.47],
      ]),
      durationS: 2100,
      netWorth: 48000,
      offMetaArchetype: 'weapon',
    })

    expect(actual).toHaveLength(1)
    expect(actual[0]!.status).toBe('keep')
    expect(actual[0]!.note).toBe('Сильный офф-мета слот под этот билд')
  })

  it('credits bullet_defense in threatCoveragePct when pre-mitigation bullet damage is dominant', () => {
    const catalog = buildVindictaCatalog()
    const { baseStats, flowData, pairStats } = buildVindictaStats()
    const match = createVindictaMatch('spirit_heal_cc')
    // Enemy deals 50%+ pre-mitigation bullet damage, but player mitigated most bullet damage
    // with Battle Vest (31) + Bullet Resilience (36), leaving lethal damage Spirit-heavy.
    match.players[0]!.items = [
      { itemId: 2, gameTimeS: 800, soldTimeS: 0 },
      { itemId: 3, gameTimeS: 1100, soldTimeS: 0 },
      { itemId: 31, gameTimeS: 600, soldTimeS: 0 },
      { itemId: 36, gameTimeS: 1400, soldTimeS: 0 },
    ]
    match.damageMatrix = [
      {
        dealerSlot: 7,
        sources: [
          {
            sourceName: 'Bullet',
            statType: 0,
            targets: [
              { targetSlot: 1, finalValue: 6000 },
            ],
          },
          {
            sourceName: 'Bullet',
            statType: 3,
            targets: [
              { targetSlot: 1, finalValue: 10000 },
            ],
          },
          {
            sourceName: 'Ability',
            statType: 0,
            targets: [
              { targetSlot: 1, finalValue: 11000 },
            ],
          },
          {
            sourceName: 'Ability',
            statType: 3,
            targets: [
              { targetSlot: 1, finalValue: 500 },
            ],
          },
          {
            sourceName: 'enemy_nuke',
            statType: 4,
            targets: [
              { targetSlot: 1, finalValue: 8000 },
            ],
          },
          {
            sourceName: 'citadel_weapon_enemy',
            statType: 4,
            targets: [
              { targetSlot: 1, finalValue: 2000 },
            ],
          },
        ],
      },
    ]

    const result = analyzeMatchBuild({
      match,
      targetAccountId: 42,
      catalog,
      baselineItemStats: baseStats,
      matchupItemStats: baseStats,
      flowData,
      pairStats,
    })

    expect(result.threatProfile.incomingDamage.preMitigation?.bulletPct).toBeGreaterThanOrEqual(50)
    expect(result.efficiencyBreakdown?.threatCoveragePct).toBeGreaterThan(0)
  })

  it('isolates Holiday Broker items into specialItems and preserves original buy time for Broker-corrupted standard items', () => {
    const catalog = buildVindictaCatalog()
    // Add 3 free Holiday Broker items to catalog
    catalog.items[901] = {
      id: 901,
      className: 'upgrade_mistletoe',
      name: 'Mistletoe',
      slotType: 'spirit',
      tier: 1,
      cost: 0,
      isActive: false,
      shopable: true,
      isEventItem: true,
      image: '',
      shopImage: '',
      summary: '',
      componentClasses: [],
    }
    catalog.items[902] = {
      id: 902,
      className: 'upgrade_coal',
      name: 'Lump of Coal',
      slotType: 'weapon',
      tier: 1,
      cost: 0,
      isActive: true,
      shopable: true,
      isEventItem: true,
      image: '',
      shopImage: '',
      summary: '',
      componentClasses: [],
    }
    const { baseStats, flowData, pairStats } = buildVindictaStats()
    // Even if ClickHouse stats include a Holiday item with huge pick/WR, it must never enter recommendedBuild
    baseStats.push({
      itemId: 901,
      wins: 9500,
      losses: 500,
      matches: 10000,
      sold: 0,
      avgBuyTimeS: 600,
      avgSellTimeS: 0,
    })

    const match = createVindictaMatch('spirit_heal_cc')
    match.durationS = 1900
    // Player holds 2 Holiday gifts + bought Healbane (33) early at 520s, then corrupted it via Broker at 1500s
    match.players[0]!.items = [
      { itemId: 2, gameTimeS: 500, soldTimeS: 0 },
      { itemId: 3, gameTimeS: 800, soldTimeS: 0 },
      {
        itemId: 33,
        gameTimeS: 520,
        soldTimeS: 1500,
        isUpgraded: false,
      },
      {
        itemId: 33,
        gameTimeS: 1501,
        soldTimeS: 0,
        isCorrupted: true,
      },
      { itemId: 901, gameTimeS: 700, soldTimeS: 0 },
      { itemId: 902, gameTimeS: 900, soldTimeS: 0 },
    ]

    const result = analyzeMatchBuild({
      match,
      targetAccountId: 42,
      catalog,
      baselineItemStats: baseStats,
      matchupItemStats: baseStats,
      flowData,
      pairStats,
    })

    // Holiday items are strictly isolated into specialItems (never in actualBuild or recommendedBuild)
    expect(result.actualBuild.some(a => a.item.id === 901 || a.item.id === 902)).toBe(false)
    expect(result.recommendedBuild.some(r => r.item.id === 901 || r.item.id === 902)).toBe(false)
    expect(result.specialItems?.some(s => s.item.id === 901 && s.isEventItem)).toBe(true)
    expect(result.specialItems?.some(s => s.item.id === 902 && s.isEventItem)).toBe(true)

    // Corrupted Healbane stays in actualBuild, keeps original buy time (520s), and avoids false late-buy alert
    const ownedHealbane = result.actualBuild.find(a => a.item.id === 33)
    expect(ownedHealbane?.isCorrupted).toBe(true)
    expect(ownedHealbane?.boughtAtS).toBe(520)
    const antiHealInsight = result.insights.find(i => i.id === 'anti-heal')
    expect(antiHealInsight?.title).not.toContain('поздно')
  })
})
