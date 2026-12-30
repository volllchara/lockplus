import type {
  CatalogItem,
  DeadlockCatalog,
  ItemFlowData,
  NormalizedMatch,
  RecommendedItem,
} from '../../shared/types/deadlock'
import { describe, expect, it } from 'vitest'
import { DEFAULT_HERO_COST_BONUSES } from '../../shared/analyzer/investments'
import { buildPurchaseOrder } from '../../shared/analyzer/purchase-order'
import { buildThreatProfile } from '../../shared/analyzer/threat-profile'
import { buildUpgradeGraph } from '../../shared/analyzer/upgrade-chains'

function mkItem(
  id: number,
  className: string,
  name: string,
  slotType: 'weapon' | 'vitality' | 'spirit',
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

describe('purchase-order (step-by-step from 800 souls)', () => {
  it('expands 800-soul prerequisites before upgrades, calculates incremental costs, and links temporary lane items', () => {
    const longRange = mkItem(1, 'upgrade_long_range', 'Long Range', 'weapon', 1, 800)
    const sharpshooter = mkItem(2, 'upgrade_sharpshooter', 'Sharpshooter', 'weapon', 3, 3200, [
      'upgrade_long_range',
    ])
    const extraRegen = mkItem(3, 'upgrade_medic_bullets', 'Restorative Shot', 'weapon', 1, 800)
    const healbane = mkItem(4, 'upgrade_healbane', 'Healbane', 'vitality', 2, 1600)
    const glassCannon = mkItem(5, 'upgrade_glass_cannon', 'Glass Cannon', 'weapon', 4, 6400)

    const catalog: DeadlockCatalog = {
      heroes: {
        1: {
          id: 1,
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
          className: 'hero_atlas',
          name: 'Abrams',
          heroType: 'brawler',
          cardImage: '',
          smallImage: '',
          verticalImage: '',
          backgroundImage: '',
          nameSvg: null,
          accentColor: null,
          costBonuses: DEFAULT_HERO_COST_BONUSES,
        },
      },
      items: {
        1: longRange,
        2: sharpshooter,
        3: extraRegen,
        4: healbane,
        5: glassCannon,
      },
      ranks: {},
    }

    const match: NormalizedMatch = {
      matchId: 12345,
      durationS: 1800,
      startTime: 1797000000,
      winningTeam: 0,
      gameMode: 1,
      matchMode: 1,
      averageBadge: 85,
      players: [
        {
          accountId: 10,
          personaName: 'Player',
          avatarUrl: null,
          playerSlot: 1,
          team: 0,
          heroId: 1,
          kills: 6,
          deaths: 4,
          assists: 5,
          netWorth: 24000,
          lastHits: 120,
          denies: 8,
          assignedLane: 1,
          level: 15,
          rankBadge: 85,
          items: [
            { itemId: 1, gameTimeS: 180, soldTimeS: 900 },
            { itemId: 2, gameTimeS: 900, soldTimeS: 0 },
          ],
          totals: {
            playerDamage: 24000,
            playerDamageTaken: 16000,
            playerHealing: 1500,
            selfHealing: 1500,
            teammateHealing: 0,
            healPrevented: 0,
            damageMitigated: 1000,
            weaponPower: 55,
            techPower: 10,
            bulletKills: 5,
            abilityKills: 1,
            meleeKills: 0,
          },
        },
        {
          accountId: 20,
          personaName: 'AbramsEnemy',
          avatarUrl: null,
          playerSlot: 7,
          team: 1,
          heroId: 2,
          kills: 5,
          deaths: 5,
          assists: 4,
          netWorth: 22000,
          lastHits: 110,
          denies: 5,
          assignedLane: 1,
          level: 15,
          rankBadge: 85,
          items: [],
          totals: {
            playerDamage: 18000,
            playerDamageTaken: 28000,
            playerHealing: 12000,
            selfHealing: 12000,
            teammateHealing: 0,
            healPrevented: 0,
            damageMitigated: 5000,
            weaponPower: 30,
            techPower: 30,
            bulletKills: 2,
            abilityKills: 1,
            meleeKills: 2,
          },
        },
      ],
      damageMatrix: [],
    }

    const threatProfile = buildThreatProfile(match, match.players[0]!, catalog)
    const upgradeGraph = buildUpgradeGraph(catalog.items)

    const recommendedBuild: RecommendedItem<CatalogItem>[] = [
      {
        item: sharpshooter,
        stage: 'mid',
        role: 'core',
        score: 1.2,
        pickRatePct: 60,
        metaWinRate: 53,
        flowWinRateDelta: 1.5,
        wpaLow: 1.1,
        wpaGrade: 'better',
        matchupWinRate: 54,
        sampleSize: 1000,
        avgBuyTimeS: 950,
        wasBought: true,
        boughtAtS: 900,
        upgradesFrom: ['Long Range'],
        tags: [],
        reasons: ['Кор-слот'],
      },
      {
        item: healbane,
        stage: 'mid',
        role: 'counter',
        score: 1.0,
        pickRatePct: 35,
        metaWinRate: 52,
        flowWinRateDelta: 1.0,
        wpaLow: 0.8,
        wpaGrade: 'better',
        matchupWinRate: 55,
        sampleSize: 800,
        avgBuyTimeS: 720,
        wasBought: false,
        boughtAtS: null,
        upgradesFrom: [],
        tags: ['anti_heal'],
        reasons: ['Против хила'],
      },
      {
        item: glassCannon,
        stage: 'late',
        role: 'core',
        score: 1.5,
        pickRatePct: 45,
        metaWinRate: 55,
        flowWinRateDelta: 2.0,
        wpaLow: 1.6,
        wpaGrade: 'clearly_better',
        matchupWinRate: 55,
        sampleSize: 700,
        avgBuyTimeS: 1500,
        wasBought: false,
        boughtAtS: null,
        upgradesFrom: [],
        tags: [],
        reasons: ['Лейт-спайк'],
      },
    ]

    const flowData: ItemFlowData = {
      totalMatches: 5000,
      avgNetWorth: 28000,
      reachedPerColumn: [5000, 4500, 3800, 2000],
      reachedWinsPerColumn: [2500, 2250, 1900, 1000],
      nodes: [
        {
          column: 0,
          itemId: 3,
          wins: 1600,
          losses: 1400,
          matches: 3000,
          adjustedWinRate: 0.52,
          avgNetWorthAtBuy: 1600,
        },
        {
          column: 0,
          itemId: 1,
          wins: 1300,
          losses: 1200,
          matches: 2500,
          adjustedWinRate: 0.52,
          avgNetWorthAtBuy: 2400,
        },
      ],
      edges: [
        {
          fromColumn: 0,
          fromItemId: 3,
          toItemId: 1,
          wins: 900,
          losses: 800,
          matches: 1700,
        },
      ],
    }

    const steps = buildPurchaseOrder({
      recommendedBuild,
      catalog,
      upgradeGraph,
      flowData,
      baselineStats: new Map(),
      laneStats: new Map(),
      threatProfile,
      actualBuyTimeMap: new Map([
        [1, 180],
        [2, 900],
      ]),
      budget: 24000,
      targetSlots: 3,
    })

    // Must start with 800-soul items
    expect(steps[0]!.item.tier).toBe(1)
    expect(steps[0]!.item.cost).toBe(800)

    // Prerequisite Long Range (id 1) must appear strictly before upgrade Sharpshooter (id 2)
    const idxLongRange = steps.findIndex(s => s.item.id === 1)
    const idxSharpshooter = steps.findIndex(s => s.item.id === 2)
    expect(idxLongRange).toBeGreaterThanOrEqual(0)
    expect(idxSharpshooter).toBeGreaterThan(idxLongRange)

    const sharpStep = steps[idxSharpshooter]!
    expect(sharpStep.action).toBe('upgrade')
    expect(sharpStep.incrementalCost).toBe(2400) // 3200 - 800
    expect(sharpStep.upgradesFrom?.id).toBe(1)
    expect(sharpStep.wasBought).toBe(true)

    // Temporary lane bridge item (id 3) should be included and replaced when slots fill up
    const tempStep = steps.find(s => s.item.id === 3)
    expect(tempStep?.action).toBe('temporary')
    expect(steps.some(s => s.replacesTempItem === 'Restorative Shot')).toBe(true)

    // Stage progression must be monotonically non-decreasing so step numbers never jump backwards
    const stageRank = {
      lane: 0,
      early_mid: 1,
      mid: 2,
      late: 3,
    } as const
    for (let i = 1; i < steps.length; i++) {
      expect(stageRank[steps[i]!.stage]).toBeGreaterThanOrEqual(stageRank[steps[i - 1]!.stage])
    }
  })

  it('handles multi-component recipes and 3-tier upgrade chains accurately', () => {
    const t1 = mkItem(10, 'upgrade_t1', 'Base T1', 'spirit', 1, 800)
    const t2 = mkItem(11, 'upgrade_t2', 'Mid T2', 'spirit', 2, 1600, ['upgrade_t1'])
    const compB = mkItem(12, 'upgrade_comp_b', 'Side T1', 'spirit', 1, 800)
    const t4 = mkItem(13, 'upgrade_t4', 'Final T4', 'spirit', 4, 6400, ['upgrade_t2', 'upgrade_comp_b'])

    const catalog: DeadlockCatalog = {
      heroes: {
        1: {
          id: 1,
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
      },
      items: { 10: t1, 11: t2, 12: compB, 13: t4 },
      ranks: {},
    }

    const match: NormalizedMatch = {
      matchId: 55,
      durationS: 1200,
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
          heroId: 1,
          kills: 1,
          deaths: 1,
          assists: 1,
          netWorth: 12000,
          lastHits: 50,
          denies: 2,
          assignedLane: 1,
          level: 10,
          rankBadge: 85,
          items: [],
          totals: {
            playerDamage: 5000,
            playerDamageTaken: 5000,
            playerHealing: 0,
            selfHealing: 0,
            teammateHealing: 0,
            healPrevented: 0,
            damageMitigated: 0,
            weaponPower: 20,
            techPower: 20,
            bulletKills: 1,
            abilityKills: 0,
            meleeKills: 0,
          },
        },
      ],
      damageMatrix: [],
    }

    const steps = buildPurchaseOrder({
      recommendedBuild: [
        {
          item: t4,
          stage: 'late',
          role: 'core',
          score: 1.5,
          pickRatePct: 40,
          metaWinRate: 54,
          flowWinRateDelta: 1,
          wpaLow: null,
          wpaGrade: null,
          matchupWinRate: null,
          sampleSize: 400,
          avgBuyTimeS: 1100,
          wasBought: false,
          boughtAtS: null,
          upgradesFrom: ['Mid T2', 'Side T1'],
          tags: [],
          reasons: ['Кор-слот'],
        },
      ],
      catalog,
      upgradeGraph: buildUpgradeGraph(catalog.items),
      flowData: null,
      baselineStats: new Map(),
      laneStats: new Map(),
      threatProfile: buildThreatProfile(match, match.players[0]!, catalog),
      actualBuyTimeMap: new Map(),
      budget: 12000,
      targetSlots: 6,
    })

    const idxT1 = steps.findIndex(s => s.item.id === 10)
    const idxT2 = steps.findIndex(s => s.item.id === 11)
    const idxCompB = steps.findIndex(s => s.item.id === 12)
    const idxT4 = steps.findIndex(s => s.item.id === 13)

    expect(idxT1).toBeLessThan(idxT2)
    expect(idxT2).toBeLessThan(idxT4)
    expect(idxCompB).toBeLessThan(idxT4)
    // T1 upgrades into intermediate T2, not directly T4
    expect(steps[idxT1]!.upgradesInto).toBe('Mid T2')
    // T4 incremental cost subtracts BOTH direct components: 6400 - (1600 + 800) = 4000
    expect(steps[idxT4]!.incrementalCost).toBe(4000)
  })

  it('credits 50% temp sell refund, skips temp bridges in Street Brawl, and avoids double-consuming a shared T1 component', () => {
    const sharedT1 = mkItem(100, 'item_100', 'Shared T1', 'weapon', 1, 800, [])
    const tempT1 = mkItem(101, 'item_101', 'Temp Regen', 'vitality', 1, 800, [])
    const sibA = mkItem(102, 'item_102', 'Sibling A', 'weapon', 3, 3200, ['item_100'])
    const sibB = mkItem(103, 'item_103', 'Sibling B', 'weapon', 3, 3200, ['item_100'])
    const extra1 = mkItem(104, 'item_104', 'Extra 1', 'spirit', 3, 3200, [])
    const extra2 = mkItem(105, 'item_105', 'Extra 2', 'vitality', 3, 3200, [])
    const catalog: DeadlockCatalog = {
      heroes: {
        1: {
          id: 1,
          className: 'hero_test',
          name: 'Hero',
          heroType: 'marksman',
          cardImage: '',
          smallImage: '',
          verticalImage: '',
          backgroundImage: '',
          nameSvg: null,
          accentColor: null,
          costBonuses: DEFAULT_HERO_COST_BONUSES,
        },
      },
      items: {
        100: sharedT1,
        101: tempT1,
        102: sibA,
        103: sibB,
        104: extra1,
        105: extra2,
      },
      ranks: {},
    }
    const match: NormalizedMatch = {
      matchId: 778,
      durationS: 1500,
      startTime: 1700000000,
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
          heroId: 1,
          kills: 1,
          deaths: 1,
          assists: 1,
          netWorth: 20000,
          lastHits: 50,
          denies: 2,
          assignedLane: 1,
          level: 10,
          rankBadge: 85,
          items: [],
          totals: {
            playerDamage: 5000,
            playerDamageTaken: 5000,
            playerHealing: 0,
            selfHealing: 0,
            teammateHealing: 0,
            healPrevented: 0,
            damageMitigated: 0,
            weaponPower: 20,
            techPower: 20,
            bulletKills: 1,
            abilityKills: 0,
            meleeKills: 0,
          },
        },
      ],
      damageMatrix: [],
    }
    const makeRec = (item: CatalogItem) => ({
      item,
      stage: 'mid' as const,
      role: 'core' as const,
      score: 1.5,
      pickRatePct: 35,
      metaWinRate: 53,
      flowWinRateDelta: 1,
      wpaLow: null,
      wpaGrade: null,
      matchupWinRate: null,
      sampleSize: 300,
      avgBuyTimeS: 900,
      wasBought: false,
      boughtAtS: null,
      upgradesFrom: [],
      tags: [],
      reasons: ['Кор-слот'],
    })

    const normalSteps = buildPurchaseOrder({
      recommendedBuild: [
        makeRec(sibA),
        makeRec(sibB),
        makeRec(extra1),
        makeRec(extra2),
      ],
      catalog,
      upgradeGraph: buildUpgradeGraph(catalog.items),
      flowData: null,
      baselineStats: new Map([
        [
          101,
          {
            itemId: 101,
            wins: 520,
            losses: 480,
            matches: 1000,
            sold: 200,
            avgBuyTimeS: 200,
            avgSellTimeS: 1000,
          },
        ],
      ]),
      laneStats: new Map(),
      threatProfile: buildThreatProfile(match, match.players[0]!, catalog),
      actualBuyTimeMap: new Map(),
      budget: 20000,
      targetSlots: 4,
    })

    // Only one of the two siblings consumes Shared T1 (2400 incremental); the second buys full price (3200)
    const stepA = normalSteps.find(s => s.item.id === 102)!
    const stepB = normalSteps.find(s => s.item.id === 103)!
    const costs = [stepA.incrementalCost, stepB.incrementalCost].sort((a, b) => a - b)
    expect(costs).toEqual([2400, 3200])

    // Temp item is replaced when hitting 4-slot cap and credits 400 (50% of 800) refund
    const replacingStep = normalSteps.find(s => s.replacesTempItem === 'Temp Regen')
    expect(replacingStep).toBeDefined()
    expect(replacingStep!.reason).toContain('возврат 400')

    // Street Brawl skips temporary lane bridge items completely
    const brawlSteps = buildPurchaseOrder({
      recommendedBuild: [
        makeRec(sibA),
        makeRec(extra1),
        makeRec(extra2),
      ],
      catalog,
      upgradeGraph: buildUpgradeGraph(catalog.items),
      flowData: null,
      baselineStats: new Map([
        [
          101,
          {
            itemId: 101,
            wins: 520,
            losses: 480,
            matches: 1000,
            sold: 200,
            avgBuyTimeS: 200,
            avgSellTimeS: 1000,
          },
        ],
      ]),
      laneStats: new Map(),
      threatProfile: buildThreatProfile(match, match.players[0]!, catalog),
      actualBuyTimeMap: new Map(),
      budget: 20000,
      targetSlots: 4,
      isBrawlMode: true,
    })
    expect(brawlSteps.some(s => s.action === 'temporary')).toBe(false)
  })
})
