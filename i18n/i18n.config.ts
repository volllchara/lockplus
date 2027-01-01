function russianPluralRule(choice: number, choicesLength: number): number {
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

export default defineI18nConfig(() => ({
  legacy: false,
  locale: 'ru',
  fallbackLocale: 'ru',
  pluralRules: {
    ru: russianPluralRule,
  },
  datetimeFormats: {
    ru: {
      short: {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      },
      dateOnly: {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      },
    },
  },
  numberFormats: {
    ru: {
      decimal: {
        style: 'decimal',
      },
      percent: {
        style: 'percent',
        maximumFractionDigits: 1,
      },
    },
  },
}))
