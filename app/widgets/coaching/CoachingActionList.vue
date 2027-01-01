<script setup lang="ts">
import type { CoachingActionItem } from '~~/shared/types/deadlock'

defineProps<{
  actions: CoachingActionItem[]
}>()

const { t } = useI18n()

function priorityLabel(priority: CoachingActionItem['priority']): string {
  if (priority === 'high')
    return t('coaching.actions.priorityHigh')
  if (priority === 'medium')
    return t('coaching.actions.priorityMedium')
  return t('coaching.actions.priorityLow')
}
</script>

<template>
  <ol v-if="actions.length > 0" class="coaching-action-list">
    <li
      v-for="(action, idx) in actions"
      :key="action.id"
      class="coaching-action-card"
      :class="`coaching-action-card--${action.priority}`"
    >
      <div class="coaching-action-card__head">
        <div class="coaching-action-card__meta">
          <span class="coaching-action-card__num">№ {{ String(idx + 1).padStart(2, '0') }}</span>
          <div class="coaching-action-card__badges">
            <UiBadge v-if="action.impactLabel" variant="tag" tone="accent" size="sm">
              {{ action.impactLabel }}
            </UiBadge>
            <UiBadge
              v-if="action.habitContext"
              variant="tag"
              :tone="action.habitContext.kind === 'recurring' ? 'danger' : 'neutral'"
              size="sm"
            >
              {{ action.habitContext.label }}
            </UiBadge>
          </div>
        </div>
        <h3 class="coaching-action-card__title">
          <span class="sr-only">{{ priorityLabel(action.priority) }}: </span>
          {{ action.title }}
        </h3>
      </div>

      <p class="coaching-action-card__evidence">
        {{ action.evidence }}
      </p>

      <ul
        v-if="action.suggestedItems && action.suggestedItems.length > 0"
        class="coaching-action-card__items"
        :aria-label="t('coaching.actions.recommendedItemsAria')"
      >
        <li v-for="item in action.suggestedItems" :key="item.id">
          <ItemChip :item="item" show-cost />
        </li>
      </ul>

      <p class="coaching-action-card__rec">
        {{ action.recommendation }}
      </p>
    </li>
  </ol>
  <p v-else class="coaching-action-empty">
    {{ t('coaching.actions.empty') }}
  </p>
</template>

<style lang="scss" scoped>
.coaching-action-empty {
  font-size: var(--text-xs);
  color: var(--color-text-muted);
}

.coaching-action-list {
  display: grid;
  grid-template-columns: 1fr;
  gap: var(--space-sm);

  @container (min-width: 560px) {
    grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  }
}

.coaching-action-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  padding: var(--space-sm) var(--space-md);
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border-default);
  border-top-width: 3px;
  border-radius: var(--radius-xs);

  &--high {
    border-top-color: var(--color-status-danger);
  }

  &--medium {
    border-top-color: var(--color-border-brass);
  }

  &--low {
    border-top-color: var(--color-vitality);
  }

  &__head {
    display: flex;
    flex-direction: column;
    gap: var(--space-2xs);
  }

  &__meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2xs);
  }

  &__badges {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3xs);
  }

  &__num {
    @include tabular-nums;

    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: 700;
    line-height: 1;
    letter-spacing: 0.02em;
    color: var(--color-brass-text);
  }

  &__title {
    @include type-card-title;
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
    @include dashed-tear-line(top);

    margin-top: auto;
    padding-top: var(--space-xs);
    font-size: var(--text-xs);
    color: var(--color-text-secondary);
    line-height: 1.45;
  }
}
</style>
