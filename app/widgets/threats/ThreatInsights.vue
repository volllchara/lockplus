<script setup lang="ts">
import type { BuildInsight } from '~~/shared/types/deadlock'
import { formatSeverityLabel } from '~/utils/formatters'

const props = withDefaults(
  defineProps<{
    insights: BuildInsight[]
    promotedIds?: string[]
    headingId?: string
  }>(),
  {
    promotedIds: () => [],
    headingId: 'threat-insights-heading',
  },
)

const { t } = useI18n()

const promotedSet = computed(() => new Set(props.promotedIds))
</script>

<template>
  <UiPanel
    v-if="insights.length > 0"
    :title="t('threats.insights.title')"
    :caption="t('threats.insights.caption')"
    :heading-id="headingId"
  >
    <ol class="threat-insights__list">
      <li
        v-for="insight in insights"
        :key="insight.id"
        class="threat-insight"
        :class="[
          `threat-insight--${insight.severity}`,
          { 'threat-insight--promoted': promotedSet.has(insight.id) },
        ]"
      >
        <div class="threat-insight__icon">
          <CategoryIcon :name="insight.iconKey" :size="18" />
        </div>

        <div class="threat-insight__content">
          <div class="threat-insight__head">
            <h3 class="threat-insight__title">
              <span class="sr-only">{{ t('threats.insights.severitySr', { severity: formatSeverityLabel(insight.severity) }) }}</span>
              {{ insight.title }}
            </h3>
            <UiBadge v-if="promotedSet.has(insight.id)" variant="tag" tone="accent" size="sm">
              {{ t('threats.insights.inGrowthPlan') }}
            </UiBadge>
          </div>
          <p class="threat-insight__detail">
            {{ insight.detail }}
          </p>

          <ul
            v-if="insight.suggestedItems.length > 0 && !promotedSet.has(insight.id)"
            class="threat-insight__suggestions"
            :aria-label="t('threats.insights.recommendedItemsAria')"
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

  &--promoted {
    background: var(--color-bg-inset);
  }

  &__head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2xs);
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
    @include type-card-title;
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
