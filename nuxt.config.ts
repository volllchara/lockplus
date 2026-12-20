export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  telemetry: false,
  devtools: { enabled: false },
  modules: ['@nuxt/eslint'],

  runtimeConfig: {
    deadlockApiBase: 'https://api.deadlock-api.com',
    deadlockApiKey: '',
  },

  app: {
    head: {
      htmlAttrs: { lang: 'ru' },
      title: 'LOCK+ — Адаптивный разбор билдов Deadlock',
      meta: [
        { charset: 'utf-8' },
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        {
          name: 'description',
          content:
            'Анализ матчей Deadlock по Match ID: профиль угроз, статистика предметов против вражеского пика и рекомендации оптимального билда.',
        },
        { name: 'theme-color', content: '#0c0e12' },
      ],
      link: [
        { rel: 'preconnect', href: 'https://assets-bucket.deadlock-api.com', crossorigin: '' },
      ],
    },
  },

  css: ['~/assets/scss/main.scss'],

  vite: {
    css: {
      preprocessorOptions: {
        scss: {
          additionalData: '@use "~/assets/scss/mixins" as *;',
        },
      },
    },
  },

  typescript: {
    strict: true,
    typeCheck: false,
    tsConfig: {
      include: ['../tests/**/*'],
    },
  },
})
