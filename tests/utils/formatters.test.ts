import { describe, expect, it } from 'vitest'
import { DeadlockClientError } from '../../app/services/deadlock/api'
import { extractApiError, formatMatchDateTime, formatMatchMode, formatTeamName } from '../../app/utils/formatters'

describe('formatTeamName', () => {
  it('maps team ids to faction names', () => {
    expect(formatTeamName(0)).toBe('Hidden King')
    expect(formatTeamName(1)).toBe('Archmother')
  })
})

describe('formatMatchMode', () => {
  it('prioritizes special gameMode over matchMode', () => {
    expect(formatMatchMode(4, 1)).toBe('Street Brawl')
    expect(formatMatchMode(4, 4)).toBe('Street Brawl')
    expect(formatMatchMode(2, 1)).toBe('1v1 Test')
    expect(formatMatchMode(3, 1)).toBe('Sandbox')
  })

  it('maps standard gameMode using matchMode', () => {
    expect(formatMatchMode(1, 1)).toBe('Unranked')
    expect(formatMatchMode(1, 2)).toBe('Private Lobby')
    expect(formatMatchMode(1, 3)).toBe('Co-op Bot')
    expect(formatMatchMode(1, 4)).toBe('Ranked')
    expect(formatMatchMode(1, 6)).toBe('Tutorial')
    expect(formatMatchMode(1, 7)).toBe('Hero Labs')
    expect(formatMatchMode(1, 8)).toBe('Placement')
  })

  it('falls back to Normal for unknown matchMode', () => {
    expect(formatMatchMode(1, 0)).toBe('Normal')
    expect(formatMatchMode(1, 99)).toBe('Normal')
  })
})

describe('formatMatchDateTime', () => {
  it('formats valid timestamps in ru-RU UTC format with zero padding', () => {
    const ts = Date.UTC(2026, 0, 5, 4, 7) / 1000
    expect(formatMatchDateTime(ts, true)).toBe('05.01.2026, 04:07')
  })

  it('returns placeholder for non-positive, non-finite, or out-of-range timestamps', () => {
    expect(formatMatchDateTime(0, true)).toBe('-')
    expect(formatMatchDateTime(-100, true)).toBe('-')
    expect(formatMatchDateTime(Number.NaN, true)).toBe('-')
    expect(formatMatchDateTime(Number.POSITIVE_INFINITY, true)).toBe('-')
    expect(formatMatchDateTime(1e16, true)).toBe('-')
  })
})

describe('extractApiError', () => {
  it('returns DeadlockClientError message directly', () => {
    const err = new DeadlockClientError(429, 'Deadlock API временно ограничил частоту запросов.')
    expect(extractApiError(err, 'Fallback')).toBe('Deadlock API временно ограничил частоту запросов.')
  })

  it('falls back instead of leaking raw English runtime or Axios errors', () => {
    expect(extractApiError(new Error('Network Error'), 'Сбой сети.')).toBe('Сбой сети.')
    expect(extractApiError(new TypeError('Cannot read properties of undefined'), 'Внутренняя ошибка.')).toBe('Внутренняя ошибка.')
  })

  it('extracts localized Russian message from structured error objects', () => {
    expect(extractApiError({ statusMessage: 'Матч не найден.' }, 'Fallback')).toBe('Матч не найден.')
    expect(extractApiError({ statusMessage: 'Page not found' }, 'Страница не найдена.')).toBe('Страница не найдена.')
  })
})
