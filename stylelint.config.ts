import type { Config } from 'stylelint'

export default {
  extends: [
    'stylelint-config-standard-scss',
    'stylelint-config-recommended-vue/scss',
  ],
  rules: {
    'max-nesting-depth': 3,
    'declaration-no-important': true,
    'selector-class-pattern': null,
    'custom-property-empty-line-before': null,
    'color-function-notation': null,
    'alpha-value-notation': null,
    'scss/dollar-variable-empty-line-before': null,
    'no-descending-specificity': null,
    'property-no-unknown': [
      true,
      {
        ignoreProperties: ['text-box-trim', 'text-box-edge', 'print-color-adjust'],
      },
    ],
  },
  overrides: [
    {
      files: ['app/assets/scss/_utilities.scss'],
      rules: {
        'declaration-no-important': null,
      },
    },
  ],
} satisfies Config
