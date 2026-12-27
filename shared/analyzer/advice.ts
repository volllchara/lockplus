import type {
  AbilitiesCoachingSection,
  ActualBuildItem,
  BuildEfficiencyBreakdown,
  BuildInsight,
  CatalogItem,
  CoachingActionItem,
  DeadlockSemanticIcons,
  EconomyCoachingSection,
  InvestmentComparisonSummary,
  LaningCoachingSection,
  PositioningCoachingSection,
  RecommendedItem,
  TacticalTag,
  ThreatProfile,
} from '../types/deadlock'
import type { CandidateItem } from './optimizer'
import {
  BURST_DEATH_WARN_COUNT,
  INVESTMENT_SPIKE_4800,
  UNSPENT_AP_WARN,
} from '../constants/analysis-thresholds'
import { clamp } from '../utils/math'
import { formatCountRu, pluralizeRu } from '../utils/pluralize'
import { getItemTags } from './item-tags'
import { COUNTER_INDEX, SLOT_TYPES } from './optimizer'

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
  allCandidatesById?: Map<number, CandidateItem>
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
  for (const slot of SLOT_TYPES) {
    const act = ctx.investments.actual[slot]
    const rec = ctx.investments.recommended[slot]
    if (!act.inDeadZoneBefore4800 || !rec.hitSpike4800)
      continue

    const missing = INVESTMENT_SPIKE_4800 - act.souls
    const gain = Math.max(0, act.spike4800Bonus - act.bonusValue)
    return {
      id: `spike-4800-${slot}`,
      severity: 'high',
      category: 'investment',
      iconKey: slot,
      title: `Не хватило ${missing.toLocaleString('ru-RU')} до спайка 4.8k ${slot.toUpperCase()}`,
      detail: `У тебя ${act.souls.toLocaleString('ru-RU')} (+${act.bonusValue}${act.bonusUnit}). Спайк 4 800 дал бы +${act.spike4800Bonus}${act.bonusUnit} (+${gain}${act.bonusUnit}).`,
      suggestedItems: ctx.recommendedBuild
        .filter(r => r.item.slotType === slot && !r.wasBought)
        .map(r => r.item)
        .slice(0, 2),
    }
  }
  return null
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
    title: `Мало вложено в ${dominantSlot.toUpperCase()} на ${ctx.heroName}`,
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
  if (ctx.threat.incomingDamage.spiritPct >= 50)
    return buildSingleDefenseInsight(ctx, 'spirit')
  if (ctx.threat.incomingDamage.bulletPct >= 50)
    return buildSingleDefenseInsight(ctx, 'bullet')
  return null
}

