import { describe, expect, it } from 'vitest'
import { getActiveLocale, translate } from '../../app/utils/i18n'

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
