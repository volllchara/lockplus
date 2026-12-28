<script setup lang="ts">
import { Loader2 } from '@lucide/vue'

const props = withDefaults(
  defineProps<{
    variant?: 'primary' | 'secondary' | 'ghost'
    size?: 'sm' | 'md' | 'lg'
    to?: string
    type?: 'button' | 'submit' | 'reset'
    disabled?: boolean
    loading?: boolean
    block?: boolean
  }>(),
  {
    variant: 'secondary',
    size: 'md',
    to: undefined,
    type: 'button',
    disabled: false,
    loading: false,
    block: false,
  },
)

const NuxtLinkComp = resolveComponent('NuxtLink')
const isDisabled = computed(() => props.disabled || props.loading)

const classes = computed(() => [
  'ui-btn',
  `ui-btn--${props.variant}`,
  `ui-btn--${props.size}`,
  {
    'ui-btn--block': props.block,
    'ui-btn--disabled': isDisabled.value,
    'ui-btn--loading': props.loading,
  },
])

const isActiveLink = computed(() => Boolean(props.to && !isDisabled.value))
</script>

<template>
  <component
    :is="isActiveLink ? NuxtLinkComp : 'button'"
    :to="isActiveLink ? to : undefined"
    :type="isActiveLink ? undefined : type"
    :disabled="isActiveLink ? undefined : isDisabled"
    :aria-busy="loading ? 'true' : undefined"
    :class="classes"
  >
    <Loader2
      v-if="loading"
      class="ui-btn__spinner"
      :size="size === 'sm' ? 13 : 15"
      :stroke-width="2.2"
      aria-hidden="true"
    />
    <slot />
  </component>
</template>

<style lang="scss" scoped>
.ui-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  gap: var(--space-2xs);
  font-weight: 600;
  line-height: 1.2;
  text-align: center;
  letter-spacing: 0.03em;
  white-space: nowrap;
  border-radius: var(--radius-sm);
  border: var(--border-ink);

  @include focus-ring;

  &:disabled,
  &--disabled {
    opacity: 0.5;
    cursor: not-allowed;
    box-shadow: none;
  }

  &--loading:disabled,
  &--loading.ui-btn--disabled {
    opacity: 0.85;
    cursor: wait;
  }

  &__spinner {
    flex-shrink: 0;
    animation: ui-btn-spin 0.9s linear infinite;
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
    font-family: var(--font-display);
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--color-stamp-gold-fg);
    background: var(--color-stamp-gold-bg);
    border-color: var(--color-border-ink);

    @include tactile-press(var(--shadow-ink-sm), var(--shadow-ink-md));

    &:hover:not(:disabled, .ui-btn--disabled) {
      background: var(--color-stamp-gold-hover);
    }
  }

  &--secondary {
    color: var(--color-text-primary);
    background: var(--color-bg-elevated);
    border: var(--border-control);

    @include tactile-press(var(--shadow-ink-xs), var(--shadow-ink-sm));

    &:hover:not(:disabled, .ui-btn--disabled) {
      background: var(--color-bg-hover);
    }
  }

  &--ghost {
    color: var(--color-text-secondary);
    background: transparent;
    border-color: transparent;
    transition:
      background-color var(--transition-fast),
      border-color var(--transition-fast),
      color var(--transition-fast),
      box-shadow var(--transition-fast);

    &:hover:not(:disabled, .ui-btn--disabled) {
      color: var(--color-text-primary);
      background: var(--color-bg-elevated);
      border-color: var(--color-border-ink);
      box-shadow: var(--shadow-ink-xs);
    }
  }
}

@keyframes ui-btn-spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
