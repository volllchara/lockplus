export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  telemetry: false,
  devtools: { enabled: false },

  runtimeConfig: {
    deadlockApiBase: 'https://api.deadlock-api.com',
    deadlockApiKey: '',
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
        { name: 'theme-color', content: '#0f0e0c' },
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
        {
          rel: 'preload',
          href: '/fonts/ibm-plex-mono-500-cyrillic.woff2',
          as: 'font',
          type: 'font/woff2',
          crossorigin: 'anonymous',
        },
        {
          rel: 'preload',
          href: '/fonts/ibm-plex-mono-500-latin.woff2',
          as: 'font',
          type: 'font/woff2',
          crossorigin: 'anonymous',
        },
        {
          rel: 'preload',
          href: '/fonts/ibm-plex-mono-600-cyrillic.woff2',
          as: 'font',
          type: 'font/woff2',
          crossorigin: 'anonymous',
        },
        {
          rel: 'preload',
          href: '/fonts/ibm-plex-mono-600-latin.woff2',
          as: 'font',
          type: 'font/woff2',
          crossorigin: 'anonymous',
        },
        { rel: 'preconnect', href: 'https://assets-bucket.deadlock-api.com', crossorigin: '' },
      ],
    },
  },

  css: ['~/assets/scss/main.scss'],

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
  },
})
