import analyzerAdviceRu from '../../i18n/locales/ru/analyzer-advice.json'
import analyzerMatchRu from '../../i18n/locales/ru/analyzer-match.json'
import analyzerRu from '../../i18n/locales/ru/analyzer.json'

export type SharedTranslationParams = Record<string, string | number>

export interface SharedTranslator {
  t: (key: string, params?: SharedTranslationParams, pluralCount?: number) => string
  getLocale: () => string
}

const LOCALE_TO_INTL: Record<string, string> = {
  ru: 'ru-RU',
  en: 'en-US',
}

const FALLBACK_MESSAGES: Record<string, unknown> = {
  analyzer: {
    ...analyzerRu.analyzer,
    ...analyzerMatchRu.analyzer,
    ...analyzerAdviceRu.analyzer,
  },
}

let activeTranslator: SharedTranslator | null = null

export function registerSharedTranslator(translator: SharedTranslator): void {
  activeTranslator = translator
}

export function getSharedLocale(): string {
  const raw = activeTranslator?.getLocale() || 'ru'
  return LOCALE_TO_INTL[raw] ?? raw
}

function selectRussianPluralIndex(choice: number, choicesLength: number): number {
  const abs = Math.abs(choice)
  if (!Number.isInteger(abs))
    return Math.min(1, choicesLength - 1)
  const mod100 = abs % 100
  const mod10 = abs % 10
  if (mod100 >= 11 && mod100 <= 19)
    return Math.min(2, choicesLength - 1)
  if (mod10 === 1)
    return 0
  if (mod10 >= 2 && mod10 <= 4)
    return Math.min(1, choicesLength - 1)
  return Math.min(2, choicesLength - 1)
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

function interpolate(template: string, params?: SharedTranslationParams): string {
  if (!params)
    return template
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name]
    return value === undefined
      ? match
      : String(value)
  })
}

export function translateAnalyzer(
  key: string,
  params?: SharedTranslationParams,
  pluralCount?: number,
): string {
  const fullKey = `analyzer.${key}`
  if (activeTranslator)
    return activeTranslator.t(fullKey, params, pluralCount)

  const raw = lookupPath(FALLBACK_MESSAGES, fullKey)
  if (raw === null)
    return fullKey

  let template = raw
  if (pluralCount !== undefined && raw.includes(' | ')) {
    const choices = raw.split(' | ')
    const idx = selectRussianPluralIndex(pluralCount, choices.length)
    template = choices[idx] ?? choices[choices.length - 1] ?? raw
  }

  return interpolate(template, params)
}

export function formatSharedNumber(value: number): string {
  return value.toLocaleString(getSharedLocale())
}
