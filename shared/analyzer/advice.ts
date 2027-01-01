import type {
  AbilitiesCoachingSection,
  ActualBuildItem,
  BuildEfficiencyBreakdown,
  BuildInsight,
  CatalogItem,
  CoachingActionItem,
  CoachingHabitContext,
  CombatCoachingSection,
  DeadlockSemanticIcons,
  EconomyCoachingSection,
  InvestmentComparisonSummary,
  LaningCoachingSection,
  PlayerHeroBaseline,
  PositioningCoachingSection,
  RecommendedItem,
  TacticalTag,
  ThreatProfile,
} from '../types/deadlock'
import type { CandidateItem } from './optimizer'
import {
  BURST_DEATH_WARN_COUNT,
  FALLOFF_MAX_WARN_PCT,
  INVESTMENT_SPIKE_4800,
  ITEM_CHURN_LOST_SOULS_WARN,
  ITEM_CHURN_SOLD_COUNT_WARN,
  PARRY_MISS_WARN_COUNT,
  UNSPENT_AP_WARN,
} from '../constants/analysis-thresholds'
import { formatSharedNumber, translateAnalyzer } from '../i18n'
import { clamp } from '../utils/math'
import { formatMinSec } from '../utils/time'
import { getItemTags } from './item-tags'
import { COUNTER_INDEX, SLOT_TYPES } from './optimizer'
import { getSlotLabel } from './player-helpers'

interface RankedAdviceCandidate extends CoachingActionItem {
  rankScore: number
}

interface BuildInsightContext {
  threat: ThreatProfile
  actualBuild: ActualBuildItem<CatalogItem>[]
  recommendedBuild: RecommendedItem<CatalogItem>[]
  investments: InvestmentComparisonSummary
  heroName: string
  soldMidGameTags: Set<TacticalTag>
  durationS?: number
  isBrawlMode?: boolean
  allCandidatesById?: Map<number, CandidateItem>
}

function findEarliestActualBuyTimeForTag(
  actualBuild: ActualBuildItem<CatalogItem>[],
  tag: TacticalTag,
): number | null {
  let earliest: number | null = null
  for (const entry of actualBuild) {
    if (!getItemTags(entry.item).includes(tag))
      continue
    if (earliest === null || entry.boughtAtS < earliest)
      earliest = entry.boughtAtS
  }
  return earliest
}

function hasActualTag(actualBuild: ActualBuildItem<CatalogItem>[], tag: TacticalTag): boolean {
  return actualBuild.some(i => getItemTags(i.item).includes(tag))
}

function pickSuggestedItemsForTag(
  ctx: BuildInsightContext,
  tag: TacticalTag,
  limit = 3,
): CatalogItem[] {
  const fromRecommended = ctx.recommendedBuild
    .filter(r => r.tags.includes(tag))
    .map(r => r.item)
  if (fromRecommended.length >= limit || !ctx.allCandidatesById)
    return fromRecommended.slice(0, limit)

  const seen = new Set(fromRecommended.map(i => i.id))
  const tagIdx = tag === 'sustain_source'
    ? -1
    : COUNTER_INDEX[tag]
  const fallback = [
    ...ctx.allCandidatesById.values(),
  ]
    .filter(c => !seen.has(c.item.id) && c.rawTags.includes(tag))
    .sort((a, b) => {
      const wA = tagIdx >= 0
        ? a.tagVec[tagIdx]!
        : 0
      const wB = tagIdx >= 0
        ? b.tagVec[tagIdx]!
        : 0
      return (wB + b.intrinsicValue * 0.2) - (wA + a.intrinsicValue * 0.2)
    })
    .map(c => c.item)

  return [
    ...fromRecommended,
    ...fallback,
  ].slice(0, limit)
}

function buildSpike4800Insight(ctx: BuildInsightContext): BuildInsight | null {
  if (ctx.isBrawlMode)
    return null

  const missedSlots = SLOT_TYPES.filter((slot) => {
    const act = ctx.investments.actual[slot]
    const rec = ctx.investments.recommended[slot]
    return act.inDeadZoneBefore4800 && rec.hitSpike4800
  })
  if (missedSlots.length === 0)
    return null

  const first = missedSlots[0]!
  if (missedSlots.length === 1) {
    const act = ctx.investments.actual[first]
    const missing = INVESTMENT_SPIKE_4800 - act.souls
    const gain = Math.max(0, act.spike4800Bonus - act.bonusValue)
    return {
      id: `spike-4800-${first}`,
      severity: 'high',
      category: 'investment',
      iconKey: first,
      title: translateAnalyzer('advice.insights.spikeSingleTitle', {
        missing: formatSharedNumber(missing),
        slot: getSlotLabel(first),
      }),
      detail: translateAnalyzer('advice.insights.spikeSingleDetail', {
        souls: formatSharedNumber(act.souls),
        bonus: act.bonusValue,
        unit: act.bonusUnit,
        spike: act.spike4800Bonus,
        gain,
      }),
      suggestedItems: ctx.recommendedBuild
        .filter(r => r.item.slotType === first && !r.wasBought)
        .map(r => r.item)
        .slice(0, 2),
    }
  }

  const slotNames = missedSlots.map(s => getSlotLabel(s)).join(translateAnalyzer('advice.insights.spikeJoiner'))
  const details = missedSlots.map((slot) => {
    const act = ctx.investments.actual[slot]
    const missing = INVESTMENT_SPIKE_4800 - act.souls
    const gain = Math.max(0, act.spike4800Bonus - act.bonusValue)
    return translateAnalyzer('advice.insights.spikeMultiPart', {
      slot: getSlotLabel(slot),
      missing: formatSharedNumber(missing),
      gain,
      unit: act.bonusUnit,
    })
  })
  const missedSet = new Set(missedSlots)
  return {
    id: `spike-4800-${first}`,
    severity: 'high',
    category: 'investment',
    iconKey: first,
    title: translateAnalyzer('advice.insights.spikeMultiTitle', { slots: slotNames }),
    detail: translateAnalyzer('advice.insights.spikeMultiDetail', {
      details: details.join('; '),
    }),
    suggestedItems: ctx.recommendedBuild
      .filter(r => missedSet.has(r.item.slotType) && !r.wasBought)
      .map(r => r.item)
      .slice(0, 3),
  }
}

function buildFocusBehindInsight(ctx: BuildInsightContext): BuildInsight | null {
  const { threat } = ctx
  if (threat.context.focusPressure < 1.3 || threat.context.economyState !== 'behind')
    return null

  const dominantTag: TacticalTag = threat.incomingDamage.spiritPct >= threat.incomingDamage.bulletPct
    ? 'spirit_defense'
    : 'bullet_defense'
  if (hasActualTag(ctx.actualBuild, dominantTag))
    return null

  return {
    id: 'focus-behind',
    severity: 'high',
    category: 'defense',
    iconKey: dominantTag === 'spirit_defense'
      ? 'spiritResist'
      : 'bulletResist',
    title: translateAnalyzer('advice.insights.focusBehindTitle', {
      pressure: threat.context.focusPressure,
      diff: threat.context.netWorthDiffPct,
    }),
    detail: translateAnalyzer('advice.insights.focusBehindDetail'),
    suggestedItems: pickSuggestedItemsForTag(ctx, dominantTag),
  }
}

