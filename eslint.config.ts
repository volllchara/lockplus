import antfu from '@antfu/eslint-config'

export default antfu(
  {
    type: 'app',
    vue: {
      a11y: true,
    },
    typescript: true,
    antislop: true,
    stylistic: {
      indent: 2,
      quotes: 'single',
      semi: false,
    },
    ignores: [
      '.nuxt/**',
      '.output/**',
      'docs/ai/audits/**',
      'playwright-report/**',
      'test-results/**',
      'public/game-assets/**',
      'shared/generated/**',
      '**/*.css',
      '**/*.scss',
      '**/*.vue/*.scss',
      '**/*.vue/*.css',
    ],
  },
  {
    rules: {
      'vue/no-v-html': 'error',
      'vue/multi-word-component-names': 'off',
      'vue-a11y/label-has-for': [
        'error',
        {
          required: {
            some: ['nesting', 'id'],
          },
        },
      ],
      'no-undef': 'off',
    },
  },
  {
    files: ['shared/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            'vue',
            'nuxt',
            '#app',
            '#imports',
            'h3',
            'deadlock_api_client',
          ],
          patterns: [
            '~/services/*',
            '~/*',
            'app/*',
            'deadlock_api_client/*',
          ],
        },
      ],
    },
  },
  {
    files: ['app/components/ui/**/*.vue'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: ['deadlock_api_client'],
          patterns: ['~/services/*', 'deadlock_api_client/*'],
        },
      ],
    },
  },
  {
    files: ['app/pages/**/*.vue'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: ['deadlock_api_client'],
          patterns: ['deadlock_api_client/*'],
        },
      ],
    },
  },
)
