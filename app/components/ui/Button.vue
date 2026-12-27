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

function onClick(event: MouseEvent) {
  if (props.to && isDisabled.value) {
    event.preventDefault()
  }
}
</script>

<template>
  <component
    :is="to ? NuxtLinkComp : 'button'"
    :to="to"
    :type="to ? undefined : type"
    :disabled="to ? undefined : isDisabled"
    :aria-disabled="to && isDisabled ? 'true' : undefined"
    :tabindex="to && isDisabled ? -1 : undefined"
    :aria-busy="loading ? 'true' : undefined"
    :class="classes"
    @click="onClick"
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
  gap: var(--space-2xs);
  font-weight: 600;
  line-height: 1.2;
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

  @include focus-ring;

  &:active:not(:disabled, .ui-btn--disabled) {
    transform: translateY(1px);
  }

  &:disabled,
  &--disabled {
    opacity: 0.5;
    cursor: not-allowed;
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
    color: var(--color-text-inverse);
    background: var(--color-weapon);
    border-color: var(--color-weapon-light);
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;

    &:hover:not(:disabled, .ui-btn--disabled) {
      background: var(--color-weapon-light);
      border-color: var(--color-weapon-light);
    }
  }

  &--secondary {
    color: var(--color-text-primary);
    background: var(--color-bg-elevated);
    border-color: var(--color-border-default);

    &:hover:not(:disabled, .ui-btn--disabled) {
      background: var(--color-bg-hover);
      border-color: var(--color-border-strong);
    }
  }

  &--ghost {
    color: var(--color-text-secondary);
    background: transparent;
    border-color: transparent;

    &:hover:not(:disabled, .ui-btn--disabled) {
      color: var(--color-text-primary);
      background: var(--color-bg-elevated);
      border-color: var(--color-border-subtle);
    }
  }
}

@keyframes ui-btn-spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
