<script setup lang="ts">
withDefaults(
  defineProps<{
    as?: 'dl-item' | 'div'
    label: string
    value?: string | number
    sub?: string
    tone?: 'default' | 'soul' | 'good' | 'warn' | 'danger'
    layout?: 'stack' | 'inline'
    size?: 'sm' | 'md' | 'lg'
    boxed?: boolean
  }>(),
  {
    as: 'dl-item',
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
    <component :is="as === 'dl-item' ? 'dt' : 'span'" class="ui-stat__label" :title="label">
      {{ label }}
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
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-xs);
  }

  &__label {
    font-size: var(--text-2xs);
    line-height: 1.3;
    color: var(--color-text-muted);
    letter-spacing: 0.02em;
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
    color: var(--color-soul);
  }

  &--good .ui-stat__value {
    color: var(--color-vitality-light);
  }

  &--warn .ui-stat__value {
    color: var(--color-weapon-light);
  }

  &--danger .ui-stat__value {
    color: var(--color-status-danger-light);
  }
}
</style>
