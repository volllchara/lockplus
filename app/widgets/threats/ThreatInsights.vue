<script setup lang="ts">
import type { BuildInsight } from '~~/shared/types/deadlock'
import { formatSeverityLabel } from '~/utils/formatters'

withDefaults(
  defineProps<{
    insights: BuildInsight[]
    headingId?: string
  }>(),
  {
    headingId: 'threat-insights-heading',
  },
)
</script>

<template>
  <UiPanel
    v-if="insights.length > 0"
    title="Детективные выводы по матчу"
    caption="ВЫВОДЫ СЛЕДСТВИЯ"
    :heading-id="headingId"
  >
    <ol class="threat-insights__list">
      <li
        v-for="insight in insights"
        :key="insight.id"
        class="threat-insight"
        :class="`threat-insight--${insight.severity}`"
      >
        <div class="threat-insight__icon">
          <CategoryIcon :name="insight.iconKey" :size="18" />
        </div>

        <div class="threat-insight__content">
          <h3 class="threat-insight__title">
            <span class="sr-only">Важность: {{ formatSeverityLabel(insight.severity) }}. </span>
            {{ insight.title }}
          </h3>
          <p class="threat-insight__detail">
            {{ insight.detail }}
          </p>

          <ul
            v-if="insight.suggestedItems.length > 0"
            class="threat-insight__suggestions"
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
.threat-insights__list {
  display: grid;
  grid-template-columns: 1fr;
  gap: var(--space-sm);

  @container (min-width: 660px) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.threat-insight {
  display: grid;
  grid-template-columns: 36px minmax(0, 1fr);
  gap: var(--space-sm);
  padding: var(--space-sm) var(--space-md);
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border-default);
  border-left-width: 4px;
  border-radius: var(--radius-xs);

  &--high {
    border-left-color: var(--color-status-danger);
  }

  &--medium {
    border-left-color: var(--color-border-brass);
  }

  &--low {
    border-left-color: var(--color-vitality);
  }

  &__icon {
    display: grid;
    place-items: center;
    width: 36px;
    height: 36px;
    background: var(--color-bg-inset);
    border: var(--border-ink-thin);
    border-radius: var(--radius-xs);
  }

  &__content {
    display: flex;
    flex-direction: column;
    gap: var(--space-2xs);
    min-width: 0;
  }

  &__title {
    font-family: var(--font-display);
    font-size: var(--text-sm);
    font-weight: 700;
    letter-spacing: 0.03em;
    text-transform: uppercase;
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
