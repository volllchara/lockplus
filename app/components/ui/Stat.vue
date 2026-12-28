<script setup lang="ts">
import { Info } from '@lucide/vue'

withDefaults(
  defineProps<{
    as?: 'dl-item' | 'div'
    label: string
    hint?: string
    hintAlign?: 'left' | 'right'
    value?: string | number
    sub?: string
    tone?: 'default' | 'soul' | 'good' | 'warn' | 'danger'
    layout?: 'stack' | 'inline'
    size?: 'sm' | 'md' | 'lg'
    boxed?: boolean
  }>(),
  {
    as: 'dl-item',
    hint: undefined,
    hintAlign: 'left',
    value: undefined,
    sub: undefined,
    tone: 'default',
    layout: 'stack',
    size: 'md',
    boxed: false,
  },
)
</script>

<template>
  <div
    class="ui-stat"
    :class="[
      `ui-stat--${layout}`,
      `ui-stat--${size}`,
      `ui-stat--${tone}`,
      { 'ui-stat--boxed': boxed },
    ]"
  >
    <component :is="as === 'dl-item' ? 'dt' : 'span'" class="ui-stat__label" :title="hint ? undefined : label">
      <span>{{ label }}</span>
      <UiPopover
        v-if="hint"
        :label="`Пояснение: ${label}`"
        :align="hintAlign"
        size="sm"
      >
        <template #trigger>
          <Info :size="12" :stroke-width="2" aria-hidden="true" />
        </template>
        <p class="ui-stat__hint-text">
          {{ hint }}
        </p>
      </UiPopover>
    </component>
    <component :is="as === 'dl-item' ? 'dd' : 'span'" class="ui-stat__value">
      <slot>{{ value }}</slot>
      <span v-if="sub" class="ui-stat__sub">{{ sub }}</span>
    </component>
  </div>
</template>

<style lang="scss" scoped>
.ui-stat {
  display: flex;
  flex-direction: column;
  gap: var(--space-3xs);
  min-width: 0;

  &--inline {
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-xs);
    padding-bottom: var(--space-3xs);
    border-bottom: 1px dashed var(--color-border-subtle);

    &:last-child {
      border-bottom: 0;
      padding-bottom: 0;
    }

    .ui-stat__value {
      justify-content: flex-end;
      text-align: right;
      min-width: 0;
    }
  }

  &--boxed {
    justify-content: space-between;
    gap: var(--space-2xs);
    padding: var(--space-xs) var(--space-sm);
    background: var(--color-bg-inset);
    border: 1px solid var(--color-border-default);
    border-radius: var(--radius-xs);
  }

  &__label {
    display: inline-flex;
    align-items: center;
    gap: var(--space-3xs);
    font-family: var(--font-mono);
    font-size: var(--text-2xs);
    font-weight: 500;
    line-height: 1.3;
    color: var(--color-text-muted);
    letter-spacing: 0.03em;
  }

  &__hint-text {
    margin: 0;
  }

  &__value {
    @include tabular-nums;

    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2xs);
    font-size: var(--text-sm);
    font-weight: 600;
    line-height: 1.3;
    color: var(--color-text-primary);
  }

  &__sub {
    font-family: var(--font-sans);
    font-size: var(--text-2xs);
    font-weight: 400;
    color: var(--color-text-muted);
  }

  &--sm .ui-stat__value {
    font-size: var(--text-xs);
  }

  &--lg .ui-stat__value {
    font-family: var(--font-display);
    font-size: var(--text-xl);
    line-height: 1.05;
  }

  &--soul .ui-stat__value {
    color: var(--color-soul-text);
  }

  &--good .ui-stat__value {
    color: var(--color-good-text);
  }

  &--warn .ui-stat__value {
    color: var(--color-brass-text);
  }

  &--danger .ui-stat__value {
    color: var(--color-danger-text);
  }
}
</style>
