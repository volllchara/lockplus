<script setup lang="ts">
import type { BuildInsight } from '~~/shared/types/deadlock'

defineProps<{
  insights: BuildInsight[]
}>()
</script>

<template>
  <UiPanel title="Главные выводы" heading-id="insights-heading">
    <ol class="insights__list">
      <li
        v-for="insight in insights"
        :key="insight.id"
        class="insight-item"
        :class="`insight-item--${insight.severity}`"
      >
        <div class="insight-item__icon">
          <CategoryIcon :name="insight.iconKey" :size="18" />
        </div>

        <div class="insight-item__content">
          <h3 class="insight-item__title">
            {{ insight.title }}
          </h3>
          <p class="insight-item__detail">
            {{ insight.detail }}
          </p>

          <ul
            v-if="insight.suggestedItems.length > 0"
            class="insight-item__suggestions"
            aria-label="Рекомендуемые контр-предметы"
          >
            <li v-for="suggested in insight.suggestedItems" :key="suggested.id">
              <ItemChip :item="suggested" show-cost />
            </li>
          </ul>
        </div>
      </li>
    </ol>
  </UiPanel>
</template>

<style lang="scss" scoped>
.insights__list {
  display: grid;
  grid-template-columns: 1fr;
  gap: var(--space-sm);

  @container (min-width: 660px) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  @media print {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.insight-item {
  display: grid;
  grid-template-columns: 34px minmax(0, 1fr);
  gap: var(--space-sm);
  padding: var(--space-sm) var(--space-md);
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border-subtle);
  border-left-width: 3px;
  border-radius: var(--radius-xs);
  break-inside: avoid;

  &--high {
    border-left-color: var(--color-status-danger);
  }

  &--medium {
    border-left-color: var(--color-weapon);
  }

  &--low {
    border-left-color: var(--color-vitality);
  }

  &__icon {
    display: grid;
    place-items: center;
    width: 34px;
    height: 34px;
    background: var(--color-bg-inset);
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-xs);
  }

  &__content {
    display: flex;
    flex-direction: column;
    gap: var(--space-2xs);
    min-width: 0;
  }

  &__title {
    font-size: var(--text-sm);
    font-weight: 600;
    color: var(--color-text-primary);
  }

  &__detail {
    font-size: var(--text-xs);
    line-height: 1.5;
    color: var(--color-text-secondary);
  }

  &__suggestions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-xs);
    margin-top: var(--space-3xs);
  }
}
</style>
