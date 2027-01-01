import type {
  BuildStage,
  ItemSlotType,
  PlayerPerformanceRating,
  PlayerRankSource,
  PlayerRatingGrade,
  PlayerRatingPillarKey,
  PlayerRoleProfile,
  PlayerVerdictTag,
  ResolvedBadgeInfo,
  ThreatSeverity,
} from '~~/shared/types/deadlock'

import { getActiveLocale, translate } from './i18n'

export { formatMinSec as formatDuration, formatDurationShort } from '~~/shared/utils/time'

const dateTimeFormatterCache = new Map<string, Intl.DateTimeFormat>()

function getDateTimeFormatter(locale: string, utc: boolean): Intl.DateTimeFormat {
  const cacheKey = `${locale}|${utc ? 'utc' : 'local'}`
  let formatter = dateTimeFormatterCache.get(cacheKey)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      ...(utc
        ? { timeZone: 'UTC' }
        : {}),
    })
    dateTimeFormatterCache.set(cacheKey, formatter)
  }
  return formatter
}

export function formatNumber(amount: number, locale = getActiveLocale()): string {
  return amount.toLocaleString(locale)
}

export function formatSouls(amount: number): string {
  if (amount >= 1000) {
    return `${(amount / 1000).toFixed(1)}k`
  }
  return formatNumber(amount)
}

export function formatSoulsExact(amount: number): string {
  return formatNumber(amount)
}

export function formatSlotLabel(slot: ItemSlotType): string {
  const map: Record<ItemSlotType, string> = {
    weapon: 'Weapon',
    vitality: 'Vitality',
    spirit: 'Spirit',
  }
  return map[slot]
}

export function formatStageLabel(stage: BuildStage): string {
  return translate(`stages.${stage}`)
}

export function formatPhaseLabel(phase: 'lane' | 'mid' | 'late'): string {
  return translate(`phases.${phase}`)
}

export function formatSeverityLabel(severity: ThreatSeverity): string {
  return translate(`severity.${severity}`)
}

export function severityToBadgeTone(severity: ThreatSeverity): 'danger' | 'warn' | 'good' {
  if (severity === 'high')
    return 'danger'
  if (severity === 'medium')
    return 'warn'
  return 'good'
}

export function formatTeamName(team: 0 | 1): string {
  return team === 0
    ? 'Hidden King'
    : 'Archmother'
}

export function formatMatchMode(gameMode: number, matchMode: number): string {
  if (gameMode === 4)
    return 'Street Brawl'
  if (gameMode === 2)
    return '1v1 Test'
  if (gameMode === 3)
    return 'Sandbox'

  const matchModeMap: Record<number, string> = {
    1: 'Unranked',
    2: 'Private Lobby',
    3: 'Co-op Bot',
    4: 'Ranked',
    6: 'Tutorial',
    7: 'Hero Labs',
    8: 'Placement',
  }
  return matchModeMap[matchMode] ?? 'Normal'
}

export function formatMatchDateTime(
  startTimeS: number,
  utc = false,
  locale = getActiveLocale(),
): string {
  if (!Number.isFinite(startTimeS) || startTimeS <= 0)
    return '-'
  const date = new Date(startTimeS * 1000)
  if (Number.isNaN(date.getTime()))
    return '-'
  return getDateTimeFormatter(locale, utc).format(date)
}

export function gradeToBadgeTone(grade: PlayerRatingGrade): 'soul' | 'good' | 'neutral' | 'warn' | 'danger' {
  if (grade === 'S+' || grade === 'S' || grade === 'S-')
    return 'soul'
  if (grade === 'A+' || grade === 'A' || grade === 'A-')
    return 'good'
  if (grade === 'B+' || grade === 'B' || grade === 'B-')
    return 'neutral'
  if (grade === 'C+' || grade === 'C' || grade === 'C-')
    return 'warn'
  return 'danger'
}

