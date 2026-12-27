import type { BuildStage, ItemSlotType, ThreatSeverity } from '~~/shared/types/deadlock'

export function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds))
  const mins = Math.floor(safe / 60)
  const secs = safe % 60
  return `${mins}:${String(secs).padStart(2, '0')}`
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
    ? 'Amber Hand'
    : 'Sapphire Flame'
}

export function extractApiError(err: unknown, fallback: string): string {
  const e = err as {
    data?: { message?: string, statusMessage?: string }
    statusMessage?: string
    message?: string
  } | null
  return e?.data?.message || e?.data?.statusMessage || e?.statusMessage || fallback
}
