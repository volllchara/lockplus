import type { CandidateItem } from '../../shared/analyzer/optimizer'
import type {
  AbilitiesCoachingSection,
  CatalogItem,
  EconomyCoachingSection,
  InvestmentComparisonSummary,
  LaningCoachingSection,
  PositioningCoachingSection,
  ThreatProfile,
} from '../../shared/types/deadlock'
import { describe, expect, it } from 'vitest'
import { buildCoachingActionPlan, buildMatchInsights } from '../../shared/analyzer/advice'
import { DEFAULT_HERO_COST_BONUSES, summarizeBuildInvestments } from '../../shared/analyzer/investments'
import { COUNTER_INDEX, COUNTER_KEYS, SLOT_INDEX } from '../../shared/analyzer/optimizer'

function makeItem(id: number, className: string, name: string, slotType: CatalogItem['slotType'], cost: number): CatalogItem {
  return {
    id,
    className,
    name,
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
  }
}

function makeThreat(overrides?: Partial<ThreatProfile['severities']>): ThreatProfile {
  return {
    incomingDamage: {
      bullet: 15000,
      spirit: 25000,
      melee: 2000,
      total: 42000,
      bulletPct: 36,
      spiritPct: 60,
      meleePct: 4,
    },
    outgoingDamage: {
      bullet: 25000,
      spirit: 10000,
      melee: 0,
      dominantType: 'bullet',
    },
    enemyHealingTotal: 120000,
    enemyHealingPerMin: 4000,
    enemySustainItemCount: 3,
    enemyCcSeconds: {
      hardCc: 28,
      hardCcPerMin: 0.93,
      slow: 12,
      total: 40,
      topTypes: [],
    },
    enemyDefenses: { bulletResistItems: 1, spiritResistItems: 1 },
    enemyMobilityThreats: 1,
    severities: {
      spiritThreat: 'high',
      bulletThreat: 'low',
      healThreat: 'high',
      ccThreat: 'medium',
      mobilityThreat: 'low',
      armorShredNeed: 'low',
      ...overrides,
    },
    context: {
      economyState: 'even',
      netWorthDiffPct: 0,
      focusPressure: 1.0,
      playerArchetype: 'weapon',
      allyDamageSplit: {
        bulletPct: 50,
        spiritPct: 45,
        meleePct: 5,
        skewedType: 'balanced',
      },
      laneOpponents: [],
      laneThreat: {
        bulletPct: 50,
        spiritPct: 50,
        meleePct: 0,
        hasHighSustain: false,
        hasHighCc: false,
      },
    },
    dataSource: 'damage_matrix',
  }
}