function buildPrimaryInvestmentGapInsight(ctx: BuildInsightContext): BuildInsight | null {
  if (ctx.isBrawlMode)
    return null
  const dominantSlot = SLOT_TYPES.reduce((best, s) =>
    ctx.investments.recommended[s].souls > ctx.investments.recommended[best].souls
      ? s
      : best,
  )
  const actPrimary = ctx.investments.actual[dominantSlot]
  const recPrimary = ctx.investments.recommended[dominantSlot]
  if (recPrimary.souls - actPrimary.souls < 6400)
    return null

  return {
    id: 'primary-invest-gap',
    severity: 'medium',
    category: 'investment',
    iconKey: dominantSlot,
    title: translateAnalyzer('advice.insights.primaryGapTitle', {
      slot: getSlotLabel(dominantSlot),
      hero: ctx.heroName,
    }),
    detail: translateAnalyzer('advice.insights.primaryGapDetail', {
      actSouls: formatSharedNumber(actPrimary.souls),
      actBonus: actPrimary.bonusValue,
      actUnit: actPrimary.bonusUnit,
      recSouls: formatSharedNumber(recPrimary.souls),
      recBonus: recPrimary.bonusValue,
      recUnit: recPrimary.bonusUnit,
    }),
    suggestedItems: ctx.recommendedBuild
      .filter(r => r.item.slotType === dominantSlot && !r.wasBought)
      .map(r => r.item)
      .slice(0, 3),
  }
}

const DEFENSE_INSIGHT_SPECS = {
  spirit: {
    id: 'spirit-defense',
    tag: 'spirit_defense' as TacticalTag,
    iconKey: 'spiritResist' as keyof DeadlockSemanticIcons,
    label: 'Spirit',
    coveredTitleKey: 'advice.insights.spiritCoveredTitle',
    coveredDamageLabelKey: 'advice.insights.spiritCoveredLabel',
    uncoveredDamageSuffixKey: 'advice.insights.spiritUncoveredSuffix',
  },
  bullet: {
    id: 'bullet-defense',
    tag: 'bullet_defense' as TacticalTag,
    iconKey: 'bulletResist' as keyof DeadlockSemanticIcons,
    label: 'Bullet',
    coveredTitleKey: 'advice.insights.bulletCoveredTitle',
    coveredDamageLabelKey: 'advice.insights.bulletCoveredLabel',
    uncoveredDamageSuffixKey: 'advice.insights.bulletUncoveredSuffix',
  },
} as const

function buildSingleDefenseInsight(
  ctx: BuildInsightContext,
  kind: 'spirit' | 'bullet',
): BuildInsight {
  const spec = DEFENSE_INSIGHT_SPECS[kind]
  const { threat, actualBuild } = ctx
  const covered = hasActualTag(actualBuild, spec.tag)
  const pct = kind === 'spirit'
    ? threat.incomingDamage.spiritPct
    : threat.incomingDamage.bulletPct
  const dmg = kind === 'spirit'
    ? threat.incomingDamage.spirit
    : threat.incomingDamage.bullet
  const severity = kind === 'spirit'
    ? threat.severities.spiritThreat
    : threat.severities.bulletThreat

  return {
    id: spec.id,
    severity: covered
      ? 'low'
      : severity,
    category: 'defense',
    iconKey: spec.iconKey,
    title: covered
      ? translateAnalyzer(spec.coveredTitleKey)
      : translateAnalyzer('advice.insights.defenseUncoveredTitle', { pct, label: spec.label }),
    detail: covered
      ? translateAnalyzer('advice.insights.defenseCoveredDetail', {
          label: translateAnalyzer(spec.coveredDamageLabelKey),
          pct,
        })
      : translateAnalyzer('advice.insights.defenseUncoveredDetail', {
          dmg: formatSharedNumber(dmg),
          suffix: translateAnalyzer(spec.uncoveredDamageSuffixKey),
        }),
    suggestedItems: covered
      ? []
      : pickSuggestedItemsForTag(ctx, spec.tag),
  }
}

function buildIncomingDefenseInsight(ctx: BuildInsightContext): BuildInsight | null {
  const { bulletPct, spiritPct, total } = ctx.threat.incomingDamage
  // Guard balanced 40/40+ hybrid incoming damage without any defensive slot first
  if (bulletPct >= 38 && spiritPct >= 38 && Math.abs(bulletPct - spiritPct) < 8 && total >= 16000) {
    const hasAnyResist = hasActualTag(ctx.actualBuild, 'bullet_defense') || hasActualTag(ctx.actualBuild, 'spirit_defense')
    if (!hasAnyResist) {
      const targetTag: TacticalTag = spiritPct >= bulletPct
        ? 'spirit_defense'
        : 'bullet_defense'
      return {
        id: 'hybrid-defense',
        severity: 'medium',
        category: 'defense',
        iconKey: 'vitality',
        title: translateAnalyzer('advice.insights.hybridDefenseTitle', { bullet: bulletPct, spirit: spiritPct }),
        detail: translateAnalyzer('advice.insights.hybridDefenseDetail', {
          total: formatSharedNumber(total),
        }),
        suggestedItems: pickSuggestedItemsForTag(ctx, targetTag),
      }
    }
  }
  // Aligned with threat-profile.ts medium severity threshold (42%)
  if (spiritPct >= 42 && spiritPct >= bulletPct)
    return buildSingleDefenseInsight(ctx, 'spirit')
  if (bulletPct >= 42)
    return buildSingleDefenseInsight(ctx, 'bullet')
  return null
}

function buildAntiHealInsight(ctx: BuildInsightContext): BuildInsight | null {
  const { threat, actualBuild, soldMidGameTags, durationS = 1800 } = ctx
  if (threat.severities.healThreat === 'low')
    return null

  const earliestBuyS = findEarliestActualBuyTimeForTag(actualBuild, 'anti_heal')
  const covered = earliestBuyS !== null
  const boughtVeryLate = covered && threat.severities.healThreat === 'high' && durationS >= 1500 && earliestBuyS >= 1320
  const hadEarlier = !covered && soldMidGameTags.has('anti_heal')

  if (boughtVeryLate) {
    return {
      id: 'anti-heal',
      severity: 'medium',
      category: 'counter',
      iconKey: 'antiHeal',
      title: translateAnalyzer('advice.insights.antiHealLateTitle', {
        time: formatMinSec(earliestBuyS),
      }),
      detail: translateAnalyzer('advice.insights.antiHealLateDetail', {
        hpm: formatSharedNumber(threat.enemyHealingPerMin),
      }),
      suggestedItems: [],
    }
  }

  return {
    id: 'anti-heal',
    severity: covered || hadEarlier
      ? 'low'
      : threat.severities.healThreat,
    category: 'counter',
    iconKey: 'antiHeal',
    title: covered
      ? translateAnalyzer('advice.insights.antiHealCoveredTitle')
      : hadEarlier
        ? translateAnalyzer('advice.insights.antiHealSoldTitle')
        : translateAnalyzer('advice.insights.antiHealNeedTitle', {
            hpm: formatSharedNumber(threat.enemyHealingPerMin),
          }),
    detail: covered
      ? translateAnalyzer('advice.insights.antiHealCoveredDetail', {
          hpm: formatSharedNumber(threat.enemyHealingPerMin),
        })
      : hadEarlier
        ? translateAnalyzer('advice.insights.antiHealSoldDetail', {
            hpm: formatSharedNumber(threat.enemyHealingPerMin),
          })
        : translateAnalyzer('advice.insights.antiHealNeedDetail', {
            total: formatSharedNumber(threat.enemyHealingTotal),
          }),
    suggestedItems: covered
      ? []
      : pickSuggestedItemsForTag(ctx, 'anti_heal'),
  }
}

