import type {
  CatalogHero,
  CatalogItem,
  DeadlockCatalog,
  InvestmentComparisonSummary,
  ItemStatEntry,
  MatchPlayer,
} from '../../shared/types/deadlock'
import { describe, expect, it } from 'vitest'
import {
  calibrateBaseMaxHealth,
  computeBuildEfficiency,
  evaluateActualBuild,
} from '../../shared/analyzer/build-evaluator'
import { DEFAULT_HERO_COST_BONUSES, getCostBonusCurve } from '../../shared/analyzer/investments'
import { COUNTER_INDEX, COUNTER_KEYS, runBuildOptimizer, SLOT_TYPES } from '../../shared/analyzer/optimizer'
import { buildUpgradeGraph } from '../../shared/analyzer/upgrade-chains'

function makeItem(
  id: number,
  className: string,
  slotType: CatalogItem['slotType'],
  cost: number,
  overrides: Partial<CatalogItem> = {},
): CatalogItem {
  return {
    id,
    className,
    name: className,
    slotType,
    tier: cost >= 6400
      ? 4
      : cost >= 3200
        ? 3
        : cost >= 1600
          ? 2
          : 1,
    cost,
    isActive: false,
    shopable: true,
    image: '',
    shopImage: '',
    summary: '',
    componentClasses: [],
    ...overrides,
  }
}

function makeHero(baseMaxHealth = 600): CatalogHero {
  return {
    id: 1,
    className: 'hero_test',
    name: 'Test Hero',
    heroType: 'marksman',
    cardImage: '',
    smallImage: '',
    verticalImage: '',
    backgroundImage: '',
    nameSvg: null,
    accentColor: null,
    costBonuses: DEFAULT_HERO_COST_BONUSES,
    kit: {
      baseMaxHealth,
      baseBulletResist: 0,
      baseSpiritResist: 0,
      baseMoveSpeed: 7,
      baseStamina: 3,
      signatureAbilityIds: [],
      hasHighSustainKit: false,
      hasHighMobilityOrChannelKit: false,
      hasHardCcKit: false,
    },
  }
}

function makePlayer(maxHealth?: number): MatchPlayer {
  return {
    accountId: 1,
    personaName: 'Hero',
    avatarUrl: null,
    playerSlot: 1,
    team: 0,
    heroId: 1,
    kills: 5,
    deaths: 3,
    assists: 5,
    netWorth: 36000,
    lastHits: 100,
    denies: 5,
    assignedLane: 1,
    level: 20,
    rankBadge: 71,
    items: [],
    totals: {
      playerDamage: 25000,
      playerDamageTaken: 20000,
      playerHealing: 3000,
      selfHealing: 3000,
      teammateHealing: 0,
      healPrevented: 0,
      damageMitigated: 3000,
      maxHealth,
      weaponPower: 50,
      techPower: 30,
      bulletKills: 4,
      abilityKills: 1,
      meleeKills: 0,
    },
  }
}

function makeInvestments(actualTotal: number, recTotal: number): InvestmentComparisonSummary {
  const mkSlot = (slotType: CatalogItem['slotType'], souls: number) => ({
    slotType,
    souls,
    slotCount: souls > 0
      ? 2
      : 0,
    bonusValue: souls >= 4800
      ? 38
      : 0,
    bonusUnit: '%' as const,
    currentThreshold: souls >= 4800
      ? 4800
      : 0,
    nextThreshold: souls >= 4800
      ? null
      : 4800,
    soulsToNextThreshold: souls >= 4800
      ? null
      : 4800 - souls,
    spike4800Bonus: 38,
    hitSpike4800: souls >= 4800,
    inDeadZoneBefore4800: souls >= 3200 && souls < 4800,
  })
  return {
    actual: {
      weapon: mkSlot('weapon', actualTotal),
      vitality: mkSlot('vitality', 0),
      spirit: mkSlot('spirit', 0),
    },
    recommended: {
      weapon: mkSlot('weapon', recTotal),
      vitality: mkSlot('vitality', 0),
      spirit: mkSlot('spirit', 0),
    },
    empiricalShare: {
      weapon: 0.4,
      vitality: 0.3,
      spirit: 0.3,
    },
  }
}

describe('calibrateBaseMaxHealth', () => {
  it('backs out flat item HP and Vitality investment % bonus from observed maxHealth', () => {
    const hero = makeHero(600)
    const player = makePlayer(2600)
    const vitItem = makeItem(1, 'upgrade_vit', 'vitality', 3200, {
      stats: {
        bulletResist: 0,
        spiritResist: 0,
        meleeResist: 0,
        bonusHealth: 200,
        bonusBaseHealthPct: 10,
        combatBarrier: 0,
        statusResist: 0,
        slowResist: 0,
        antiHealPct: 0,
        bulletShredPct: 0,
        spiritShredPct: 0,
        fireRateSlowPct: 0,
        bulletLifestealPct: 0,
        spiritLifestealPct: 0,
        healthRegen: 0,
        oocRegen: 0,
        weaponDamagePct: 0,
        fireRatePct: 0,
        spiritPower: 0,
        cooldownReductionPct: 0,
        outgoingDamageReductionPct: 0,
        isAntiCcActive: false,
        isAntiMobilityActive: false,
        isBulletImmunity: false,
        hasSelfHealEffect: false,
      },
    })

    // (2600 - 200) / (1 + (10 + 20) / 100) = 2400 / 1.3 = 1846
    expect(calibrateBaseMaxHealth(player, hero, [vitItem], 20)).toBe(1846)
    // Missing observed maxHealth uses hero base + level scaling fallback (600 + 20 * 38 = 1360)
    expect(calibrateBaseMaxHealth(makePlayer(undefined), hero, [vitItem], 20)).toBe(1360)
  })
})

