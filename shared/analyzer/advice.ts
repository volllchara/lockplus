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
  ItemSlotType,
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
import { clamp } from '../utils/math'
import { formatCountRu, pluralizeRu } from '../utils/pluralize'
import { getItemTags } from './item-tags'
import { COUNTER_INDEX, SLOT_TYPES } from './optimizer'

const SLOT_LABEL_RU: Record<ItemSlotType, string> = {
  weapon: 'Оружие',
  vitality: 'Живучесть',
  spirit: 'Мистика',
}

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

function formatMinSec(seconds: number): string {
  const m = Math.floor(seconds / 60)
  const s = Math.floor(seconds % 60)
  return `${m}:${String(s).padStart(2, '0')}`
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
      title: `Не хватило ${missing.toLocaleString('ru-RU')} до спайка 4.8k (${SLOT_LABEL_RU[first]})`,
      detail: `У тебя ${act.souls.toLocaleString('ru-RU')} (+${act.bonusValue}${act.bonusUnit}). Спайк 4 800 дал бы +${act.spike4800Bonus}${act.bonusUnit} (+${gain}${act.bonusUnit}).`,
      suggestedItems: ctx.recommendedBuild
        .filter(r => r.item.slotType === first && !r.wasBought)
        .map(r => r.item)
        .slice(0, 2),
    }
  }

  const slotNames = missedSlots.map(s => SLOT_LABEL_RU[s]).join(' и ')
  const details = missedSlots.map((slot) => {
    const act = ctx.investments.actual[slot]
    const missing = INVESTMENT_SPIKE_4800 - act.souls
    const gain = Math.max(0, act.spike4800Bonus - act.bonusValue)
    return `${SLOT_LABEL_RU[slot]}: не хватило ${missing.toLocaleString('ru-RU')} (+${gain}${act.bonusUnit})`
  })
  const missedSet = new Set(missedSlots)
  return {
    id: `spike-4800-${first}`,
    severity: 'high',
    category: 'investment',
    iconKey: first,
    title: `Не закрыты спайки 4.8k: ${slotNames}`,
    detail: `${details.join('; ')}. Добрав 1-2 недорогих слота до 4 800, ты получил бы резкий скачок статов.`,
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
    title: `Под фокусом (${threat.context.focusPressure}x) при отставании ${threat.context.netWorthDiffPct}%`,
    detail: 'Враги фокусили тебя чаще команды. В такой экономике дешёвый защитный слот даёт больше ценности, чем жадный T4.',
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
    title: `Мало вложено в "${SLOT_LABEL_RU[dominantSlot]}" на ${ctx.heroName}`,
    detail: `У тебя ${actPrimary.souls.toLocaleString('ru-RU')} (+${actPrimary.bonusValue}${actPrimary.bonusUnit}) против ${recPrimary.souls.toLocaleString('ru-RU')} (+${recPrimary.bonusValue}${recPrimary.bonusUnit}).`,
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
    coveredTitle: 'Spirit-защита на месте',
    coveredDamageLabel: 'Урон от способностей',
    uncoveredDamageSuffix: 'Spirit-урона без профильного резиста',
  },
  bullet: {
    id: 'bullet-defense',
    tag: 'bullet_defense' as TacticalTag,
    iconKey: 'bulletResist' as keyof DeadlockSemanticIcons,
    label: 'Bullet',
    coveredTitle: 'Пулевая защита на месте',
    coveredDamageLabel: 'Пулевой урон',
    uncoveredDamageSuffix: 'пулевого урона без брони',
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
      ? spec.coveredTitle
      : `${pct}% входящего урона - ${spec.label}`,
    detail: covered
      ? `${spec.coveredDamageLabel} (${pct}%) закрыт защитным слотом.`
      : `Получено ${dmg.toLocaleString('ru-RU')} ${spec.uncoveredDamageSuffix}.`,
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
        title: `Смешанный урон (${bulletPct}% Bullet / ${spiritPct}% Spirit) без резистов`,
        detail: `Получено ${total.toLocaleString('ru-RU')} урона без профильного защитного слота. Универсальный резист или барьер заметно поднимет эффективное HP (EHP).`,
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
      title: `Антихил куплен поздно (${formatMinSec(earliestBuyS)})`,
      detail: `Враги хилили ${threat.enemyHealingPerMin.toLocaleString('ru-RU')} HP/мин весь мидгейм. Против такого пика антихил стоит забирать до 16-18 мин.`,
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
      ? 'Антихил на месте'
      : hadEarlier
        ? 'Антихил был в мидгейме, но продан к лейту'
        : `Нужен антихил (${threat.enemyHealingPerMin.toLocaleString('ru-RU')} HP/мин)`,
    detail: covered
      ? `Враги хилили ~${threat.enemyHealingPerMin.toLocaleString('ru-RU')} HP/мин - антихил окупился.`
      : hadEarlier
        ? `Ты брал антихил по ходу матча, но против ${threat.enemyHealingPerMin.toLocaleString('ru-RU')} HP/мин его стоило оставить в финальном слоте.`
        : `Вражеская команда нахилила ${threat.enemyHealingTotal.toLocaleString('ru-RU')} HP.`,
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
    .map(t => `${t.label}: ${t.seconds} с`)
    .join(', ')

  if (boughtVeryLate) {
    return {
      id: 'anti-cc',
      severity: 'medium',
      category: 'counter',
      iconKey: 'stun',
      title: `Защита от контроля куплена поздно (${formatMinSec(earliestBuyS)})`,
      detail: `Накоплено ${threat.enemyCcSeconds.hardCc} с жёсткого контроля (${topCcText || 'CC'}). Стоило закрывать анти-CC слот раньше в мидгейме.`,
      suggestedItems: [],
    }
  }

  return {
    id: 'anti-cc',
    severity: covered ? 'low' : threat.severities.ccThreat,
    category: 'counter',
    iconKey: 'stun',
    title: covered
      ? 'Защита от контроля на месте'
      : `${threat.enemyCcSeconds.hardCc} с в жёстком контроле`,
    detail: covered
      ? `Контроль (${topCcText || `${threat.enemyCcSeconds.hardCc} с`}) закрыт защитным слотом.`
      : `Основной контроль: ${topCcText || 'оглушения и сайленс'}. Нужно снятие или иммунитет к CC.`,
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
    title: `Нет анти-мобильности против ${formatCountRu(threat.enemyMobilityThreats, 'мобильной цели', 'мобильных целей', 'мобильных целей')}`,
    detail: 'У врагов много мобильных/летающих или ченнелинг-героев. Слот с Knockdown / Slowing Hex срывает ключевые ульты и ротации.',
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
    title: `Высокий входящий Melee-урон (${threat.incomingDamage.meleePct}%)`,
    detail: `Получено ${threat.incomingDamage.melee.toLocaleString('ru-RU')} урона ближнего боя. Профильный анти-мили слот и тайминг парирования сильно снижают давление.`,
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
    ? ' Союзники тоже бьют этим типом урона, поэтому враги массово собрали резисты.'
    : ''

  return {
    id: 'armor-shred',
    severity: covered ? 'low' : threat.severities.armorShredNeed,
    category: 'offense',
    iconKey: shredTag === 'spirit_shred'
      ? 'spiritDamage'
      : 'bulletDamage',
    title: covered
      ? 'Пробитие брони на месте'
      : `У врагов ${formatCountRu(count, 'слот', 'слота', 'слотов')} защиты от твоего урона`,
    detail: covered
      ? `Пробитие сохранило урон против ${count} ${pluralizeRu(count, 'слота', 'слотов', 'слотов')} брони.`
      : `Стоило добавить слот пробития резистов.${allySkewNote}`,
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
      title: 'Ровный матч без перекосов',
      detail: 'Оптимально держаться кор-билда и закрывать пороги инвестов 4.8k / 16k+.',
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
    ? { kind: 'recurring', label: `Системно (${matchesPlayed} игр)` }
    : { kind: 'isolated', label: 'Разовый сбой' }
}

function formatSignedLaneDiff(laneDiffAt9m: number | null): string {
  if (laneDiffAt9m === null)
    return 'Просадка по темпу'
  const sign = laneDiffAt9m >= 0
    ? '+'
    : ''
  return `${sign}${laneDiffAt9m.toLocaleString('ru-RU')} душ к 9:00`
}

function describeLanePressure(threat: ThreatProfile): string {
  const lt = threat.context.laneThreat
  if (lt.hasHighSustain)
    return 'сустейн врага (ранний антихил окупается до 8:00)'
  if (lt.meleePct >= 22)
    return `ближний бой (${lt.meleePct}% Melee - дистанция и парирование)`
  if (lt.spiritPct >= 52)
    return `${lt.spiritPct}% Spirit-хараса (ранний Spirit-резист или барьер)`
  if (lt.bulletPct >= 52)
    return `${lt.bulletPct}% пулевого давления (игра от укрытий и ранний Bullet-резист)`
  return 'размены под кулдауны и контроль волн'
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
      ? `, ${formatCountRu(laning.earlyDeaths, 'ранняя смерть', 'ранние смерти', 'ранних смертей')}`
      : ''
    const oppNames = laning.laneOpponents.slice(0, 2).join(' + ')
    const oppPrefix = oppNames
      ? `Против ${oppNames}: `
      : ''
    const pressureNote = describeLanePressure(threatProfile)
    const rec = boughtEarlyDefensiveT1
      ? `Ранний защитный слот уже был куплен - против этой пары держи позицию у укрытий, учитывая ${pressureNote}.`
      : `На этой линии ключевой фактор - ${pressureNote}. Возьми профильный защитный/сустейн T1 слот за 800 и фокусируйся на сферах.`

    out.push({
      id: 'action-laning',
      dimension: 'laning',
      priority: 'high',
      title: oppNames
        ? `Стабилизировать линию против ${oppNames}`
        : 'Стабилизировать первые 9 минут на линии',
      evidence: `${oppPrefix}${signedDiff}${deathsText}.`,
      recommendation: rec,
      impactLabel: 'Темп мидгейма',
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
      title: `Недобор душ с волн на линии (${pct}% от нормы)`,
      evidence: `Получено ${laning.laneGoldAt9m.toLocaleString('ru-RU')} душ с крипов и сфер к 9:00 против нормы ${laning.benchLaneGoldAt9m.toLocaleString('ru-RU')}.`,
      recommendation: 'Не пропускать волны ради неокупаемых ротаций, добивать ближней атакой под защитой и сразу подтверждать свои сферы.',
      impactLabel: `+${deficit.toLocaleString('ru-RU')} душ к 9:00`,
      rankScore: 70 + clamp(deficit / 110, 0, 18),
    })
  }
}

function buildFarmPaceRecommendation(economy: EconomyCoachingSection): { evidence: string, recommendation: string } {
  const severityText = economy.netWorthZScore !== null && economy.netWorthZScore <= -1.2
    ? 'Сильное отставание'
    : 'Заметное отставание'
  const worst = economy.sourceDiagnoses?.find(d => d.diff <= -1000)
  if (!worst) {
    return {
      evidence: `${severityText} по экономике от среднего по герою на этом ранге.`,
      recommendation: 'Добавлять зачистку нейтралов и урны между волнами, не застревать в пустых стычках без объективов.',
    }
  }
  const sourceAdvice: Record<string, string> = {
    lane: 'Просадка именно по волнам крипов - зачищать боковые линии перед ротациями и не бросать пачки под вышками.',
    neutrals: 'Основная потеря темпа - нейтральные лагеря. Забирать ближайшие споты и синнеры в паузах между волнами.',
    objectives: 'Отставание по душам с объективов - подключаться к сносу Walker и Guardian после выигранных разменов.',
    breakables: 'Просадка по ящикам и урне - ломать золотые статуи по маршрутам и помогать доставлять урну.',
    deathLoss: 'Слишком много незащищённых душ потеряно на смертях - тратить накопленные души до рискованных выходов.',
  }
  return {
    evidence: `${severityText} по экономике; главный дефицит - "${worst.label}" (${worst.diff.toLocaleString('ru-RU')} душ к норме героя).`,
    recommendation: sourceAdvice[worst.source] ?? 'Ускорить ротацию между волнами и нейтральными лагерями.',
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
    ? ` при медиане лобби ${economy.lobbyAvgUnspentSouls.toLocaleString('ru-RU')}`
    : ''
  out.push({
    id: 'action-unspent-gold',
    dimension: 'economy',
    priority: economy.avgUnspentSouls >= 3300
      ? 'high'
      : 'medium',
    title: `Снизить средний запас душ в кармане (${economy.avgUnspentSouls.toLocaleString('ru-RU')})`,
    evidence: `По ходу матча в кармане в среднем лежало ${economy.avgUnspentSouls.toLocaleString('ru-RU')} душ${lobbyNote}. Такой запас задерживает пауэрспайки.`,
    recommendation: 'Забегать в магазин перед ключевыми объективами и файтами, не держа > 2 000-2 400 душ без прямой цели на T4.',
    impactLabel: 'Ранние пауэрспайки',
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
      ? `Ускорить фарм (${economy.soulsPerMin.toLocaleString('ru-RU')} против ${economy.benchSoulsPerMin.toLocaleString('ru-RU')}/мин)`
      : `Ускорить фарм (${economy.soulsPerMin.toLocaleString('ru-RU')} душ/мин)`
    out.push({
      id: 'action-farm-pace',
      dimension: 'economy',
      priority: 'high',
      title: farmTitle,
      evidence,
      recommendation,
      impactLabel: '+1 слот к 20:00',
      habitContext,
      rankScore: 84 + Math.abs(economy.netWorthZScore) * 10,
    })
  }

  if (!isBrawlMode && economy.phaseTrend === 'fell_off' && typeof economy.laneToMidDelta === 'number') {
    out.push({
      id: 'action-phase-dropoff',
      dimension: 'economy',
      priority: 'medium',
      title: `Просадка темпа после линии (${economy.laneToMidDelta.toLocaleString('ru-RU')} душ к 20:00)`,
      evidence: 'Хороший старт на линии не конвертировался в преимущество мидгейма (9-20 мин).',
      recommendation: 'После сноса/потери Guardian сразу переходить на цикл "волна -> нейтралы -> объектив", избегая затяжных перестрелок на миде.',
      impactLabel: 'Конверсия преимущества',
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
      title: `Собирать больше статуй и ящиков (${economy.permanentBuffsCount} против ${economy.benchPermanentBuffs})`,
      evidence: `На твоём ранге на этом герое собирают в среднем ${economy.benchPermanentBuffs} постоянных баффов за такой матч.`,
      recommendation: 'Ломать золотые статуи и ящики по пути между линиями и лагерями - это бесплатные статы без занятия слота.',
      impactLabel: 'Бесплатные статы',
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
      title: `Потеряно ${lost.toLocaleString('ru-RU')} душ на перекупке предметов`,
      evidence: `Продано ${formatCountRu(sold, 'неапгрейднутый слот', 'неапгрейднутых слота', 'неапгрейднутых слотов')}${soldNamesNote} с возвратом 50% стоимости.`,
      recommendation: 'Планировать ранние слоты так, чтобы они апгрейдились в мид/лейтгейм-предметы, не сжигая половину стоимости в магазине.',
      impactLabel: `+${lost.toLocaleString('ru-RU')} душ темпа`,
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
      title: `Усилить давление на объективы (${combat.bossDamage.toLocaleString('ru-RU')} против ${combat.benchBossDamage.toLocaleString('ru-RU')})`,
      evidence: `Доля урона по вышкам и боссам - ${combat.bossDamageSharePct}% от команды при норме героя ${combat.benchBossDamage.toLocaleString('ru-RU')}.`,
      recommendation: 'После каждого выигранного размена сразу переключаться на Walker/Guardian, чтобы раньше открывать Flex-слоты команды.',
      impactLabel: 'Ранние Flex-слоты',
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
      title: `Низкое участие в файтах (${combat.killParticipationPct}% KP)`,
      evidence: `Участие в ${combat.killParticipationPct}% убийств команды и ${combat.damageSharePct}% командного урона без компенсации пушем объектов.`,
      recommendation: 'Следить за таймингами урны, Bridge Buffs и стягиваться по зиплайну к ключевым файтам за Walker/Mid Boss.',
      impactLabel: 'Вклад в тимфайты',
      rankScore: 73,
    })
  }

  if (combat.falloffApplicable && combat.maxFalloffPct !== null && combat.maxFalloffPct >= FALLOFF_MAX_WARN_PCT) {
    out.push({
      id: 'action-gun-falloff',
      dimension: 'combat',
      priority: 'medium',
      title: `Слишком дальняя дистанция стрельбы (${combat.maxFalloffPct}% на Max Falloff)`,
      evidence: `${combat.maxFalloffPct}% попаданий по героям пришлись на максимальное падение урона оружия.`,
      recommendation: 'Сокращать дистанцию до эффективной дальности оружия перед открытием огня, используя углы и зиплайн/дэш-джамп.',
      impactLabel: '+20-35% реального DPS',
      rankScore: 72,
    })
  }

  const parryTotal = combat.parrySuccess + combat.parryMiss
  if (combat.parryMiss >= PARRY_MISS_WARN_COUNT && parryTotal > 0 && combat.parrySuccess / parryTotal < 0.35) {
    out.push({
      id: 'action-parry-miss',
      dimension: 'combat',
      priority: 'medium',
      title: `Частые промахи парированием (${combat.parrySuccess} усп. / ${combat.parryMiss} пром.)`,
      evidence: 'Неудачное парирование даёт врагу окно на бесплатный хэви-мили или фулл-комбо.',
      recommendation: 'Нажимать парирование строго по звуку/анимации тяжёлой атаки (Heavy Melee), не байтясь на фейки и лайт-мили.',
      impactLabel: 'Выживаемость в ближнем бою',
      rankScore: 68,
    })
  }
  else if (parryTotal === 0 && threatProfile.incomingDamage.meleePct >= 20 && threatProfile.incomingDamage.melee >= 4000) {
    out.push({
      id: 'action-parry-unused',
      dimension: 'combat',
      priority: 'medium',
      title: `Нет парирований против ${threatProfile.incomingDamage.meleePct}% Melee-урона`,
      evidence: `Получено ${threatProfile.incomingDamage.melee.toLocaleString('ru-RU')} урона ближнего боя при 0 попытках парирования.`,
      recommendation: 'Против мили-героев держать кнопку парирования (F) наготове под анимацию Heavy Melee - один удачный пари даёт оглушение и разворот файта.',
      impactLabel: 'Контроль мили-угроз',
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
    title: `Максить первой "${abilities.metaBestMaxFirst.name}" (+${gap}% WR)`,
    evidence: `"${playerChoice.name}" даёт ${playerChoice.winRatePct}% WR, а "${abilities.metaBestMaxFirst.name}" - ${abilities.metaBestMaxFirst.winRatePct}% WR.`,
    recommendation: `Вкладывать первые очки AP в T3 "${abilities.metaBestMaxFirst.name}" для более сильного мидгейм-спайка.`,
    impactLabel: `+${gap}% винрейт`,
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
    title: `Переложить Imbue "${topImbue.itemName}" на "${topImbue.bestAbilityName}"`,
    evidence: `На "${topImbue.playerAbilityName}" этот предмет даёт ${topImbue.playerWinRatePct}% WR, а на "${topImbue.bestAbilityName}" - ${topImbue.bestWinRatePct}% WR (${topImbue.bestPickPct}% пик).`,
    recommendation: `В похожем билде накладывать "${topImbue.itemName}" на "${topImbue.bestAbilityName}" для максимальной синергии.`,
    impactLabel: `+${topImbue.wrGapPct}% WR Imbue`,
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
    ? ` при медиане лобби ${abilities.lobbyAvgUnspentAp} AP`
    : ''
  out.push({
    id: 'action-unspent-ap',
    dimension: 'abilities',
    priority: abilities.avgUnspentAp >= 3.5
      ? 'high'
      : 'medium',
    title: `Тратить очки способностей быстрее (~${abilities.avgUnspentAp} AP в запасе)`,
    evidence: `В среднем в запасе оставалось ${abilities.avgUnspentAp} AP${lobbyNote}.`,
    recommendation: 'Сразу вкладывать очки AP в ключевые тиры способностей перед стычками, не откладывая пауэрспайки.',
    impactLabel: 'Темп прокачки',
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
      title: 'Ни одна способность не доведена до T3',
      evidence: `За ${Math.round(durationS / 60)} мин очки AP распределились без выхода в сильный T3-спайк (5 AP).`,
      recommendation: targetName
        ? `Концентрировать очки AP на первом T3 "${targetName}" вместо равномерного размазывания по всем скиллам.`
        : 'Доводить ключевую способность до T3 в мидгейме - T3-апгрейд даёт главный скачок силы героя.',
      impactLabel: 'Мидгейм-спайк T3',
      rankScore: 71,
    })
  }
  collectImbueAction(abilities, out)
  collectUnspentApAction(abilities, out)
}

function summarizeTopKillers(points: PositioningCoachingSection['deathPoints']): string {
  const counts = new Map<string, number>()
  for (const pt of points) {
    if (pt.killerName && pt.killerName !== 'Противник')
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
    return 'Выходить из размена сразу после взятия объектива и не задерживаться без вижна на карте.'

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
      ? 'Большинство смертей на вражеской половине в лейте - не затягивать глубокий пуш без инфы о всех 6 врагах на миникарте.'
      : 'Слишком глубокие выходы на вражескую половину без информации о ротациях - отходить сразу после сноса волны или вышки.'
  }
  if (allyCount >= Math.max(3, enemyCount + 1))
    return 'Большинство смертей на своей половине - держать дистанцию под дайвами врага, не защищать падающий Walker в одиночку и отходить за Shrine.'
  return lateHeavy
    ? 'Основные потери пришлись на лейт-тимфайты - входить во вторую волну драки и сохранять мобильность/сейв до фокуса врага.'
    : 'Сокращать необязательные размены в центре карты без преимущества по числу игроков или кулдаунам.'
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
    ? ` (${mbPoints.slice(0, 2).map(p => `${formatMinSec(p.gameTimeS)} от ${p.killerName}`).join(', ')})`
    : ''
  out.push({
    id: 'action-midboss-death',
    dimension: 'positioning',
    priority: 'high',
    title: 'Не отдавать смерть перед окном Mid Boss',
    evidence: `${formatCountRu(count, 'смерть', 'смерти', 'смертей')}${mbDetail} пришлась перед вражеским Mid Boss, оставив команду 5v6.`,
    recommendation: 'В лейте (20+ мин) при живом Mid Boss играть строго рядом с командой и не подставляться на боковых волнах без инфы о врагах.',
    impactLabel: 'Контроль Rejuvenator',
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
    ? ` Чаще всего убивали: ${killersText}.`
    : ''
  const sourcePart = topSource && topSourceSharePct >= 10
    ? ` Главный источник урона - ${topSource.label} (${topSourceSharePct}%).`
    : ''
  out.push({
    id: 'action-burst-deaths',
    dimension: 'positioning',
    priority: 'high',
    title: `Сократить мгновенные смерти (${positioning.burstDeaths} быстрее 3.5 с)`,
    evidence: `Средний TTK ${positioning.avgTimeToKillS ?? 0} с, в таверне ${positioning.deadTimeSharePct}% матча.${killerPart}${sourcePart}`,
    recommendation: killersText
      ? `Держать дистанцию от ${killersText}, входить в файт после ключевых CC врага и раньше закрывать профильный защитный слот.`
      : 'Держать дистанцию до инициаторов, выходить в драку после ключевых CC врага и раньше закрывать защитный слот.',
    impactLabel: 'Выживаемость в файтах',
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
    ? ` (${positioning.deathsOnEnemyHalf} на вражеской половине)`
    : ''
  out.push({
    id: 'action-deaths',
    dimension: 'positioning',
    priority: positioning.totalDeaths >= positioning.benchDeaths + 4.5
      ? 'high'
      : 'medium',
    title: `Снизить число смертей (${positioning.totalDeaths} против ${positioning.benchDeaths})`,
    evidence: `Потеряно ${Math.round(positioning.totalDeadTimeS / 60)} мин времени в таверне (${positioning.deadTimeSharePct}% матча)${enemyHalfNote}.`,
    recommendation: resolveDeathsRecommendation(positioning),
    impactLabel: 'Сохранение темпа',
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
      impactLabel: 'Прямой контр-слот',
    }
  }
  if (ins.category === 'defense') {
    return {
      rankScore: ins.severity === 'high'
        ? 91
        : 75,
      impactLabel: 'Выживаемость билда',
    }
  }
  if (ins.category === 'offense') {
    return {
      rankScore: ins.severity === 'high'
        ? 88
        : 74,
      impactLabel: 'Урон по броне',
    }
  }
  if (ins.category === 'investment') {
    return {
      rankScore: ins.severity === 'high'
        ? 84
        : 70,
      impactLabel: ins.id === 'primary-invest-gap'
        ? 'Баланс слотов'
        : 'Спайк 4.8k',
    }
  }
  return { rankScore: 50, impactLabel: 'Коррекция билда' }
}

function formatBuildActionRecommendation(ins: BuildInsight): string {
  const names = ins.suggestedItems.slice(0, 2).map(i => i.name).join(' / ')
  if (!names)
    return 'Скорректировать тайминг или ситуативный слот под профиль угроз вражеского пика.'

  if (ins.category === 'investment')
    return `Добрать ${names}, чтобы закрыть спайк 4 800 и забрать бесплатный скачок статов ветки.`
  if (ins.category === 'defense')
    return `Закрыть ${names} до основных тимфайтов, чтобы резко поднять эффективное HP против этого пика.`
  if (ins.category === 'counter')
    return `Планировать ${names} в ранний мидгейм (до 16-18 мин), пока угроза врага не перевернула игру.`
  if (ins.category === 'offense')
    return `Добавить ${names} после кор-слотов, чтобы пробивать накопленные резисты врагов.`
  return `В похожем матче заложить ${names} под профиль угроз вражеского пика.`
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
      title: `Недобор выживаемости (-${ehpGap.toLocaleString('ru-RU')} эфф. HP)`,
      evidence: `Твоё эффективное HP (с учётом резистов) - ${efficiency.actualEhp.toLocaleString('ru-RU')} против ${efficiency.recommendedEhp.toLocaleString('ru-RU')} у оптимального билда (${threat.incomingDamage.bulletPct}% Bullet / ${threat.incomingDamage.spiritPct}% Spirit).`,
      recommendation: ehpSuggestions.length > 0
        ? `Добавить ${ehpSuggestions.map(i => i.name).join(' / ')} вместо наименее эффективного слота под этот тип урона.`
        : 'Добавить один профильный защитный слот под доминирующий тип урона вместо наименее эффективного слота.',
      impactLabel: `+${ehpGap.toLocaleString('ru-RU')} эфф. HP`,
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
      title: 'Ровный матч без критических провалов',
      evidence: `Эффективность билда ${params.buildAlignmentScore}%, темп ${params.economy.soulsPerMin.toLocaleString('ru-RU')} душ/мин.`,
      recommendation: 'Продолжать закреплять спайки 4.8k и ускорять переходы на объективы после выигранных разменов.',
      impactLabel: 'Закрепление стабильности',
    })
  }

  return topActions
}