function buildAntiCcInsight(ctx: BuildInsightContext): BuildInsight | null {
  const { threat, actualBuild, durationS = 1800 } = ctx
  if (threat.severities.ccThreat === 'low')
    return null

  const earliestBuyS = findEarliestActualBuyTimeForTag(actualBuild, 'anti_cc')
  const covered = earliestBuyS !== null
  const boughtVeryLate = covered && threat.severities.ccThreat === 'high' && durationS >= 1500 && earliestBuyS >= 1500
  const topCcText = threat.enemyCcSeconds.topTypes
    .slice(0, 2)
    .map(t => translateAnalyzer('advice.insights.ccTypeItem', { label: t.label, seconds: t.seconds }))
    .join(', ')

  if (boughtVeryLate) {
    return {
      id: 'anti-cc',
      severity: 'medium',
      category: 'counter',
      iconKey: 'stun',
      title: translateAnalyzer('advice.insights.antiCcLateTitle', {
        time: formatMinSec(earliestBuyS),
      }),
      detail: translateAnalyzer('advice.insights.antiCcLateDetail', {
        cc: threat.enemyCcSeconds.hardCc,
        types: topCcText || 'CC',
      }),
      suggestedItems: [],
    }
  }

  return {
    id: 'anti-cc',
    severity: covered ? 'low' : threat.severities.ccThreat,
    category: 'counter',
    iconKey: 'stun',
    title: covered
      ? translateAnalyzer('advice.insights.antiCcCoveredTitle')
      : translateAnalyzer('advice.insights.antiCcNeedTitle', { cc: threat.enemyCcSeconds.hardCc }),
    detail: covered
      ? translateAnalyzer('advice.insights.antiCcCoveredDetail', {
          types: topCcText || translateAnalyzer('advice.insights.antiCcSecondsFallback', { cc: threat.enemyCcSeconds.hardCc }),
        })
      : translateAnalyzer('advice.insights.antiCcNeedDetail', {
          types: topCcText || translateAnalyzer('advice.insights.antiCcFallbackTypes'),
        }),
    suggestedItems: covered
      ? []
      : pickSuggestedItemsForTag(ctx, 'anti_cc'),
  }
}

function buildAntiMobilityInsight(ctx: BuildInsightContext): BuildInsight | null {
  const { threat, actualBuild } = ctx
  if (threat.severities.mobilityThreat !== 'high')
    return null
  if (hasActualTag(actualBuild, 'anti_mobility'))
    return null

  const suggested = pickSuggestedItemsForTag(ctx, 'anti_mobility')
  if (suggested.length === 0)
    return null

  return {
    id: 'anti-mobility',
    severity: 'medium',
    category: 'counter',
    iconKey: 'knockdown',
    title: translateAnalyzer(
      'advice.insights.antiMobilityTitle',
      {
        count: formatSharedNumber(threat.enemyMobilityThreats),
      },
      threat.enemyMobilityThreats,
    ),
    detail: translateAnalyzer('advice.insights.antiMobilityDetail'),
    suggestedItems: suggested,
  }
}

function buildMeleeDefenseInsight(ctx: BuildInsightContext): BuildInsight | null {
  const { threat, actualBuild } = ctx
  if (threat.incomingDamage.meleePct < 22 || threat.incomingDamage.melee < 4500)
    return null
  if (hasActualTag(actualBuild, 'melee_defense'))
    return null

  return {
    id: 'melee-defense',
    severity: threat.incomingDamage.meleePct >= 30
      ? 'high'
      : 'medium',
    category: 'defense',
    iconKey: 'meleeDamage',
    title: translateAnalyzer('advice.insights.meleeDefenseTitle', { pct: threat.incomingDamage.meleePct }),
    detail: translateAnalyzer('advice.insights.meleeDefenseDetail', {
      dmg: formatSharedNumber(threat.incomingDamage.melee),
    }),
    suggestedItems: pickSuggestedItemsForTag(ctx, 'melee_defense'),
  }
}

function resolvePreferredShredTag(threat: ThreatProfile): TacticalTag {
  if (threat.outgoingDamage.dominantType === 'spirit')
    return 'spirit_shred'
  if (threat.outgoingDamage.dominantType === 'bullet')
    return 'bullet_shred'
  const sItems = threat.enemyDefenses.spiritResistItems
  const bItems = threat.enemyDefenses.bulletResistItems
  const sPct = threat.enemyDefenses.weightedSpiritResistPct ?? 0
  const bPct = threat.enemyDefenses.weightedBulletResistPct ?? 0
  if (sItems > bItems || (sItems === bItems && sPct > bPct))
    return 'spirit_shred'
  return 'bullet_shred'
}

function buildArmorShredInsight(ctx: BuildInsightContext): BuildInsight | null {
  const { threat, actualBuild } = ctx
  if (threat.severities.armorShredNeed === 'low')
    return null

  const shredTag = resolvePreferredShredTag(threat)
  const covered = hasActualTag(actualBuild, shredTag)
    || (threat.outgoingDamage.dominantType === 'hybrid'
      && (hasActualTag(actualBuild, 'bullet_shred') || hasActualTag(actualBuild, 'spirit_shred')))
  const count = shredTag === 'spirit_shred'
    ? threat.enemyDefenses.spiritResistItems
    : threat.enemyDefenses.bulletResistItems
  const isAllySkewed
    = (shredTag === 'bullet_shred' && threat.context.allyDamageSplit.skewedType === 'bullet')
      || (shredTag === 'spirit_shred' && threat.context.allyDamageSplit.skewedType === 'spirit')
  const allySkewNote = isAllySkewed
    ? translateAnalyzer('advice.insights.armorShredAllyNote')
    : ''

  return {
    id: 'armor-shred',
    severity: covered ? 'low' : threat.severities.armorShredNeed,
    category: 'offense',
    iconKey: shredTag === 'spirit_shred'
      ? 'spiritDamage'
      : 'bulletDamage',
    title: covered
      ? translateAnalyzer('advice.insights.armorShredCoveredTitle')
      : translateAnalyzer('advice.insights.armorShredNeedTitle', {
          count: formatSharedNumber(count),
        }, count),
    detail: covered
      ? translateAnalyzer('advice.insights.armorShredCoveredDetail', { count }, count)
      : translateAnalyzer('advice.insights.armorShredNeedDetail', { allyNote: allySkewNote }),
    suggestedItems: covered
      ? []
      : pickSuggestedItemsForTag(ctx, shredTag),
  }
}

const INSIGHT_SEVERITY_RANK: Record<BuildInsight['severity'], number> = {
  high: 0,
  medium: 1,
  low: 2,
}

/**
 * Generates build & threat insights using calibrated 4.8k spike math, counter timing checks,
 * and pool-backed suggestions.
 */
export function buildMatchInsights(params: BuildInsightContext): BuildInsight[] {
  const candidates = [
    buildSpike4800Insight(params),
    buildFocusBehindInsight(params),
    buildPrimaryInvestmentGapInsight(params),
    buildIncomingDefenseInsight(params),
    buildMeleeDefenseInsight(params),
    buildAntiHealInsight(params),
    buildAntiCcInsight(params),
    buildAntiMobilityInsight(params),
    buildArmorShredInsight(params),
  ].filter((ins): ins is BuildInsight => ins !== null)

  if (candidates.length === 0) {
    candidates.push({
      id: 'balanced-match',
      severity: 'low',
      category: 'summary',
      iconKey: 'weapon',
      title: translateAnalyzer('advice.insights.balancedTitle'),
      detail: translateAnalyzer('advice.insights.balancedDetail'),
      suggestedItems: params.recommendedBuild
        .filter(r => !r.wasBought)
        .map(r => r.item)
        .slice(0, 3),
    })
  }

  // Sort by severity (stable) before truncating so high-severity alerts are never dropped by low-severity praise
  return [...candidates]
    .sort((a, b) => INSIGHT_SEVERITY_RANK[a.severity] - INSIGHT_SEVERITY_RANK[b.severity])
    .slice(0, 6)
}

