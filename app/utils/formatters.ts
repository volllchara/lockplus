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
import { formatDurationShort, formatMinSec } from '../../shared/utils/time'

export { formatDurationShort }

export function formatDuration(seconds: number): string {
  return formatMinSec(seconds)
}

export function formatSouls(amount: number): string {
  if (amount >= 1000) {
    return `${(amount / 1000).toFixed(1)}k`
  }
  return amount.toLocaleString('ru-RU')
}

export function formatSoulsExact(amount: number): string {
  return amount.toLocaleString('ru-RU')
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
  const map: Record<BuildStage, string> = {
    early: 'Ранняя игра',
    mid: 'Мидгейм',
    late: 'Лейтгейм',
  }
  return map[stage]
}

export function formatPhaseLabel(phase: 'lane' | 'mid' | 'late'): string {
  const map: Record<'lane' | 'mid' | 'late', string> = {
    lane: 'Линия',
    mid: 'Мид',
    late: 'Лейт',
  }
  return map[phase]
}

export function formatSeverityLabel(severity: ThreatSeverity): string {
  const map: Record<ThreatSeverity, string> = {
    low: 'Низкая',
    medium: 'Средняя',
    high: 'Критичная',
  }
  return map[severity]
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

export function formatMatchDateTime(startTimeS: number, utc = false): string {
  if (!Number.isFinite(startTimeS) || startTimeS <= 0)
    return '-'
  const date = new Date(startTimeS * 1000)
  if (Number.isNaN(date.getTime()))
    return '-'
  const parts = utc
    ? [
        date.getUTCDate(),
        date.getUTCMonth() + 1,
        date.getUTCFullYear(),
        date.getUTCHours(),
        date.getUTCMinutes(),
      ]
    : [
        date.getDate(),
        date.getMonth() + 1,
        date.getFullYear(),
        date.getHours(),
        date.getMinutes(),
      ]
  const [d, m, y, h, min] = parts
  const day = String(d).padStart(2, '0')
  const month = String(m).padStart(2, '0')
  const year = String(y).slice(-2)
  const hours = String(h).padStart(2, '0')
  const minutes = String(min).padStart(2, '0')
  return `${day}/${month}/${year} ${hours}:${minutes}`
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
  const map: Record<PlayerRoleProfile, string> = {
    carry: 'Керри',
    frontline: 'Фронтлайн',
    support: 'Саппорт',
    balanced: 'Универсал',
  }
  return map[role]
}

export function formatPillarLabel(pillar: PlayerRatingPillarKey): string {
  const map: Record<PlayerRatingPillarKey, string> = {
    laning: 'Линия',
    economy: 'Экономика',
    combat: 'Бой',
    utility: 'Утилити',
    objectives: 'Объекты',
    survival: 'Выживаемость',
  }
  return map[pillar]
}

export function formatVerdictLabel(verdict: PlayerVerdictTag, abandonMatchTimeS?: number | null): string {
  if (verdict === 'mvp')
    return 'MVP'
  if (verdict === 'svp')
    return 'SVP'
  if (verdict === 'ruiner')
    return 'Низкий импакт'
  if (verdict === 'leaver') {
    return abandonMatchTimeS && abandonMatchTimeS > 0
      ? `Ливнул ${formatDuration(abandonMatchTimeS)}`
      : 'Ливер'
  }
  return 'Вышел после лива'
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
  if (!trimmed || !CYRILLIC_RE.test(trimmed))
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
    ? `Текущий ранг игрока: ${rank.label}`
    : `Ранг в матче: ${rank.label}`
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
    data?: { message?: string, statusMessage?: string }
    statusMessage?: string
    message?: string
  } | null
  return (
    pickUserFriendlyMessage(e?.data?.message)
    || pickUserFriendlyMessage(e?.data?.statusMessage)
    || pickUserFriendlyMessage(e?.statusMessage)
    || pickUserFriendlyMessage(e?.message)
    || fallback
  )
}
