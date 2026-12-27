<script setup lang="ts">
import type { CoachingActionItem } from '~~/shared/types/deadlock'

withDefaults(
  defineProps<{
    actions: CoachingActionItem[]
    compact?: boolean
  }>(),
  {
    compact: false,
  },
)
</script>

<template>
  <ol class="coaching-action-list" :class="{ 'coaching-action-list--compact': compact }">
    <li
      v-for="(action, idx) in actions"
      :key="action.id"
      class="coaching-action-card"
      :class="`coaching-action-card--${action.priority}`"
    >
      <div class="coaching-action-card__head">
        <span class="coaching-action-card__num">{{ String(idx + 1).padStart(2, '0') }}</span>
        <h3 class="coaching-action-card__title">
          {{ action.title }}
        </h3>
      </div>

      <p class="coaching-action-card__evidence">
        {{ action.evidence }}
      </p>

      <ul
        v-if="action.suggestedItems && action.suggestedItems.length > 0"
        class="coaching-action-card__items"
        aria-label="Рекомендуемые предметы"
      >
        <li v-for="item in action.suggestedItems" :key="item.id">
          <ItemChip :item="item" :show-cost="!compact" />
        </li>
      </ul>

      <p class="coaching-action-card__rec">
        {{ action.recommendation }}
      </p>
    </li>
  </ol>
</template>

<style lang="scss" scoped>
.coaching-action-list {
  display: grid;
  grid-template-columns: 1fr;
  gap: var(--space-sm);

  @container (min-width: 720px) {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  &--compact {
    @include bp-md {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }

  @media print {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

.coaching-action-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  padding: var(--space-sm) var(--space-md);
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border-subtle);
  border-top-width: 2px;
  border-radius: var(--radius-xs);
  break-inside: avoid;

  &--high {
    border-top-color: var(--color-status-danger);
  }

  &--medium {
    border-top-color: var(--color-weapon);
  }

  &--low {
    border-top-color: var(--color-vitality);
  }

  &__head {
    display: flex;
    align-items: baseline;
    gap: var(--space-xs);
  }

  &__num {
    @include tabular-nums;

    flex-shrink: 0;
    font-family: var(--font-display);
    font-size: var(--text-lg);
    line-height: 1;
    color: var(--color-weapon-light);
  }

  &__title {
    font-size: var(--text-sm);
    font-weight: 600;
    line-height: 1.3;
    color: var(--color-text-primary);
  }

  &__evidence {
    font-size: var(--text-xs);
    color: var(--color-text-muted);
    line-height: 1.45;
  }

  &__items {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2xs);
  }

  &__rec {
    margin-top: auto;
    padding-top: var(--space-xs);
    border-top: 1px solid var(--color-border-subtle);
    font-size: var(--text-xs);
    color: var(--color-text-secondary);
    line-height: 1.45;
  }
}
</style>