function makeHabitBadge(isRecurring: boolean, matchesPlayed: number): CoachingHabitContext {
  return isRecurring
    ? {
        kind: 'recurring',
        label: translateAnalyzer('advice.actions.habitRecurring', { matches: matchesPlayed }),
      }
    : {
        kind: 'isolated',
        label: translateAnalyzer('advice.actions.habitIsolated'),
      }
}

function formatSignedLaneDiff(laneDiffAt9m: number | null): string {
  if (laneDiffAt9m === null)
    return translateAnalyzer('advice.actions.laneDiffFallback')
  const sign = laneDiffAt9m >= 0
    ? '+'
    : ''
  return translateAnalyzer('advice.actions.laneDiffSigned', { diff: `${sign}${formatSharedNumber(laneDiffAt9m)}` })
}

function describeLanePressure(threat: ThreatProfile): string {
  const lt = threat.context.laneThreat
  if (lt.hasHighSustain)
    return translateAnalyzer('advice.actions.lanePressureSustain')
  if (lt.meleePct >= 22)
    return translateAnalyzer('advice.actions.lanePressureMelee', { pct: lt.meleePct })
  if (lt.spiritPct >= 52)
    return translateAnalyzer('advice.actions.lanePressureSpirit', { pct: lt.spiritPct })
  if (lt.bulletPct >= 52)
    return translateAnalyzer('advice.actions.lanePressureBullet', { pct: lt.bulletPct })
  return translateAnalyzer('advice.actions.lanePressureDefault')
}

function collectLaningActions(
  laning: LaningCoachingSection,
  threatProfile: ThreatProfile,
  boughtEarlyDefensiveT1: boolean,
  isBrawlMode: boolean,
  out: RankedAdviceCandidate[],
): void {
  if (isBrawlMode)
    return

  if (laning.verdict === 'lost' || (laning.verdict !== 'won' && laning.earlyDeaths >= 2)) {
    const signedDiff = formatSignedLaneDiff(laning.laneDiffAt9m)
    const deathsText = laning.earlyDeaths > 0
      ? translateAnalyzer('advice.actions.earlyDeathsPrefix', {
          count: formatSharedNumber(laning.earlyDeaths),
        }, laning.earlyDeaths)
      : ''
    const oppNames = laning.laneOpponents.slice(0, 2).join(' + ')
    const oppPrefix = oppNames
      ? translateAnalyzer('advice.actions.laneOppPrefix', { opps: oppNames })
      : ''
    const pressureNote = describeLanePressure(threatProfile)
    const rec = boughtEarlyDefensiveT1
      ? translateAnalyzer('advice.actions.laneRecWithT1', { pressure: pressureNote })
      : translateAnalyzer('advice.actions.laneRecNoT1', { pressure: pressureNote })

    out.push({
      id: 'action-laning',
      dimension: 'laning',
      priority: 'high',
      title: oppNames
        ? translateAnalyzer('advice.actions.laneTitleOpp', { opps: oppNames })
        : translateAnalyzer('advice.actions.laneTitleGeneric'),
      evidence: `${oppPrefix}${signedDiff}${deathsText}.`,
      recommendation: rec,
      impactLabel: translateAnalyzer('advice.actions.laneImpact'),
      rankScore: 86 + laning.earlyDeaths * 8,
    })
  }

  // Evaluate real wave soul income (`goldLaneCreep + orbs`) against hero rank benchmark (immune to 2v2 duo CS split!)
  if (
    laning.laneGoldAt9m !== null
    && laning.laneGoldAt9m !== undefined
    && laning.benchLaneGoldAt9m !== null
    && laning.benchLaneGoldAt9m !== undefined
    && laning.benchLaneGoldAt9m >= 2500
    && laning.laneGoldAt9m < laning.benchLaneGoldAt9m * 0.78
  ) {
    const deficit = laning.benchLaneGoldAt9m - laning.laneGoldAt9m
    const pct = Math.round((laning.laneGoldAt9m / laning.benchLaneGoldAt9m) * 100)
    out.push({
      id: 'action-lane-gold',
      dimension: 'laning',
      priority: deficit >= 1800
        ? 'high'
        : 'medium',
      title: translateAnalyzer('advice.actions.laneGoldTitle', { pct }),
      evidence: translateAnalyzer('advice.actions.laneGoldEvidence', {
        actual: formatSharedNumber(laning.laneGoldAt9m),
        bench: formatSharedNumber(laning.benchLaneGoldAt9m),
      }),
      recommendation: translateAnalyzer('advice.actions.laneGoldRec'),
      impactLabel: translateAnalyzer('advice.actions.laneGoldImpact', {
        deficit: formatSharedNumber(deficit),
      }),
      rankScore: 70 + clamp(deficit / 110, 0, 18),
    })
  }
}

function buildFarmPaceRecommendation(economy: EconomyCoachingSection): { evidence: string, recommendation: string } {
  const severityText = economy.netWorthZScore !== null && economy.netWorthZScore <= -1.2
    ? translateAnalyzer('advice.actions.farmSeveritySevere')
    : translateAnalyzer('advice.actions.farmSeverityNotable')
  const worst = economy.sourceDiagnoses?.find(d => d.diff <= -1000)
  if (!worst) {
    return {
      evidence: translateAnalyzer('advice.actions.farmNoWorstEvidence', { severity: severityText }),
      recommendation: translateAnalyzer('advice.actions.farmNoWorstRec'),
    }
  }
  const sourceAdviceKeys: Record<string, string> = {
    lane: 'advice.actions.farmSourceLane',
    neutrals: 'advice.actions.farmSourceNeutrals',
    objectives: 'advice.actions.farmSourceObjectives',
    breakables: 'advice.actions.farmSourceBreakables',
    deathLoss: 'advice.actions.farmSourceDeathLoss',
  }
  return {
    evidence: translateAnalyzer('advice.actions.farmWorstEvidence', {
      severity: severityText,
      label: worst.label,
      diff: formatSharedNumber(worst.diff),
    }),
    recommendation: translateAnalyzer(sourceAdviceKeys[worst.source] ?? 'advice.actions.farmSourceDefault'),
  }
}

function collectUnspentGoldAction(
  economy: EconomyCoachingSection,
  durationMin: number,
  out: RankedAdviceCandidate[],
): void {
  const durationFloor = clamp(Math.round(1700 + durationMin * 25), 1950, 2700)
  const lobbyThreshold = economy.lobbyAvgUnspentSouls !== null
    ? Math.max(durationFloor, Math.round(economy.lobbyAvgUnspentSouls * 1.25 + 250))
    : Math.max(2400, durationFloor)

  if (economy.avgUnspentSouls === null || economy.avgUnspentSouls < lobbyThreshold)
    return

  const lobbyNote = economy.lobbyAvgUnspentSouls !== null
    ? translateAnalyzer('advice.actions.unspentLobbyNote', {
        median: formatSharedNumber(economy.lobbyAvgUnspentSouls),
      })
    : ''
  out.push({
    id: 'action-unspent-gold',
    dimension: 'economy',
    priority: economy.avgUnspentSouls >= 3300
      ? 'high'
      : 'medium',
    title: translateAnalyzer('advice.actions.unspentTitle', {
      avg: formatSharedNumber(economy.avgUnspentSouls),
    }),
    evidence: translateAnalyzer('advice.actions.unspentEvidence', {
      avg: formatSharedNumber(economy.avgUnspentSouls),
      lobbyNote,
    }),
    recommendation: translateAnalyzer('advice.actions.unspentRec'),
    impactLabel: translateAnalyzer('advice.actions.unspentImpact'),
    rankScore: 68 + clamp((economy.avgUnspentSouls - lobbyThreshold) / 60, 0, 20),
  })
}