function buildAntiHealInsight(ctx: BuildInsightContext): BuildInsight | null {
  const { threat, actualBuild, soldMidGameTags } = ctx
  if (threat.severities.healThreat === 'low')
    return null

  const covered = hasActualTag(actualBuild, 'anti_heal')
  const hadEarlier = !covered && soldMidGameTags.has('anti_heal')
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
  const { threat, actualBuild } = ctx
  if (threat.severities.ccThreat === 'low')
    return null

  const covered = hasActualTag(actualBuild, 'anti_cc')
  const topCcText = threat.enemyCcSeconds.topTypes
    .slice(0, 2)
    .map(t => `${t.label}: ${t.seconds} с`)
    .join(', ')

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

function buildArmorShredInsight(ctx: BuildInsightContext): BuildInsight | null {
  const { threat, actualBuild } = ctx
  if (threat.severities.armorShredNeed === 'low')
    return null

  const shredTag: TacticalTag = threat.outgoingDamage.dominantType === 'spirit'
    ? 'spirit_shred'
    : 'bullet_shred'
  const covered = hasActualTag(actualBuild, shredTag)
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

/**
 * Generates build & threat insights using calibrated 4.8k spike math and pool-backed suggestions.
 */
export function buildMatchInsights(params: BuildInsightContext): BuildInsight[] {
  const candidates = [
    buildSpike4800Insight(params),
    buildFocusBehindInsight(params),
    buildPrimaryInvestmentGapInsight(params),
    buildIncomingDefenseInsight(params),
    buildAntiHealInsight(params),
    buildAntiCcInsight(params),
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

  return candidates.slice(0, 5)
}

function collectLaningActions(laning: LaningCoachingSection, out: RankedAdviceCandidate[]): void {
  if (laning.verdict === 'lost' || laning.earlyDeaths >= 2) {
    const diffText = laning.laneDiffAt9m !== null
      ? `${laning.laneDiffAt9m.toLocaleString('ru-RU')} душ к 9:00`
      : 'Просадка по темпу'
    const deathsText = laning.earlyDeaths > 0
      ? `, ${formatCountRu(laning.earlyDeaths, 'ранняя смерть', 'ранние смерти', 'ранних смертей')}`
      : ''
    out.push({
      id: 'action-laning',
      dimension: 'laning',
      priority: 'high',
      title: 'Стабилизировать первые 9 минут на линии',
      evidence: `${diffText}${deathsText}.`,
      recommendation: 'Не форсировать размены без кулдаунов, взять защитный/сустейн T1 слот за 800 и фокусироваться на добивании сфер.',
      impactLabel: 'Темп мидгейма',
      rankScore: 86 + laning.earlyDeaths * 8,
    })
    return
  }

  if (laning.csEfficiencyPct !== null && laning.csEfficiencyPct < 52) {
    out.push({
      id: 'action-cs-efficiency',
      dimension: 'laning',
      priority: 'medium',
      title: `Поднять реализацию крипов на линии (${laning.csEfficiencyPct}%)`,
      evidence: `Добито ${laning.creepKillsAt9m} из ${laning.possibleCreepsAt9m} возможных крипов к 9:00.`,
      recommendation: 'Добивать крипов ближней атакой под защитой и не пропускать волны ради неокупаемых драк.',
      impactLabel: '+800-1 600 душ к 9:00',
      rankScore: 68 + (55 - laning.csEfficiencyPct),
    })
  }
}

function collectEconomyActions(economy: EconomyCoachingSection, out: RankedAdviceCandidate[]): void {
  const lobbyThreshold = economy.lobbyAvgUnspentSouls !== null
    ? Math.max(2400, Math.round(economy.lobbyAvgUnspentSouls * 1.25 + 250))
    : 2600
  if (economy.avgUnspentSouls !== null && economy.avgUnspentSouls >= lobbyThreshold) {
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
      evidence: `По ходу матча в кармане в среднем лежало ${economy.avgUnspentSouls.toLocaleString('ru-RU')} душ${lobbyNote}. Копить на T3/T4 нормально, но такой запас заметно задерживает пауэрспайки.`,
      recommendation: 'Забегать в магазин перед ключевыми объективами и файтами, не держа > 2 000-2 400 душ без прямой цели на T4.',
      impactLabel: 'Ранние пауэрспайки',
      rankScore: 68 + clamp((economy.avgUnspentSouls - lobbyThreshold) / 60, 0, 20),
    })
  }

  if (economy.benchPermanentBuffs !== null && economy.benchPermanentBuffs >= 6 && economy.permanentBuffsCount <= economy.benchPermanentBuffs * 0.6) {
    out.push({
      id: 'action-permanent-buffs',
      dimension: 'economy',
      priority: 'medium',
      title: `Собирать больше статуй и ящиков (${economy.permanentBuffsCount} против ${economy.benchPermanentBuffs})`,
      evidence: `На твоём ранге на этом герое собирают в среднем ${economy.benchPermanentBuffs} постоянных баффов за матч.`,
      recommendation: 'Ломать золотые статуи и ящики по пути между линиями и лагерями - это бесплатные +1.5-3k душ в статах.',
      impactLabel: 'Бесплатные статы',
      rankScore: 66 + (economy.benchPermanentBuffs - economy.permanentBuffsCount) * 2.5,
    })
    return
  }

  if (economy.netWorthZScore !== null && economy.netWorthZScore <= -0.75) {
    out.push({
      id: 'action-farm-pace',
      dimension: 'economy',
      priority: 'high',
      title: `Ускорить фарм (${economy.soulsPerMin.toLocaleString('ru-RU')} против ${economy.benchSoulsPerMin?.toLocaleString('ru-RU')}/мин)`,
      evidence: `Отставание по экономике от среднего по герою на этом ранге (${economy.netWorthZScore}σ).`,
      recommendation: 'Добавлять зачистку нейтралов и урны между волнами, не застревать в пустых стычках без объективов.',
      impactLabel: '+1 слот к 20:00',
      rankScore: 84 + Math.abs(economy.netWorthZScore) * 10,
    })
  }
}

function collectAbilityMaxFirstAction(
  abilities: AbilitiesCoachingSection,
  out: RankedAdviceCandidate[],
): void {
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

function collectUnspentApAction(
  abilities: AbilitiesCoachingSection,
  out: RankedAdviceCandidate[],
): void {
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

function collectAbilityActions(abilities: AbilitiesCoachingSection, out: RankedAdviceCandidate[]): void {
  collectAbilityMaxFirstAction(abilities, out)
  collectUnspentApAction(abilities, out)
}

function collectPositioningActions(positioning: PositioningCoachingSection, out: RankedAdviceCandidate[]): void {
  if (positioning.burstDeaths >= BURST_DEATH_WARN_COUNT) {
    out.push({
      id: 'action-burst-deaths',
      dimension: 'positioning',
      priority: 'high',
      title: `Сократить мгновенные смерти (${positioning.burstDeaths} быстрее 3.5 с)`,
      evidence: `Средний TTK ${positioning.avgTimeToKillS ?? 0} с, в таверне проведено ${positioning.deadTimeSharePct}% матча.`,
      recommendation: 'Держать дистанцию до инициаторов, выходить в драку после ключевых CC врага и раньше закрывать защитный слот.',
      impactLabel: 'Выживаемость в файтах',
      rankScore: 88 + positioning.burstDeaths * 4,
    })
    return
  }

  if (positioning.benchDeaths !== null && positioning.totalDeaths >= positioning.benchDeaths + 2.5) {
    out.push({
      id: 'action-deaths',
      dimension: 'positioning',
      priority: 'medium',
      title: `Снизить число смертей (${positioning.totalDeaths} против ${positioning.benchDeaths})`,
      evidence: `Потеряно ${Math.round(positioning.totalDeadTimeS / 60)} мин времени в таверне (${positioning.deadTimeSharePct}% матча).`,
      recommendation: 'Не пушить глубокие линии без вижна на врагов и отступать сразу после размена объектива.',
      impactLabel: 'Сохранение темпа',
      rankScore: 76 + (positioning.totalDeaths - positioning.benchDeaths) * 4,
    })
  }
}

function scoreBuildInsightForAction(ins: BuildInsight): { rankScore: number, impactLabel: string } {
  if (ins.category === 'counter') {
    return {
      rankScore: ins.severity === 'high'
        ? 94
        : 76,
      impactLabel: 'Прямой контр-слот',
    }
  }
  if (ins.category === 'defense') {
    return {
      rankScore: ins.severity === 'high'
        ? 91
        : 74,
      impactLabel: 'Выживаемость билда',
    }
  }
  if (ins.category === 'offense') {
    return {
      rankScore: ins.severity === 'high'
        ? 88
        : 73,
      impactLabel: 'Урон по броне',
    }
  }
  if (ins.category === 'investment') {
    return {
      rankScore: ins.severity === 'high'
        ? 84
        : 70,
      impactLabel: 'Спайк 4.8k',
    }
  }
  return { rankScore: 50, impactLabel: 'Коррекция билда' }
}

function collectBuildActions(
  threat: ThreatProfile,
  insights: BuildInsight[],
  efficiency: BuildEfficiencyBreakdown | undefined,
  out: RankedAdviceCandidate[],
): void {
  const actionable = insights
    .filter(ins => ins.severity === 'high' || (ins.severity === 'medium' && ins.suggestedItems.length > 0))
    .map(ins => ({
      ins,
      meta: scoreBuildInsightForAction(ins),
    }))
    .sort((a, b) => b.meta.rankScore - a.meta.rankScore)

  const topBuild = actionable[0]
  if (topBuild) {
    const { ins, meta } = topBuild
    const names = ins.suggestedItems.slice(0, 2).map(i => i.name).join(' / ')
    const recommendation = names
      ? `В похожем матче заранее заложить ${names} в мидгейм-слот.`
      : 'Скорректировать один ситуативный слот под профиль угроз вражеского пика.'

    out.push({
      id: ins.id,
      dimension: 'build',
      priority: ins.severity,
      title: ins.title,
      evidence: ins.detail,
      recommendation,
      impactLabel: meta.impactLabel,
      iconKey: ins.iconKey,
      suggestedItems: ins.suggestedItems.slice(0, 2),
      rankScore: meta.rankScore,
    })
    return
  }

  if (efficiency && efficiency.ehpEfficiencyPct < 80 && efficiency.recommendedEhp > efficiency.actualEhp + 400) {
    const ehpGap = efficiency.recommendedEhp - efficiency.actualEhp
    const iconKey: keyof DeadlockSemanticIcons = threat.incomingDamage.spiritPct >= threat.incomingDamage.bulletPct
      ? 'spiritResist'
      : 'bulletResist'
    out.push({
      id: 'action-build-ehp',
      dimension: 'build',
      priority: 'medium',
      title: `Недобор выживаемости (-${ehpGap.toLocaleString('ru-RU')} боевого EHP)`,
      evidence: `Твой боевой EHP ${efficiency.actualEhp.toLocaleString('ru-RU')} против ${efficiency.recommendedEhp.toLocaleString('ru-RU')} у оптимального билда (${threat.incomingDamage.bulletPct}% Bullet / ${threat.incomingDamage.spiritPct}% Spirit).`,
      recommendation: 'Добавить один профильный резист под доминирующий тип урона вместо лишнего дублирующего слота урона.',
      impactLabel: `+${ehpGap.toLocaleString('ru-RU')} EHP`,
      iconKey,
      rankScore: 78,
    })
  }
}

/**
 * Synthesizes a unified, prioritized Top-3 coaching action plan across all 5 match dimensions,
 * preserving structured `suggestedItems` and shared IDs with `BuildInsight` for deduplication.
 */
export function buildCoachingActionPlan(params: {
  laning: LaningCoachingSection
  economy: EconomyCoachingSection
  abilities: AbilitiesCoachingSection
  positioning: PositioningCoachingSection
  threatProfile: ThreatProfile
  insights: BuildInsight[]
  buildAlignmentScore: number
  efficiencyBreakdown?: BuildEfficiencyBreakdown
}): CoachingActionItem[] {
  const candidates: RankedAdviceCandidate[] = []
  collectLaningActions(params.laning, candidates)
  collectEconomyActions(params.economy, candidates)
  collectAbilityActions(params.abilities, candidates)
  collectPositioningActions(params.positioning, candidates)
  collectBuildActions(params.threatProfile, params.insights, params.efficiencyBreakdown, candidates)

  candidates.sort((a, b) => b.rankScore - a.rankScore)
  const topActions: CoachingActionItem[] = candidates.slice(0, 3).map(({ rankScore: _, ...rest }) => rest)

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
