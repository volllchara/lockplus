import { registerSharedTranslator } from '~~/shared/i18n'
import { registerI18nBridge } from '~/utils/i18n'

export default defineNuxtPlugin((nuxtApp) => {
  const i18n = nuxtApp.$i18n as {
    t: (key: string, params?: Record<string, string | number>, plural?: number) => string
    locale: { value: string }
  } | undefined

  if (!i18n)
    return

  registerI18nBridge({
    t: (key, params) => (params
      ? i18n.t(key, params)
      : i18n.t(key)),
    getLocale: () => i18n.locale.value,
  })

  registerSharedTranslator({
    t: (key, params, pluralCount) => {
      if (pluralCount !== undefined)
        return i18n.t(key, params ?? {}, pluralCount)
      return params
        ? i18n.t(key, params)
        : i18n.t(key)
    },
    getLocale: () => i18n.locale.value,
  })
})