function collectFarmAndPhaseActions(
  economy: EconomyCoachingSection,
  isBrawlMode: boolean,
  playerBaseline: PlayerHeroBaseline | null,
  out: RankedAdviceCandidate[],
): void {
  if (economy.netWorthZScore !== null && economy.netWorthZScore <= -0.75) {
    const { evidence, recommendation } = buildFarmPaceRecommendation(economy)
    const habitContext = playerBaseline && economy.benchSoulsPerMin
      ? makeHabitBadge(playerBaseline.avgNetworthPerMin < economy.benchSoulsPerMin * 0.92, playerBaseline.matchesPlayed)
      : undefined
    const farmTitle = economy.benchSoulsPerMin !== null
      ? translateAnalyzer('advice.actions.farmTitleBench', {
          spm: formatSharedNumber(economy.soulsPerMin),
          bench: formatSharedNumber(economy.benchSoulsPerMin),
        })
      : translateAnalyzer('advice.actions.farmTitlePlain', {
          spm: formatSharedNumber(economy.soulsPerMin),
        })
    out.push({
      id: 'action-farm-pace',
      dimension: 'economy',
      priority: 'high',
      title: farmTitle,
      evidence,
      recommendation,
      impactLabel: translateAnalyzer('advice.actions.farmImpact'),
      habitContext,
      rankScore: 84 + Math.abs(economy.netWorthZScore) * 10,
    })
  }

  if (!isBrawlMode && economy.phaseTrend === 'fell_off' && typeof economy.laneToMidDelta === 'number') {
    out.push({
      id: 'action-phase-dropoff',
      dimension: 'economy',
      priority: 'medium',
      title: translateAnalyzer('advice.actions.phaseDropoffTitle', {
        delta: formatSharedNumber(economy.laneToMidDelta),
      }),
      evidence: translateAnalyzer('advice.actions.phaseDropoffEvidence'),
      recommendation: translateAnalyzer('advice.actions.phaseDropoffRec'),
      impactLabel: translateAnalyzer('advice.actions.phaseDropoffImpact'),
      rankScore: 76,
    })
  }
}

function collectBuffAndChurnActions(
  economy: EconomyCoachingSection,
  durationMin: number,
  isBrawlMode: boolean,
  playerBaseline: PlayerHeroBaseline | null,
  out: RankedAdviceCandidate[],
): void {
  if (!isBrawlMode && economy.benchPermanentBuffs !== null && economy.benchPermanentBuffs >= 5 && economy.permanentBuffsCount <= economy.benchPermanentBuffs * 0.55) {
    const playerBuffsPerMin = playerBaseline?.avgPermanentBuffsPerMin ?? null
    const benchBuffsPerMin = economy.benchPermanentBuffs / durationMin
    const habitContext = playerBaseline && playerBuffsPerMin !== null
      ? makeHabitBadge(playerBuffsPerMin < benchBuffsPerMin * 0.72, playerBaseline.matchesPlayed)
      : undefined
    out.push({
      id: 'action-permanent-buffs',
      dimension: 'economy',
      priority: 'medium',
      title: translateAnalyzer('advice.actions.buffsTitle', {
        actual: economy.permanentBuffsCount,
        bench: economy.benchPermanentBuffs,
      }),
      evidence: translateAnalyzer('advice.actions.buffsEvidence', { bench: economy.benchPermanentBuffs }),
      recommendation: translateAnalyzer('advice.actions.buffsRec'),
      impactLabel: translateAnalyzer('advice.actions.buffsImpact'),
      habitContext,
      rankScore: 65 + clamp((economy.benchPermanentBuffs - economy.permanentBuffsCount) * 2.2, 0, 14),
    })
  }

  const sold = economy.itemChurnSoldCount ?? 0
  const lost = economy.itemChurnLostSouls ?? 0
  if (lost >= ITEM_CHURN_LOST_SOULS_WARN || sold >= ITEM_CHURN_SOLD_COUNT_WARN) {
    const soldNamesNote = economy.itemChurnSoldNames && economy.itemChurnSoldNames.length > 0
      ? ` (${economy.itemChurnSoldNames.join(', ')})`
      : ''
    out.push({
      id: 'action-item-churn',
      dimension: 'economy',
      priority: lost >= 3200
        ? 'high'
        : 'medium',
      title: translateAnalyzer('advice.actions.churnTitle', {
        lost: formatSharedNumber(lost),
      }),
      evidence: translateAnalyzer('advice.actions.churnEvidence', {
        count: formatSharedNumber(sold),
        names: soldNamesNote,
      }, sold),
      recommendation: translateAnalyzer('advice.actions.churnRec'),
      impactLabel: translateAnalyzer('advice.actions.churnImpact', {
        lost: formatSharedNumber(lost),
      }),
      rankScore: 71 + clamp(lost / 350, 0, 14),
    })
  }
}

function collectEconomyActions(
  economy: EconomyCoachingSection,
  durationS: number,
  isBrawlMode: boolean,
  playerBaseline: PlayerHeroBaseline | null,
  out: RankedAdviceCandidate[],
): void {
  const durationMin = Math.max(1, durationS / 60)
  collectUnspentGoldAction(economy, durationMin, out)
  collectFarmAndPhaseActions(economy, isBrawlMode, playerBaseline, out)
  collectBuffAndChurnActions(economy, durationMin, isBrawlMode, playerBaseline, out)
}

function collectCombatActions(
  combat: CombatCoachingSection,
  threatProfile: ThreatProfile,
  durationS: number,
  isBrawlMode: boolean,
  playerBaseline: PlayerHeroBaseline | null,
  out: RankedAdviceCandidate[],
): void {
  const durationMin = Math.max(1, durationS / 60)

  // Strict blowout guard: only advise objective pressure when team had objective windows
  if (
    !isBrawlMode
    && combat.benchBossDamage !== null
    && combat.benchBossDamage >= 3000
    && combat.teamBossDamage >= 12000
    && combat.bossDamage < combat.benchBossDamage * 0.55
  ) {
    const benchObjPerMin = combat.benchBossDamage / durationMin
    const habitContext = playerBaseline
      ? makeHabitBadge(playerBaseline.avgObjDamagePerMin < benchObjPerMin * 0.72, playerBaseline.matchesPlayed)
      : undefined
    out.push({
      id: 'action-objective-damage',
      dimension: 'combat',
      priority: combat.bossDamage < combat.benchBossDamage * 0.35
        ? 'high'
        : 'medium',
      title: translateAnalyzer('advice.actions.objDamageTitle', {
        actual: formatSharedNumber(combat.bossDamage),
        bench: formatSharedNumber(combat.benchBossDamage),
      }),
      evidence: translateAnalyzer('advice.actions.objDamageEvidence', {
        share: combat.bossDamageSharePct,
        bench: formatSharedNumber(combat.benchBossDamage),
      }),
      recommendation: translateAnalyzer('advice.actions.objDamageRec'),
      impactLabel: translateAnalyzer('advice.actions.objDamageImpact'),
      habitContext,
      rankScore: 77 + clamp((1 - combat.bossDamage / combat.benchBossDamage) * 14, 0, 12),
    })
  }

  // Guard split-pushers: only flag low KP if objective pressure is ALSO low
  const hasGoodObjectiveImpact = !isBrawlMode && combat.benchBossDamage !== null && combat.bossDamage >= combat.benchBossDamage * 0.9
  if (combat.killParticipationPct < 36 && !hasGoodObjectiveImpact && combat.damageSharePct < 15) {
    out.push({
      id: 'action-low-combat-impact',
      dimension: 'combat',
      priority: 'medium',
      title: translateAnalyzer('advice.actions.lowCombatTitle', { kp: combat.killParticipationPct }),
      evidence: translateAnalyzer('advice.actions.lowCombatEvidence', {
        kp: combat.killParticipationPct,
        share: combat.damageSharePct,
      }),
      recommendation: translateAnalyzer('advice.actions.lowCombatRec'),
      impactLabel: translateAnalyzer('advice.actions.lowCombatImpact'),
      rankScore: 73,
    })
  }

  if (combat.falloffApplicable && combat.maxFalloffPct !== null && combat.maxFalloffPct >= FALLOFF_MAX_WARN_PCT) {
    out.push({
      id: 'action-gun-falloff',
      dimension: 'combat',
      priority: 'medium',
      title: translateAnalyzer('advice.actions.falloffTitle', { pct: combat.maxFalloffPct }),
      evidence: translateAnalyzer('advice.actions.falloffEvidence', { pct: combat.maxFalloffPct }),
      recommendation: translateAnalyzer('advice.actions.falloffRec'),
      impactLabel: translateAnalyzer('advice.actions.falloffImpact'),
      rankScore: 72,
    })
  }

  const parryTotal = combat.parrySuccess + combat.parryMiss
  if (combat.parryMiss >= PARRY_MISS_WARN_COUNT && parryTotal > 0 && combat.parrySuccess / parryTotal < 0.35) {
    out.push({
      id: 'action-parry-miss',
      dimension: 'combat',
      priority: 'medium',
      title: translateAnalyzer('advice.actions.parryMissTitle', {
        success: combat.parrySuccess,
        miss: combat.parryMiss,
      }),
      evidence: translateAnalyzer('advice.actions.parryMissEvidence'),
      recommendation: translateAnalyzer('advice.actions.parryMissRec'),
      impactLabel: translateAnalyzer('advice.actions.parryMissImpact'),
      rankScore: 68,
    })
  }
  else if (parryTotal === 0 && threatProfile.incomingDamage.meleePct >= 20 && threatProfile.incomingDamage.melee >= 4000) {
    out.push({
      id: 'action-parry-unused',
      dimension: 'combat',
      priority: 'medium',
      title: translateAnalyzer('advice.actions.parryUnusedTitle', { pct: threatProfile.incomingDamage.meleePct }),
      evidence: translateAnalyzer('advice.actions.parryUnusedEvidence', {
        dmg: formatSharedNumber(threatProfile.incomingDamage.melee),
      }),
      recommendation: translateAnalyzer('advice.actions.parryUnusedRec'),
      impactLabel: translateAnalyzer('advice.actions.parryUnusedImpact'),
      rankScore: 70,
    })
  }
}

