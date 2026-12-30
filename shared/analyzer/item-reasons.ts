import type {
  BuildStage,
  InvestmentComparisonSummary,
  ItemSlotType,
  SlotRole,
  ThreatProfile,
} from '../types/deadlock'
import type { CandidateItem } from './optimizer'
import { INVESTMENT_SPIKE_4800 } from '../constants/analysis-thresholds'
import { formatCountRu } from '../utils/pluralize'
import { COUNTER_KEYS } from './optimizer'

const SLOT_LABELS_RU: Record<ItemSlotType, string> = {
  weapon: 'Оружие',
  vitality: 'Живучесть',
  spirit: 'Мистика',
}

export function classifyStageByTierOrTime(
  tier: number,
  timeS: number | null,
  durationS: number,
): BuildStage {
  if (timeS !== null && durationS > 0) {
    const ratio = timeS / durationS
    if (ratio <= 0.34 && tier <= 2)
      return 'early'
    if (ratio <= 0.68 && tier <= 3)
      return 'mid'
    if (tier >= 4 || ratio > 0.68)
      return 'late'
  }
  if (tier <= 1)
    return 'early'
  if (tier <= 3)
    return 'mid'
  return 'late'
}

export function classifySlotRole(
  cand: CandidateItem,
  threatIntensity: Float64Array,
  recInvestments: Record<ItemSlotType, InvestmentComparisonSummary['recommended']['weapon']>,
): SlotRole {
  let maxCounterDrive = 0
  for (let t = 0; t < COUNTER_KEYS.length; t++) {
    const drive = cand.tagVec[t]! * threatIntensity[t]!
    if (drive > maxCounterDrive)
      maxCounterDrive = drive
  }

  // Allow popular counter items (e.g. Toxic Bullets, Spirit Shielding) to keep 'counter' role when threat is strong
  if (maxCounterDrive >= 0.48)
    return 'counter'
  if (cand.pickRate >= 0.45 && maxCounterDrive < 0.48)
    return 'core'
  if (maxCounterDrive >= 0.38)
    return 'counter'

  const slotInv = recInvestments[cand.item.slotType]
  if (
    slotInv.hitSpike4800
    && slotInv.souls <= 9600
    && slotInv.souls - cand.item.cost < INVESTMENT_SPIKE_4800
  ) {
    return 'investment'
  }

  return 'core'
}

function collectShredCounterReasons(cand: CandidateItem, threat: ThreatProfile, out: string[]): void {
  const dominant = threat.outgoingDamage.dominantType
  const needsBulletShred
    = dominant !== 'spirit'
      && (threat.enemyDefenses.bulletResistItems >= 2 || (threat.enemyDefenses.weightedBulletResistPct ?? 0) >= 20)
  const needsSpiritShred
    = dominant !== 'bullet'
      && (threat.enemyDefenses.spiritResistItems >= 2 || (threat.enemyDefenses.weightedSpiritResistPct ?? 0) >= 20)

  if (cand.rawTags.includes('bullet_shred') && needsBulletShred)
    out.push(`Пробивает Bullet-броню (${threat.enemyDefenses.bulletResistItems} сл.)`)
  if (cand.rawTags.includes('spirit_shred') && needsSpiritShred)
    out.push(`Снижает Spirit-броню (${threat.enemyDefenses.spiritResistItems} сл.)`)
}

function buildCounterReasons(cand: CandidateItem, threat: ThreatProfile): string[] {
  const out: string[] = []
  if (cand.rawTags.includes('anti_heal') && threat.severities.healThreat !== 'low')
    out.push(`Против хила (${threat.enemyHealingPerMin.toLocaleString('ru-RU')}/мин)`)
  if (cand.rawTags.includes('spirit_defense') && threat.severities.spiritThreat !== 'low')
    out.push(`Против ${threat.incomingDamage.spiritPct}% Spirit-урона`)
  if (cand.rawTags.includes('bullet_defense') && threat.severities.bulletThreat !== 'low')
    out.push(`Против ${threat.incomingDamage.bulletPct}% Bullet-урона`)
  if (cand.rawTags.includes('melee_defense') && threat.incomingDamage.meleePct >= 14)
    out.push(`Против ${threat.incomingDamage.meleePct}% Melee-урона`)
  if (cand.rawTags.includes('anti_cc') && threat.severities.ccThreat !== 'low')
    out.push(`Против контроля (${threat.enemyCcSeconds.hardCc} с)`)
  collectShredCounterReasons(cand, threat, out)
  if (cand.rawTags.includes('anti_mobility') && threat.severities.mobilityThreat !== 'low')
    out.push(`Контрит мобильность (${formatCountRu(threat.enemyMobilityThreats, 'цель', 'цели', 'целей')})`)
  return out
}

function resolveWpaStateHint(cand: CandidateItem, threat: ThreatProfile): string {
  const hasState = cand.stateWpaLow !== null && cand.stateWpaLow !== undefined && cand.stateWpaLow >= 0.4
  if (!hasState)
    return 'чистый вклад'
  if (threat.context.economyState === 'behind')
    return 'при отставании'
  if (threat.context.economyState === 'ahead')
    return 'при преимуществе'
  return 'чистый вклад'
}

function buildStatisticalProofReason(cand: CandidateItem, threat: ThreatProfile): string | null {
  if (cand.topCounteredEnemy && cand.topCounteredEnemy.liftPct >= 1.4)
    return `Сильно против ${cand.topCounteredEnemy.heroName} (+${cand.topCounteredEnemy.liftPct.toFixed(1)}% WR)`
  if (cand.matchupWinRate !== null && cand.metaWinRate !== null && cand.matchupWinRate - cand.metaWinRate >= 1.2)
    return `+${(cand.matchupWinRate - cand.metaWinRate).toFixed(1)}% WR против пика`
  if (cand.wpaLow !== null && cand.wpaLow >= 0.4)
    return `+${cand.wpaLow.toFixed(1)}% WPA (${resolveWpaStateHint(cand, threat)})`
  if (cand.flowDelta !== null && cand.flowDelta >= 1.0)
    return `+${cand.flowDelta.toFixed(1)}% к винрейту`
  return null
}

export function buildItemReasons(
  cand: CandidateItem,
  role: SlotRole,
  threat: ThreatProfile,
  recInvestments: InvestmentComparisonSummary['recommended'],
): string[] {
  const reasons: string[] = []
  const proofReason = buildStatisticalProofReason(cand, threat)
  const counterReasons = buildCounterReasons(cand, threat)

  if (role === 'counter' || (role === 'core' && counterReasons.length > 0)) {
    reasons.push(...counterReasons.slice(0, proofReason
      ? 1
      : 2))
  }

  if (role === 'investment') {
    const inv = recInvestments[cand.item.slotType]
    reasons.push(`Закрывает спайк 4.8k (${SLOT_LABELS_RU[cand.item.slotType]}: +${inv.spike4800Bonus}${inv.bonusUnit})`)
  }

  if (proofReason)
    reasons.push(proofReason)

  if (reasons.length === 0) {
    reasons.push(cand.pickRate >= 0.3
      ? `Ключевой слот ветки "${SLOT_LABELS_RU[cand.item.slotType]}"`
      : `Усиливает ветку "${SLOT_LABELS_RU[cand.item.slotType]}"`)
  }

  return reasons
}
