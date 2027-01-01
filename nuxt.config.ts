export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  ssr: false,
  telemetry: false,
  devtools: { enabled: false },

  modules: ['@nuxtjs/i18n'],

  i18n: {
    defaultLocale: 'ru',
    strategy: 'no_prefix',
    detectBrowserLanguage: false,
    vueI18n: './i18n.config.ts',
    locales: [
      {
        code: 'ru',
        language: 'ru-RU',
        name: 'Русский',
        files: [
          'ru/common.json',
          'ru/errors.json',
          'ru/search.json',
          'ru/match.json',
          'ru/player.json',
          'ru/build.json',
          'ru/threats.json',
          'ru/coaching.json',
          'ru/analyzer.json',
          'ru/analyzer-match.json',
          'ru/analyzer-advice.json',
        ],
      },
    ],
  },

  runtimeConfig: {
    public: {
      deadlockApiBase: 'https://api.deadlock-api.com',
    },
  },

  routeRules: {
    '/fonts/**': {
      headers: {
        'cache-control': 'public, max-age=31536000, immutable',
      },
    },
  },

  app: {
    head: {
      htmlAttrs: { lang: 'ru' },
      title: 'LOCK+ - Анализ матчей Deadlock',
      meta: [
        { charset: 'utf-8' },
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        {
          name: 'description',
          content:
            'Анализ матчей Deadlock по Match ID: профиль угроз, статистика предметов против вражеского пика и рекомендации оптимального билда.',
        },
        { name: 'theme-color', content: '#13110e' },
      ],
      link: [
        {
          rel: 'stylesheet',
          href: '/fonts/fonts.css',
        },
        {
          rel: 'preload',
          href: '/fonts/ibm-plex-sans-cyrillic.woff2',
          as: 'font',
          type: 'font/woff2',
          crossorigin: 'anonymous',
        },
        {
          rel: 'preload',
          href: '/fonts/ibm-plex-sans-latin.woff2',
          as: 'font',
          type: 'font/woff2',
          crossorigin: 'anonymous',
        },
        {
          rel: 'preload',
          href: '/fonts/oswald-cyrillic.woff2',
          as: 'font',
          type: 'font/woff2',
          crossorigin: 'anonymous',
        },
        {
          rel: 'preload',
          href: '/fonts/oswald-latin.woff2',
          as: 'font',
          type: 'font/woff2',
          crossorigin: 'anonymous',
        },
        { rel: 'preconnect', href: 'https://assets-bucket.deadlock-api.com', crossorigin: '' },
      ],
    },
  },

  css: ['~/assets/scss/main.scss'],

  components: [
    '~/components',
    { path: '~/widgets', pathPrefix: false },
  ],

  vite: {
    css: {
      preprocessorOptions: {
        scss: {
          additionalData: '@use "~/assets/scss/breakpoints" as *; @use "~/assets/scss/mixins" as *;',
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
    nodeTsConfig: {
      compilerOptions: {
        types: ['node'],
      },
      include: [
        '../e2e/**/*',
        '../scripts/**/*',
        '../playwright.config.ts',
        '../vitest.config.ts',
      ],
    },
  },
})
