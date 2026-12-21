<script setup lang="ts">
withDefaults(
  defineProps<{
    tone?: 'neutral' | 'accent' | 'good' | 'warn' | 'danger' | 'weapon' | 'vitality' | 'spirit' | 'soul'
    size?: 'sm' | 'md'
    pill?: boolean
  }>(),
  {
    tone: 'neutral',
    size: 'sm',
    pill: false,
  },
)
</script>

<template>
  <span
    class="ui-badge"
    :class="[
      `ui-badge--${tone}`,
      `ui-badge--${size}`,
      { 'ui-badge--pill': pill },
    ]"
  >
    <slot />
  </span>
</template>

<style lang="scss" scoped>
.ui-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  font-weight: 600;
  line-height: 1;
  letter-spacing: 0.03em;
  white-space: nowrap;

  @include optical-text;

  border-radius: var(--radius-xs);
  border: 1px solid var(--color-border-subtle);

  &--sm {
    min-height: 20px;
    padding: 0 6px;
    font-size: var(--text-2xs);
  }

  &--md {
    min-height: 24px;
    padding: 0 9px;
    font-size: var(--text-xs);
  }

  &--pill {
    border-radius: var(--radius-pill);
  }

  &--neutral {
    color: var(--color-text-secondary);
    background: var(--color-bg-elevated);
    border-color: var(--color-border-subtle);
  }

  &--accent,
  &--weapon {
    color: var(--color-weapon-light);
    background: var(--color-weapon-soft);
    border-color: var(--color-weapon-border);
  }

  &--good,
  &--vitality {
    color: var(--color-vitality-light);
    background: var(--color-vitality-soft);
    border-color: var(--color-vitality-border);
  }

  &--warn {
    color: var(--color-weapon-light);
    background: var(--color-status-warn-soft);
    border-color: var(--color-status-warn-border);
  }

  &--danger {
    color: var(--color-status-danger-light);
    background: var(--color-status-danger-soft);
    border-color: var(--color-status-danger-border);
  }

  &--spirit {
    color: var(--color-spirit-light);
    background: var(--color-spirit-soft);
    border-color: var(--color-spirit-border);
  }

  &--soul {
    color: var(--color-soul);
    background: var(--color-soul-soft);
    border-color: var(--color-soul-border);
  }
}
</style>
