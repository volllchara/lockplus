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
  letter-spacing: 0.03em;
  white-space: nowrap;
  border-radius: var(--radius-sm);
  border: 1px solid transparent;
  transition:
    background-color var(--transition-fast),
    border-color var(--transition-fast),
    color var(--transition-fast),
    transform var(--transition-fast);

  @include optical-text;
  @include focus-ring;

  > span {
    @include optical-text;
  }

  &:active:not(:disabled) {
    transform: translateY(1px);
  }

  &:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  &--sm {
    min-height: var(--control-sm);
    padding: 0 var(--space-sm);
    font-size: var(--text-xs);
  }

  &--md {
    min-height: var(--control-md);
    padding: 0 var(--space-md);
    font-size: var(--text-sm);
  }

  &--lg {
    min-height: var(--control-lg);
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
    text-transform: uppercase;
    letter-spacing: 0.06em;

    &:hover:not(:disabled) {
      background: var(--color-weapon-light);
      border-color: var(--color-weapon-light);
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
      border-color: var(--color-border-subtle);
    }
  }
}
</style>