function collectAbilityMaxAction(
  abilities: AbilitiesCoachingSection,
  isBrawlMode: boolean,
  out: RankedAdviceCandidate[],
): void {
  if (isBrawlMode)
    return
  const playerChoice = abilities.maxFirstRankings.find(r => r.isPlayerChoice)
  if (!playerChoice || !abilities.metaBestMaxFirst || playerChoice.abilityId === abilities.metaBestMaxFirst.abilityId)
    return

  const gap = Number((abilities.metaBestMaxFirst.winRatePct - playerChoice.winRatePct).toFixed(1))
  if (gap < 2.0)
    return

  out.push({
    id: 'action-ability-max',
    dimension: 'abilities',
    priority: gap >= 4.0
      ? 'high'
      : 'medium',
    title: translateAnalyzer('advice.actions.abilityMaxTitle', {
      best: abilities.metaBestMaxFirst.name,
      gap,
    }),
    evidence: translateAnalyzer('advice.actions.abilityMaxEvidence', {
      player: playerChoice.name,
      playerWr: playerChoice.winRatePct,
      best: abilities.metaBestMaxFirst.name,
      bestWr: abilities.metaBestMaxFirst.winRatePct,
    }),
    recommendation: translateAnalyzer('advice.actions.abilityMaxRec', { best: abilities.metaBestMaxFirst.name }),
    impactLabel: translateAnalyzer('advice.actions.abilityMaxImpact', { gap }),
    rankScore: 72 + gap * 4,
  })
}

function collectImbueAction(abilities: AbilitiesCoachingSection, out: RankedAdviceCandidate[]): void {
  const topImbue = abilities.imbueAudits?.[0]
  if (!topImbue || topImbue.wrGapPct < 3.0)
    return

  out.push({
    id: `action-imbue-${topImbue.itemId}`,
    dimension: 'abilities',
    priority: topImbue.wrGapPct >= 5.0
      ? 'high'
      : 'medium',
    title: translateAnalyzer('advice.actions.imbueTitle', {
      item: topImbue.itemName,
      best: topImbue.bestAbilityName,
    }),
    evidence: translateAnalyzer('advice.actions.imbueEvidence', {
      player: topImbue.playerAbilityName,
      playerWr: topImbue.playerWinRatePct ?? '',
      best: topImbue.bestAbilityName,
      bestWr: topImbue.bestWinRatePct,
      bestPick: topImbue.bestPickPct,
    }),
    recommendation: translateAnalyzer('advice.actions.imbueRec', {
      item: topImbue.itemName,
      best: topImbue.bestAbilityName,
    }),
    impactLabel: translateAnalyzer('advice.actions.imbueImpact', { gap: topImbue.wrGapPct }),
    rankScore: 71 + topImbue.wrGapPct * 2.5,
  })
}

function collectUnspentApAction(abilities: AbilitiesCoachingSection, out: RankedAdviceCandidate[]): void {
  if (abilities.avgUnspentAp === null || abilities.avgUnspentAp < UNSPENT_AP_WARN)
    return

  const apBaseline = Math.max(1.8, abilities.lobbyAvgUnspentAp ?? 1.8)
  if (abilities.avgUnspentAp <= apBaseline + 0.6)
    return

  const lobbyNote = abilities.lobbyAvgUnspentAp !== null
    ? translateAnalyzer('advice.actions.unspentApLobby', { median: abilities.lobbyAvgUnspentAp })
    : ''
  out.push({
    id: 'action-unspent-ap',
    dimension: 'abilities',
    priority: abilities.avgUnspentAp >= 3.5
      ? 'high'
      : 'medium',
    title: translateAnalyzer('advice.actions.unspentApTitle', { ap: abilities.avgUnspentAp }),
    evidence: translateAnalyzer('advice.actions.unspentApEvidence', {
      ap: abilities.avgUnspentAp,
      lobbyNote,
    }),
    recommendation: translateAnalyzer('advice.actions.unspentApRec'),
    impactLabel: translateAnalyzer('advice.actions.unspentApImpact'),
    rankScore: 67 + clamp((abilities.avgUnspentAp - apBaseline) * 6, 0, 18),
  })
}

function collectAbilityActions(
  abilities: AbilitiesCoachingSection,
  durationS: number,
  isBrawlMode: boolean,
  out: RankedAdviceCandidate[],
): void {
  collectAbilityMaxAction(abilities, isBrawlMode, out)
  if (!isBrawlMode && abilities.maxedFirstAbilityId === null && durationS >= 1320) {
    const targetName = abilities.metaBestMaxFirst?.name
    out.push({
      id: 'action-ability-no-t3',
      dimension: 'abilities',
      priority: 'medium',
      title: translateAnalyzer('advice.actions.noT3Title'),
      evidence: translateAnalyzer('advice.actions.noT3Evidence', {
        mins: Math.round(durationS / 60),
      }),
      recommendation: targetName
        ? translateAnalyzer('advice.actions.noT3RecTarget', { target: targetName })
        : translateAnalyzer('advice.actions.noT3RecGeneric'),
      impactLabel: translateAnalyzer('advice.actions.noT3Impact'),
      rankScore: 71,
    })
  }
  collectImbueAction(abilities, out)
  collectUnspentApAction(abilities, out)
}

