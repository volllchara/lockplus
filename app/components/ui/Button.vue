<script setup lang="ts">
const props = withDefaults(
  defineProps<{
    variant?: 'primary' | 'secondary' | 'ghost'
    size?: 'sm' | 'md' | 'lg'
    to?: string
    type?: 'button' | 'submit' | 'reset'
    disabled?: boolean
    block?: boolean
  }>(),
  {
    variant: 'secondary',
    size: 'md',
    to: undefined,
    type: 'button',
    disabled: false,
    block: false,
  },
)

const NuxtLinkComp = resolveComponent('NuxtLink')

const classes = computed(() => [
  'ui-btn',
  `ui-btn--${props.variant}`,
  `ui-btn--${props.size}`,
  { 'ui-btn--block': props.block },
])
</script>

<template>
  <component
    :is="to ? NuxtLinkComp : 'button'"
    :to="to"
    :type="to ? undefined : type"
    :disabled="to ? undefined : disabled"
    :class="classes"
  >
    <slot />
  </component>
</template>

<style lang="scss" scoped>
.ui-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  font-weight: 600;
  line-height: 1;
  text-align: center;
  white-space: nowrap;

  @include optical-text;

  > span {
    @include optical-text;
  }

  border-radius: var(--radius-sm);
  border: 1px solid transparent;
  transition:
    background-color var(--transition-fast),
    border-color var(--transition-fast),
    color var(--transition-fast),
    filter var(--transition-fast);

  @include focus-ring;

  &:disabled {
    opacity: 0.48;
    cursor: not-allowed;
  }

  &--sm {
    height: var(--control-sm);
    padding: 0 var(--space-sm);
    font-size: var(--text-xs);
  }

  &--md {
    height: var(--control-md);
    padding: 0 var(--space-md);
    font-size: var(--text-sm);
  }

  &--lg {
    height: var(--control-lg);
    padding: 0 var(--space-lg);
    font-size: var(--text-sm);
  }

  &--block {
    width: 100%;
  }

  &--primary {
    color: var(--color-text-inverse);
    background: var(--color-weapon);
    border-color: var(--color-weapon-light);
    font-weight: 700;

    &:hover:not(:disabled) {
      filter: brightness(1.08);
    }
  }

  &--secondary {
    color: var(--color-text-primary);
    background: var(--color-bg-elevated);
    border-color: var(--color-border-default);

    &:hover:not(:disabled) {
      background: var(--color-bg-hover);
      border-color: var(--color-border-strong);
    }
  }

  &--ghost {
    color: var(--color-text-secondary);
    background: transparent;
    border-color: transparent;

    &:hover:not(:disabled) {
      color: var(--color-text-primary);
      background: var(--color-bg-elevated);
    }
  }
}
</style>
