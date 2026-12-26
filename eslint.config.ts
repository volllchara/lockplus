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
    // Existing complex algorithm & sync modules - tracked for incremental decomposition
    files: [
      'shared/analyzer/*.ts',
      'server/utils/deadlock-client.ts',
      'server/api/match/*/analyze.get.ts',
    ],
    rules: {
      'sonarjs/cognitive-complexity': 'warn',
    },
  },
)
