<script setup lang="ts">
withDefaults(
  defineProps<{
    tone?: 'neutral' | 'accent' | 'good' | 'warn' | 'danger' | 'weapon' | 'vitality' | 'spirit' | 'soul'
    variant?: 'tag' | 'stamp'
    size?: 'sm' | 'md'
    pill?: boolean
    tilted?: boolean
  }>(),
  {
    tone: 'neutral',
    variant: 'tag',
    size: 'sm',
    pill: false,
    tilted: false,
  },
)
</script>

<template>
  <span
    class="ui-badge"
    :class="[
      `ui-badge--${variant}`,
      `ui-badge--${tone}`,
      `ui-badge--${size}`,
      {
        'ui-badge--pill': pill,
        'ui-badge--tilted': tilted,
      },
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
  gap: var(--space-2xs);
  font-weight: 600;
  line-height: 1.15;
  letter-spacing: 0.03em;
  white-space: nowrap;
  border-radius: var(--radius-xs);

  &--sm {
    min-height: 22px;
    padding: var(--space-3xs) var(--space-xs);
    font-size: var(--text-2xs);
  }

  &--md {
    min-height: 26px;
    padding: var(--space-3xs) var(--space-sm);
    font-size: var(--text-xs);
  }

  &--pill {
    border-radius: var(--radius-pill);
  }

  &--tilted {
    transform: rotate(-2.5deg);
  }

  // Printed monochrome tag (75% neutral ink aesthetic)
  &--tag {
    color: var(--color-text-secondary);
    background: var(--color-bg-elevated);
    border: 1px solid var(--color-border-default);

    &.ui-badge--accent,
    &.ui-badge--warn,
    &.ui-badge--weapon {
      color: var(--color-brass-text);
      border-left: 3px solid var(--color-weapon);
    }

    &.ui-badge--good,
    &.ui-badge--vitality {
      color: var(--color-good-text);
      border-left: 3px solid var(--color-vitality);
    }

    &.ui-badge--danger {
      color: var(--color-danger-text);
      border-left: 3px solid var(--color-status-danger);
    }

    &.ui-badge--spirit {
      color: var(--color-spirit-light);
      border-left: 3px solid var(--color-spirit);
    }

    &.ui-badge--soul {
      color: var(--color-soul-text);
      border-left: 3px solid var(--color-soul);
    }
  }

  // Wax / Ink Stamp (5% focal stamps: MVP, SVP, S+..F, Low Impact)
  &--stamp {
    font-family: var(--font-display);
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    border: var(--border-ink);
    box-shadow: var(--shadow-ink-xs);
    color: var(--color-stamp-neutral-fg);
    background: var(--color-stamp-neutral-bg);

    &.ui-badge--accent,
    &.ui-badge--warn,
    &.ui-badge--weapon {
      color: var(--color-stamp-gold-fg);
      background: var(--color-stamp-gold-bg);
    }

    &.ui-badge--good,
    &.ui-badge--vitality {
      color: var(--color-stamp-good-fg);
      background: var(--color-stamp-good-bg);
    }

    &.ui-badge--danger {
      color: var(--color-stamp-crimson-fg);
      background: var(--color-stamp-crimson-bg);
    }

    &.ui-badge--spirit {
      color: var(--hood-spirit-fg);
      background: var(--color-spirit);
    }

    &.ui-badge--soul {
      color: var(--color-caption-fg);
      background: var(--color-caption-bg);
    }
  }
}
</style>
