<script setup lang="ts">
withDefaults(
  defineProps<{
    label: string
    value?: string | number
    sub?: string
    tone?: 'default' | 'soul' | 'good' | 'warn' | 'danger'
    layout?: 'stack' | 'inline'
    size?: 'sm' | 'md' | 'lg'
    boxed?: boolean
  }>(),
  {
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
    <dt class="ui-stat__label">
      {{ label }}
    </dt>
    <dd class="ui-stat__value">
      <slot>{{ value }}</slot>
      <span v-if="sub" class="ui-stat__sub">{{ sub }}</span>
    </dd>
  </div>
</template>

<style lang="scss" scoped>
.ui-stat {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;

  &--inline {
    flex-direction: row;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-xs);
  }

  &--boxed {
    justify-content: space-between;
    padding: var(--space-xs) var(--space-sm);
    background: var(--color-bg-inset);
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-xs);
  }

  &__label {
    font-size: var(--text-2xs);
    color: var(--color-text-muted);
    letter-spacing: 0.02em;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  &__value {
    @include tabular-nums;

    display: inline-flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 4px;
    font-size: var(--text-sm);
    font-weight: 600;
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
    font-family: var(--font-poster);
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
