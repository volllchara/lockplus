import type { Config } from 'stylelint'

export default {
  extends: [
    'stylelint-config-standard-scss',
    'stylelint-config-recommended-vue/scss',
  ],
  rules: {
    'max-nesting-depth': 3,
    'declaration-no-important': true,
    'color-no-hex': true,
    'selector-max-id': 0,
    'declaration-property-value-disallowed-list': {
      '/^border/': [/\bdouble\b/],
      'font-size': [/\d+px/],
    },
    'selector-class-pattern': null,
    'custom-property-empty-line-before': null,
    'color-function-notation': null,
    'alpha-value-notation': null,
    'scss/dollar-variable-empty-line-before': null,
    'no-descending-specificity': null,
  },
  overrides: [
    {
      files: ['app/assets/scss/_utilities.scss'],
      rules: {
        'declaration-no-important': null,
      },
    },
    {
      files: ['app/assets/scss/_tokens.scss', 'app/assets/scss/_base.scss'],
      rules: {
        'color-no-hex': null,
      },
    },
  ],
} satisfies Config