const VERDICT_PRIORITY: readonly PlayerVerdictTag[] = [
  'mvp',
  'svp',
  'leaver',
  'ruiner',
  'left_safe',
]

export function resolvePrimaryVerdict(rating: PlayerPerformanceRating | undefined): PlayerVerdictTag | null {
  if (!rating || rating.verdicts.length === 0)
    return null
  for (const tag of VERDICT_PRIORITY) {
    if (rating.verdicts.includes(tag))
      return tag
  }
  return null
}

export function formatRoleLabel(role: PlayerRoleProfile): string {
  return translate(`roles.${role}`)
}

export function formatPillarLabel(pillar: PlayerRatingPillarKey): string {
  return translate(`pillars.${pillar}`)
}

export function formatVerdictLabel(verdict: PlayerVerdictTag, abandonMatchTimeS?: number | null): string {
  if (verdict === 'mvp')
    return translate('verdicts.mvp')
  if (verdict === 'svp')
    return translate('verdicts.svp')
  if (verdict === 'ruiner')
    return translate('verdicts.ruiner')
  if (verdict === 'leaver') {
    return abandonMatchTimeS && abandonMatchTimeS > 0
      ? translate('verdicts.leaverAt', {
          time: formatDuration(abandonMatchTimeS),
        })
      : translate('verdicts.leaver')
  }
  return translate('verdicts.leftSafe')
}

export function verdictToBadgeTone(verdict: PlayerVerdictTag): 'soul' | 'accent' | 'danger' | 'neutral' {
  if (verdict === 'mvp')
    return 'soul'
  if (verdict === 'svp')
    return 'accent'
  if (verdict === 'ruiner' || verdict === 'leaver')
    return 'danger'
  return 'neutral'
}

const CYRILLIC_RE = /\p{Script=Cyrillic}/u

function pickUserFriendlyMessage(raw: unknown): string | null {
  if (typeof raw !== 'string')
    return null
  const trimmed = raw.trim()
  if (!trimmed)
    return null
  if (getActiveLocale().startsWith('ru') && !CYRILLIC_RE.test(trimmed))
    return null
  return trimmed
}

export function formatPlayerRankTooltip(
  rank: ResolvedBadgeInfo | null | undefined,
  rankSource?: PlayerRankSource | null,
): string | undefined {
  if (!rank)
    return undefined
  return rankSource === 'current'
    ? translate('ranks.currentTooltip', { label: rank.label })
    : translate('ranks.matchTooltip', { label: rank.label })
}

export function formatMatchIsoDateTime(startTimeS: number): string | undefined {
  if (!Number.isFinite(startTimeS) || startTimeS <= 0)
    return undefined
  const d = new Date(startTimeS * 1000)
  return Number.isNaN(d.getTime())
    ? undefined
    : d.toISOString()
}

export function scrollIntoViewRespectingMotion(
  el: Element | null | undefined,
  block: ScrollLogicalPosition = 'start',
): void {
  if (!el || typeof window === 'undefined')
    return
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  el.scrollIntoView({
    behavior: reducedMotion ? 'auto' : 'smooth',
    block,
  })
}

export function isRetryableApiError(err: unknown): boolean {
  if (err && typeof err === 'object' && 'statusCode' in err) {
    const code = (err as { statusCode?: unknown }).statusCode
    if (code === 400 || code === 422)
      return false
  }
  return true
}

export function extractApiError(err: unknown, fallback: string): string {
  if (err instanceof Error) {
    if (err.name === 'DeadlockClientError' && err.message.trim())
      return err.message.trim()
    const localized = pickUserFriendlyMessage(err.message)
    if (localized)
      return localized
  }
  const e = err as {
    statusMessage?: string
    message?: string
  } | null
  return (
    pickUserFriendlyMessage(e?.statusMessage)
    || pickUserFriendlyMessage(e?.message)
    || fallback
  )
}