function summarizeTopKillers(points: PositioningCoachingSection['deathPoints']): string {
  const unknownKiller = translateAnalyzer('coaching.opponentFallback')
  const counts = new Map<string, number>()
  for (const pt of points) {
    if (pt.killerName && pt.killerName !== unknownKiller)
      counts.set(pt.killerName, (counts.get(pt.killerName) ?? 0) + 1)
  }
  const top = [
    ...counts.entries(),
  ]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
  return top.map(([name, cnt]) => (cnt > 1
    ? `${name} (${cnt}x)`
    : name)).join(', ')
}

function resolveDeathsRecommendation(positioning: PositioningCoachingSection): string {
  const pts = positioning.deathPoints
  if (pts.length === 0)
    return translateAnalyzer('advice.actions.deathsRecNoPoints')

  let allyCount = 0
  let enemyCount = 0
  for (const pt of pts) {
    if (pt.zone === 'enemy_side')
      enemyCount += 1
    else if (pt.zone === 'ally_side')
      allyCount += 1
  }

  const { lane, mid, late } = positioning.deathsByPhase
  const lateHeavy = late >= Math.max(3, lane + mid)
  if (enemyCount >= Math.max(3, allyCount + 1)) {
    return lateHeavy
      ? translateAnalyzer('advice.actions.deathsRecEnemyLate')
      : translateAnalyzer('advice.actions.deathsRecEnemyEarly')
  }
  if (allyCount >= Math.max(3, enemyCount + 1))
    return translateAnalyzer('advice.actions.deathsRecAlly')
  return lateHeavy
    ? translateAnalyzer('advice.actions.deathsRecMidLate')
    : translateAnalyzer('advice.actions.deathsRecMidGeneric')
}

function collectMidBossDeathAction(
  positioning: PositioningCoachingSection,
  isBrawlMode: boolean,
  out: RankedAdviceCandidate[],
): void {
  if (isBrawlMode || (positioning.deathsBeforeEnemyMidBoss ?? 0) < 1)
    return
  const count = positioning.deathsBeforeEnemyMidBoss!
  const mbPoints = positioning.deathPoints.filter(p => p.beforeEnemyMidBoss)
  const mbDetail = mbPoints.length > 0
    ? ` (${mbPoints.slice(0, 2).map(p => translateAnalyzer('advice.actions.midBossDeathPoint', {
      time: formatMinSec(p.gameTimeS),
      killer: p.killerName,
    })).join(', ')})`
    : ''
  out.push({
    id: 'action-midboss-death',
    dimension: 'positioning',
    priority: 'high',
    title: translateAnalyzer('advice.actions.midBossDeathTitle'),
    evidence: translateAnalyzer('advice.actions.midBossDeathEvidence', {
      count: formatSharedNumber(count),
      detail: mbDetail,
    }, count),
    recommendation: translateAnalyzer('advice.actions.midBossDeathRec'),
    impactLabel: translateAnalyzer('advice.actions.midBossDeathImpact'),
    rankScore: 94 + Math.min(8, count * 4),
  })
}

function collectBurstDeathsAction(
  positioning: PositioningCoachingSection,
  threatProfile: ThreatProfile,
  durationS: number,
  out: RankedAdviceCandidate[],
): void {
  const burstThreshold = durationS >= 2100
    ? BURST_DEATH_WARN_COUNT + 1
    : BURST_DEATH_WARN_COUNT
  if (positioning.burstDeaths < burstThreshold)
    return

  const burstPoints = positioning.deathPoints.filter(p => p.isBurst)
  const killersText = summarizeTopKillers(burstPoints)
  const topSource = threatProfile.incomingDamage.topSources?.[0]
  const topSourceSharePct = topSource && threatProfile.incomingDamage.total > 0
    ? Math.round((topSource.damage / threatProfile.incomingDamage.total) * 100)
    : 0
  const killerPart = killersText
    ? translateAnalyzer('advice.actions.burstKillerPart', { killers: killersText })
    : ''
  const sourcePart = topSource && topSourceSharePct >= 10
    ? translateAnalyzer('advice.actions.burstSourcePart', {
        source: topSource.label,
        pct: topSourceSharePct,
      })
    : ''
  out.push({
    id: 'action-burst-deaths',
    dimension: 'positioning',
    priority: 'high',
    title: translateAnalyzer('advice.actions.burstTitle', { count: positioning.burstDeaths }),
    evidence: translateAnalyzer('advice.actions.burstEvidence', {
      ttk: positioning.avgTimeToKillS ?? 0,
      pct: positioning.deadTimeSharePct,
      killerPart,
      sourcePart,
    }),
    recommendation: killersText
      ? translateAnalyzer('advice.actions.burstRecKillers', { killers: killersText })
      : translateAnalyzer('advice.actions.burstRecGeneric'),
    impactLabel: translateAnalyzer('advice.actions.burstImpact'),
    rankScore: 86 + Math.min(10, positioning.burstDeaths * 2.5),
  })
}

function collectExcessDeathsAction(
  positioning: PositioningCoachingSection,
  durationMin: number,
  playerBaseline: PlayerHeroBaseline | null,
  out: RankedAdviceCandidate[],
): void {
  if (positioning.benchDeaths === null || positioning.totalDeaths < positioning.benchDeaths + 2.5)
    return
  const benchDeathsPerMin = positioning.benchDeaths / durationMin
  const habitContext = playerBaseline
    ? makeHabitBadge(playerBaseline.avgDeathsPerMin > benchDeathsPerMin * 1.15, playerBaseline.matchesPlayed)
    : undefined
  const enemyHalfNote = (positioning.deathsOnEnemyHalf ?? 0) >= 3
    ? translateAnalyzer('advice.actions.excessDeathsEnemyHalf', { count: positioning.deathsOnEnemyHalf! })
    : ''
  out.push({
    id: 'action-deaths',
    dimension: 'positioning',
    priority: positioning.totalDeaths >= positioning.benchDeaths + 4.5
      ? 'high'
      : 'medium',
    title: translateAnalyzer('advice.actions.excessDeathsTitle', {
      actual: positioning.totalDeaths,
      bench: positioning.benchDeaths,
    }),
    evidence: translateAnalyzer('advice.actions.excessDeathsEvidence', {
      mins: Math.round(positioning.totalDeadTimeS / 60),
      pct: positioning.deadTimeSharePct,
      enemyHalf: enemyHalfNote,
    }),
    recommendation: resolveDeathsRecommendation(positioning),
    impactLabel: translateAnalyzer('advice.actions.excessDeathsImpact'),
    habitContext,
    rankScore: 78 + (positioning.totalDeaths - positioning.benchDeaths) * 4,
  })
}

function collectPositioningActions(
  positioning: PositioningCoachingSection,
  threatProfile: ThreatProfile,
  durationS: number,
  isBrawlMode: boolean,
  playerBaseline: PlayerHeroBaseline | null,
  out: RankedAdviceCandidate[],
): void {
  const durationMin = Math.max(1, durationS / 60)
  collectMidBossDeathAction(positioning, isBrawlMode, out)
  collectBurstDeathsAction(positioning, threatProfile, durationS, out)
  collectExcessDeathsAction(positioning, durationMin, playerBaseline, out)
}

function scoreBuildInsightForAction(ins: BuildInsight): { rankScore: number, impactLabel: string } {
  if (ins.category === 'counter') {
    return {
      rankScore: ins.severity === 'high'
        ? 94
        : 77,
      impactLabel: translateAnalyzer('advice.actions.buildImpactCounter'),
    }
  }
  if (ins.category === 'defense') {
    return {
      rankScore: ins.severity === 'high'
        ? 91
        : 75,
      impactLabel: translateAnalyzer('advice.actions.buildImpactDefense'),
    }
  }
  if (ins.category === 'offense') {
    return {
      rankScore: ins.severity === 'high'
        ? 88
        : 74,
      impactLabel: translateAnalyzer('advice.actions.buildImpactOffense'),
    }
  }
  if (ins.category === 'investment') {
    return {
      rankScore: ins.severity === 'high'
        ? 84
        : 70,
      impactLabel: ins.id === 'primary-invest-gap'
        ? translateAnalyzer('advice.actions.buildImpactBalance')
        : translateAnalyzer('advice.actions.buildImpactSpike'),
    }
  }
  return {
    rankScore: 50,
    impactLabel: translateAnalyzer('advice.actions.buildImpactFallback'),
  }
}