describe('unified advice engine (advice.ts)', () => {
  it('reports exact 4,800 spike bonus (not 22.4k total bonus) and falls back to candidate pool for counter suggestions', () => {
    const w1 = makeItem(1, 'upgrade_w1', 'Weapon 3.2k', 'weapon', 3200)
    const w2 = makeItem(2, 'upgrade_w2', 'Weapon 800', 'weapon', 800)
    const wBig1 = makeItem(3, 'upgrade_wb1', 'Big Weapon 1', 'weapon', 6400)
    const wBig2 = makeItem(4, 'upgrade_wb2', 'Big Weapon 2', 'weapon', 6400)
    const wBig3 = makeItem(5, 'upgrade_wb3', 'Big Weapon 3', 'weapon', 6400)
    const wBig4 = makeItem(6, 'upgrade_wb4', 'Big Weapon 4', 'weapon', 3200)
    const healbane = makeItem(32, 'upgrade_healbane', 'Healbane', 'vitality', 1600)

    // Actual weapon = 4,000 (+18%), Recommended weapon = 22,400 (+100%), 4.8k threshold = +46% (+28% gain)
    const investments: InvestmentComparisonSummary = {
      actual: summarizeBuildInvestments([w1, w2], DEFAULT_HERO_COST_BONUSES),
      recommended: summarizeBuildInvestments([wBig1, wBig2, wBig3, wBig4], DEFAULT_HERO_COST_BONUSES),
      empiricalShare: { weapon: 0.6, vitality: 0.2, spirit: 0.2 },
    }

    const tagVec = new Float64Array(COUNTER_KEYS.length)
    tagVec[COUNTER_INDEX.anti_heal] = 0.85
    const poolCand: CandidateItem = {
      item: healbane,
      slotIdx: SLOT_INDEX.vitality,
      overallPick: 0.15,
      pickRate: 0.15,
      retention: 0.8,
      flowDelta: null,
      wpaLow: null,
      wpaGrade: null,
      vsDelta: 0,
      laneDelta: 0,
      metaWinRate: 52,
      matchupWinRate: null,
      sampleSize: 300,
      avgBuyTimeS: 700,
      avgNetWorthAtBuy: 14000,
      intrinsicValue: 0.6,
      tagVec,
      rawTags: ['anti_heal'],
      wr: 0.52,
    }

    const insights = buildMatchInsights({
      threat: makeThreat(),
      actualBuild: [],
      recommendedBuild: [], // Optimizer omitted anti-heal -> must fall back to allCandidatesById!
      investments,
      heroName: 'Vindicta',
      soldMidGameTags: new Set(),
      allCandidatesById: new Map([
        [healbane.id, poolCand],
      ]),
    })

    const spike = insights.find(i => i.id === 'spike-4800-weapon')
    expect(spike).toBeDefined()
    expect(spike!.detail).toContain('+46%')
    expect(spike!.detail).toContain('(+28%)')
    expect(spike!.detail).not.toContain('+100%')

    const antiHeal = insights.find(i => i.id === 'anti-heal')
    expect(antiHeal).toBeDefined()
    expect(antiHeal!.suggestedItems.map(i => i.id)).toContain(healbane.id)

    // Counter threat (anti-heal) must outrank 4.8k spike in Top-3 coaching plan and preserve suggestedItems + shared ID
    const neutralLaning: LaningCoachingSection = {
      laneName: 'Желтая',
      laneOpponents: [],
      netWorthAt9m: 8500,
      laneDiffAt9m: 100,
      benchNetWorthAt9m: 8400,
      creepKillsAt9m: 45,
      possibleCreepsAt9m: 70,
      csEfficiencyPct: 64,
      deniesAt9m: 4,
      earlyDeaths: 0,
      verdict: 'even',
      summary: 'Ровная линия',
    }
    const neutralEconomy: EconomyCoachingSection = {
      soulsPerMin: 1200,
      benchSoulsPerMin: 1200,
      netWorthZScore: 0,
      goldSources: {
        laneCreeps: 10000,
        neutrals: 4000,
        killsAndAssists: 3000,
        objectives: 1000,
        breakablesAndUrn: 1000,
        deathLoss: 0,
      },
      avgUnspentSouls: 1700,
      lobbyAvgUnspentSouls: 1700,
      permanentBuffsCount: 8,
      benchPermanentBuffs: 8,
      topBuffs: [],
      curveComparison: [],
      summary: 'Норма',
    }
    const highUnspentApAbilities: AbilitiesCoachingSection = {
      maxedFirstAbilityId: 101,
      maxedFirstName: 'Stake',
      maxedFirstTimeS: 600,
      unlockOrder: [],
      metaBestMaxFirst: null,
      maxFirstRankings: [],
      avgUnspentAp: 3.1,
      lobbyAvgUnspentAp: 1.4,
      summary: 'Прокачка',
    }
    const neutralPositioning: PositioningCoachingSection = {
      totalDeaths: 4,
      benchDeaths: 5,
      avgTimeToKillS: 5.5,
      burstDeaths: 1,
      totalDeadTimeS: 120,
      deadTimeSharePct: 6,
      deathsByPhase: { lane: 0, mid: 2, late: 2 },
      parrySuccess: 1,
      parryMiss: 0,
      heroHitRatePct: 40,
      headshotRatePct: 18,
      mapRadius: null,
      mapImage: null,
      deathPoints: [],
      summary: 'Норма',
    }

    const actions = buildCoachingActionPlan({
      laning: neutralLaning,
      economy: neutralEconomy,
      abilities: highUnspentApAbilities,
      positioning: neutralPositioning,
      threatProfile: makeThreat(),
      insights,
      buildAlignmentScore: 72,
    })

    expect(actions[0]!.id).toBe('anti-heal')
    expect(actions[0]!.suggestedItems?.map(i => i.id)).toContain(healbane.id)
    expect(actions.some(a => a.id === 'action-unspent-ap')).toBe(true)
  })

  it('emits a low-severity confirmation insight when player already owns an anti-heal item', () => {
    const healbane = makeItem(32, 'upgrade_healbane', 'Healbane', 'vitality', 1600)
    const investments: InvestmentComparisonSummary = {
      actual: summarizeBuildInvestments([healbane], DEFAULT_HERO_COST_BONUSES),
      recommended: summarizeBuildInvestments([healbane], DEFAULT_HERO_COST_BONUSES),
      empiricalShare: { weapon: 0.4, vitality: 0.4, spirit: 0.2 },
    }

    const insights = buildMatchInsights({
      threat: makeThreat({ healThreat: 'high', spiritThreat: 'low', ccThreat: 'low' }),
      actualBuild: [
        {
          item: healbane,
          boughtAtS: 600,
          soldAtS: null,
          stage: 'early',
          status: 'keep',
          metaWinRate: 52,
          pickRatePct: 20,
          marginalImpact: 0.4,
          note: 'Хороший выбор',
        },
      ],
      recommendedBuild: [],
      investments,
      heroName: 'Vindicta',
      soldMidGameTags: new Set(),
      allCandidatesById: new Map(),
    })

    const antiHeal = insights.find(i => i.id === 'anti-heal')
    expect(antiHeal).toBeDefined()
    expect(antiHeal!.severity).toBe('low')
    expect(antiHeal!.suggestedItems).toEqual([])
  })
})
