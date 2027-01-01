import { describe, expect, it } from 'vitest'
import { getActiveLocale, translate } from '../../app/utils/i18n'
import { formatSharedNumber, getSharedLocale, translateAnalyzer } from '../../shared/i18n'

describe('app/utils/i18n', () => {
  it('defaults to ru-RU locale outside Nuxt runtime', () => {
    expect(getActiveLocale()).toBe('ru-RU')
  })

  it('resolves nested keys and interpolates parameters from fallback ru dictionaries', () => {
    expect(translate('actions.retry')).toBe('Повторить')
    expect(translate('playerFallback', { id: 42 })).toBe('Игрок #42')
    expect(translate('api.overloaded', { status: 503, retryHint: '' })).toBe(
      'Аналитическая база Deadlock API сейчас перегружена (503).',
    )
  })

  it('returns the raw key when missing from fallback dictionaries', () => {
    expect(translate('nonexistent.key')).toBe('nonexistent.key')
  })
})

describe('shared/i18n', () => {
  it('defaults to ru-RU locale and formats numbers accordingly', () => {
    expect(getSharedLocale()).toBe('ru-RU')
    expect(formatSharedNumber(12345)).toBe((12345).toLocaleString('ru-RU'))
  })

  it('resolves analyzer keys across all 3 split locale files with Russian pluralization', () => {
    expect(translateAnalyzer('slots.weapon')).toBe('Оружие')
    expect(translateAnalyzer('matchOverview.scenarioCloseLabel')).toBe('Равная игра до лейта')
    expect(translateAnalyzer('advice.insights.balancedTitle')).toBe('Ровный матч без перекосов')
    expect(translateAnalyzer('ratings.deathsCount', { count: 1 }, 1)).toBe('1 смерть')
    expect(translateAnalyzer('ratings.deathsCount', { count: 3 }, 3)).toBe('3 смерти')
    expect(translateAnalyzer('ratings.deathsCount', { count: 5 }, 5)).toBe('5 смертей')
    expect(translateAnalyzer('ratings.deathsCount', { count: 11 }, 11)).toBe('11 смертей')
  })
})