describe('evaluateActualBuild', () => {
  it('classifies keep/replace verdicts across recommended, upgrade component, late T1, counter, and rare off-meta slots', () => {
    const items: Record<number, CatalogItem> = {
      1: makeItem(1, 'upgrade_t1_basic', 'weapon', 800),
      2: makeItem(2, 'upgrade_t1_component', 'spirit', 800),
      3: makeItem(3, 'upgrade_t4_final', 'spirit', 6400, {
        componentClasses: ['upgrade_t1_component'],
      }),
      4: makeItem(4, 'upgrade_healbane', 'spirit', 1600, {
        summary: 'Applies healing reduction and anti-heal',
      }),
      5: makeItem(5, 'upgrade_weak_item', 'weapon', 3200),
    }
    const catalog: DeadlockCatalog = {
      heroes: {
        1: makeHero(),
      },
      items,
      ranks: {},
      lanes: {},
    }
    const upgradeGraph = buildUpgradeGraph(items)
    const mkStat = (itemId: number, wins: number, losses: number): [number, ItemStatEntry] => [
      itemId,
      {
        itemId,
        wins,
        losses,
        matches: wins + losses,
        sold: 0,
        avgBuyTimeS: 600,
        avgSellTimeS: 0,
      },
    ]
    const baseMap = new Map<number, ItemStatEntry>([
      mkStat(1, 500, 500),
      mkStat(2, 500, 500),
      mkStat(3, 560, 440),
      mkStat(4, 520, 480),
      mkStat(5, 430, 570),
    ])

    const threatIntensity = new Float64Array(COUNTER_KEYS.length)
    threatIntensity[COUNTER_INDEX.anti_heal] = 0.9

    const evaluated = evaluateActualBuild({
      targetPlayerItems: [
        { itemId: 3, gameTimeS: 1200, soldTimeS: 0 }, // In recommended -> keep
        { itemId: 2, gameTimeS: 200, soldTimeS: 0 }, // Component of recommended -> replace
        { itemId: 1, gameTimeS: 100, soldTimeS: 0 }, // Late T1 -> replace
        { itemId: 4, gameTimeS: 800, soldTimeS: 0 }, // Situational counter -> keep
        { itemId: 5, gameTimeS: 900, soldTimeS: 0 }, // Low winrate -> replace
        { itemId: 5, gameTimeS: 950, soldTimeS: 0 }, // Duplicate ignored
        { itemId: 4, gameTimeS: 400, soldTimeS: 600 }, // Sold item ignored
      ],
      catalog,
      baseMap,
      baselineSampleMatches: 2000,
      selectedIds: new Set([3]),
      upgradeGraph,
      threatIntensity,
      actualLooImpacts: new Map([
        [4, 0.3],
      ]),
      durationS: 2100,
      netWorth: 38000,
    })

    const byId = new Map(evaluated.map(e => [e.item.id, e]))
    expect(byId.size).toBe(5)
    expect(byId.get(3)?.status).toBe('keep')
    expect(byId.get(2)?.status).toBe('replace')
    expect(byId.get(2)?.note).toContain('догрейдить')
    expect(byId.get(1)?.status).toBe('replace')
    expect(byId.get(1)?.note).toContain('T1')
    expect(byId.get(4)?.status).toBe('keep')
    expect(byId.get(5)?.status).toBe('replace')
    expect(byId.get(5)?.note).toContain('Слабый винрейт')
  })
})

describe('computeBuildEfficiency', () => {
  it('does not inflate utilityRatioPct to 100% when recommendedIds or actualOwnedIds are empty', () => {
    const curves = SLOT_TYPES.map(st => getCostBonusCurve(DEFAULT_HERO_COST_BONUSES, st))
    const emptyOpt = runBuildOptimizer({
      candidates: [],
      conflictMask: [],
      synergyMatrix: new Float64Array(0),
      curves,
      targetShare: [0.4, 0.3, 0.3],
      shareDeviationWeight: 1,
      threatIntensity: new Float64Array(COUNTER_KEYS.length),
      counterWeightMultiplier: 1,
      budget: 16000,
      maxBudget: 18000,
      targetSlots: 6,
      maxVitalitySlots: 4,
      maxT4Count: 2,
    })

    const resEmpty = computeBuildEfficiency({
      actualBuild: [],
      recommendedBuild: [],
      actualOwnedIds: [],
      recommendedIds: [],
      investments: makeInvestments(0, 0),
      threatIntensity: new Float64Array(COUNTER_KEYS.length),
      optResult: emptyOpt,
    })

    expect(resEmpty.utilityRatioPct).toBe(0)
    expect(resEmpty.investmentEfficiencyPct).toBe(0)
    expect(Number.isFinite(resEmpty.overallScore)).toBe(true)
  })
})
