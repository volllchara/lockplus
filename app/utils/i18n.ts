import commonRu from '~~/i18n/locales/ru/common.json'
import errorsRu from '~~/i18n/locales/ru/errors.json'

type TranslationParams = Record<string, string | number>

interface I18nBridge {
  t: (key: string, params?: TranslationParams) => string
  getLocale: () => string
}

const LOCALE_TO_INTL: Record<string, string> = {
  ru: 'ru-RU',
  en: 'en-US',
}

const FALLBACK_MESSAGES: Record<string, unknown> = {
  ...commonRu,
  ...errorsRu,
}

let activeBridge: I18nBridge | null = null

export function registerI18nBridge(bridge: I18nBridge): void {
  activeBridge = bridge
}

export function getActiveLocale(): string {
  const raw = activeBridge?.getLocale() || 'ru'
  return LOCALE_TO_INTL[raw] ?? raw
}

function lookupPath(source: Record<string, unknown>, key: string): string | null {
  let cursor: unknown = source
  for (const segment of key.split('.')) {
    if (!cursor || typeof cursor !== 'object' || !(segment in cursor))
      return null
    cursor = (cursor as Record<string, unknown>)[segment]
  }
  return typeof cursor === 'string'
    ? cursor
    : null
}

function interpolate(template: string, params?: TranslationParams): string {
  if (!params)
    return template
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name]
    return value === undefined
      ? match
      : String(value)
  })
}

export function translate(key: string, params?: TranslationParams): string {
  if (activeBridge)
    return activeBridge.t(key, params)
  const fallback = lookupPath(FALLBACK_MESSAGES, key)
  return fallback !== null
    ? interpolate(fallback, params)
    : key
}