function formatBuildActionRecommendation(ins: BuildInsight): string {
  const names = ins.suggestedItems.slice(0, 2).map(i => i.name).join(' / ')
  if (!names)
    return translateAnalyzer('advice.actions.buildRecNoItems')

  if (ins.category === 'investment')
    return translateAnalyzer('advice.actions.buildRecInvestment', { names })
  if (ins.category === 'defense')
    return translateAnalyzer('advice.actions.buildRecDefense', { names })
  if (ins.category === 'counter')
    return translateAnalyzer('advice.actions.buildRecCounter', { names })
  if (ins.category === 'offense')
    return translateAnalyzer('advice.actions.buildRecOffense', { names })
  return translateAnalyzer('advice.actions.buildRecDefault', { names })
}

function collectBuildActions(
  threat: ThreatProfile,
  insights: BuildInsight[],
  efficiency: BuildEfficiencyBreakdown | undefined,
  recommendedBuild: RecommendedItem<CatalogItem>[] | undefined,
  out: RankedAdviceCandidate[],
): void {
  const actionable = insights
    .filter(ins => ins.severity === 'high' || (ins.severity === 'medium' && (ins.suggestedItems.length > 0 || ins.category === 'counter')))
    .map(ins => ({
      ins,
      meta: scoreBuildInsightForAction(ins),
    }))
    .sort((a, b) => b.meta.rankScore - a.meta.rankScore)

  for (const { ins, meta } of actionable.slice(0, 2)) {
    out.push({
      id: ins.id,
      dimension: 'build',
      priority: ins.severity,
      title: ins.title,
      evidence: ins.detail,
      recommendation: formatBuildActionRecommendation(ins),
      impactLabel: meta.impactLabel,
      iconKey: ins.iconKey,
      suggestedItems: ins.suggestedItems.slice(0, 2),
      rankScore: meta.rankScore,
    })
  }

  if (efficiency && efficiency.ehpEfficiencyPct < 80 && efficiency.recommendedEhp > efficiency.actualEhp + 400) {
    const ehpGap = efficiency.recommendedEhp - efficiency.actualEhp
    const dominantTag: TacticalTag = threat.incomingDamage.spiritPct >= threat.incomingDamage.bulletPct
      ? 'spirit_defense'
      : 'bullet_defense'
    const iconKey: keyof DeadlockSemanticIcons = dominantTag === 'spirit_defense'
      ? 'spiritResist'
      : 'bulletResist'
    const ehpSuggestions = (recommendedBuild ?? [])
      .filter(r => !r.wasBought && (r.tags.includes(dominantTag) || r.item.slotType === 'vitality'))
      .map(r => r.item)
      .slice(0, 2)
    out.push({
      id: 'action-build-ehp',
      dimension: 'build',
      priority: 'medium',
      title: translateAnalyzer('advice.actions.ehpTitle', {
        gap: formatSharedNumber(ehpGap),
      }),
      evidence: translateAnalyzer('advice.actions.ehpEvidence', {
        actual: formatSharedNumber(efficiency.actualEhp),
        rec: formatSharedNumber(efficiency.recommendedEhp),
        bullet: threat.incomingDamage.bulletPct,
        spirit: threat.incomingDamage.spiritPct,
      }),
      recommendation: ehpSuggestions.length > 0
        ? translateAnalyzer('advice.actions.ehpRecItems', {
            names: ehpSuggestions.map(i => i.name).join(' / '),
          })
        : translateAnalyzer('advice.actions.ehpRecGeneric'),
      impactLabel: translateAnalyzer('advice.actions.ehpImpact', {
        gap: formatSharedNumber(ehpGap),
      }),
      iconKey,
      suggestedItems: ehpSuggestions.length > 0
        ? ehpSuggestions
        : undefined,
      rankScore: 79,
    })
  }
}

/**
 * Selects Top-3 actions across all 6 dimensions while ensuring dimension diversity
 * (at most 1 action per dimension unless fewer than 3 distinct dimensions have candidates).
 */
function selectDiverseTopActions(candidates: RankedAdviceCandidate[]): CoachingActionItem[] {
  candidates.sort((a, b) => b.rankScore - a.rankScore)
  const picked: RankedAdviceCandidate[] = []
  const usedDims = new Set<string>()

  for (const cand of candidates) {
    if (picked.length >= 3)
      break
    if (usedDims.has(cand.dimension))
      continue
    usedDims.add(cand.dimension)
    picked.push(cand)
  }

  if (picked.length < 3) {
    const pickedIds = new Set(picked.map(p => p.id))
    for (const cand of candidates) {
      if (picked.length >= 3)
        break
      if (pickedIds.has(cand.id))
        continue
      pickedIds.add(cand.id)
      picked.push(cand)
    }
  }

  return picked.map(({ rankScore: _, ...rest }) => rest)
}

/**
 * Synthesizes a unified, prioritized Top-3 coaching action plan across all 6 match dimensions,
 * preserving structured `suggestedItems`, personal `habitContext`, and shared IDs for deduplication.
 */
export function buildCoachingActionPlan(params: {
  laning: LaningCoachingSection
  economy: EconomyCoachingSection
  combat: CombatCoachingSection
  abilities: AbilitiesCoachingSection
  positioning: PositioningCoachingSection
  threatProfile: ThreatProfile
  insights: BuildInsight[]
  buildAlignmentScore: number
  efficiencyBreakdown?: BuildEfficiencyBreakdown
  recommendedBuild?: RecommendedItem<CatalogItem>[]
  durationS?: number
  boughtEarlyDefensiveT1?: boolean
  isBrawlMode?: boolean
  playerBaseline?: PlayerHeroBaseline | null
}): CoachingActionItem[] {
  const durationS = params.durationS ?? 1800
  const isBrawlMode = Boolean(params.isBrawlMode)
  const playerBaseline = params.playerBaseline ?? null
  const candidates: RankedAdviceCandidate[] = []

  collectLaningActions(params.laning, params.threatProfile, Boolean(params.boughtEarlyDefensiveT1), isBrawlMode, candidates)
  collectEconomyActions(params.economy, durationS, isBrawlMode, playerBaseline, candidates)
  collectCombatActions(params.combat, params.threatProfile, durationS, isBrawlMode, playerBaseline, candidates)
  collectAbilityActions(params.abilities, durationS, isBrawlMode, candidates)
  collectPositioningActions(params.positioning, params.threatProfile, durationS, isBrawlMode, playerBaseline, candidates)
  collectBuildActions(params.threatProfile, params.insights, params.efficiencyBreakdown, params.recommendedBuild, candidates)

  const topActions = selectDiverseTopActions(candidates)

  if (topActions.length === 0) {
    topActions.push({
      id: 'action-solid-game',
      dimension: 'build',
      priority: 'low',
      title: translateAnalyzer('advice.actions.solidGameTitle'),
      evidence: translateAnalyzer('advice.actions.solidGameEvidence', {
        score: params.buildAlignmentScore,
        spm: formatSharedNumber(params.economy.soulsPerMin),
      }),
      recommendation: translateAnalyzer('advice.actions.solidGameRec'),
      impactLabel: translateAnalyzer('advice.actions.solidGameImpact'),
    })
  }

  return topActions
}
