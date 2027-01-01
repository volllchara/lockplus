import { translateAnalyzer } from '../i18n'

export function formatDurationShort(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds))
  const mins = Math.floor(safe / 60)
  const secs = safe % 60
  return mins > 0
    ? translateAnalyzer('time.durationMinSec', {
        mins,
        secs: String(secs).padStart(2, '0'),
      })
    : translateAnalyzer('time.durationSec', { secs })
}

export function formatMinSec(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds))
  const mins = Math.floor(safe / 60)
  const secs = safe % 60
  return `${mins}:${String(secs).padStart(2, '0')}`
}

/**
 * Returns a UTC-day-quantized Unix timestamp (in seconds) `daysAgo` days ago
 * so CDN/ClickHouse cache keys remain stable across requests within the same UTC day.
 */
export function quantizeMinTimestampDays(daysAgo: number, nowMs = Date.now()): number {
  const nowDayStartS = Math.floor(nowMs / 86_400_000) * 86_400
  return nowDayStartS - daysAgo * 86_400
}
