<script setup lang="ts">
import type { BuildInsight } from '~~/shared/types/deadlock'
import { formatSoulsExact } from '~/utils/formatters'

defineProps<{
  insights: BuildInsight[]
}>()
</script>

<template>
  <section class="insights" aria-labelledby="insights-heading">
    <header class="insights__header">
      <h2 id="insights-heading" class="insights__title">Главное</h2>
    </header>

    <ol class="insights__list">
      <li
        v-for="insight in insights"
        :key="insight.id"
        class="insight-item"
        :class="`insight-item--${insight.severity}`"
      >
        <div class="insight-item__icon">
          <CategoryIcon :name="insight.iconKey" :size="20" />
        </div>

        <div class="insight-item__content">
          <h3 class="insight-item__title">{{ insight.title }}</h3>
          <p class="insight-item__detail">{{ insight.detail }}</p>

          <ul
            v-if="insight.suggestedItems.length > 0"
            class="insight-item__suggestions"
            aria-label="Рекомендуемые контр-предметы"
          >
            <li
              v-for="suggested in insight.suggestedItems"
              :key="suggested.id"
              class="mini-item"
              :class="`mini-item--${suggested.slotType}`"
            >
              <img
                v-if="suggested.shopImage || suggested.image"
                :src="suggested.shopImage || suggested.image"
                :alt="suggested.name"
                width="20"
                height="20"
                loading="lazy"
              >
              <span class="mini-item__name">{{ suggested.name }}</span>
              <span class="mini-item__cost">
                <SoulIcon :size="10" />
                {{ formatSoulsExact(suggested.cost) }}
              </span>
            </li>
          </ul>
        </div>
      </li>
    </ol>
  </section>
</template>

<style lang="scss" scoped>
.insights {
  @include deadlock-panel;
  padding: var(--space-lg);
  display: flex;
  flex-direction: column;
  gap: var(--space-md);

  &__title {
    font-family: var(--font-display);
    font-size: var(--text-xl);
    letter-spacing: 0.04em;
  }

  &__list {
    display: grid;
    grid-template-columns: 1fr;
    gap: var(--space-sm);

    @include bp-md {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
}

.insight-item {
  display: grid;
  grid-template-columns: 38px minmax(0, 1fr);
  gap: var(--space-sm);
  padding: var(--space-md);
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-sm);

  &--high {
    border-color: rgba(224, 82, 82, 0.45);
    background: linear-gradient(135deg, rgba(224, 82, 82, 0.08), var(--color-bg-elevated));
  }

  &--medium {
    border-color: rgba(236, 151, 25, 0.36);
  }

  &--low {
    border-color: rgba(123, 186, 29, 0.3);
  }

  &__icon {
    display: grid;
    place-items: center;
    width: 38px;
    height: 38px;
    background: var(--color-bg-inset);
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-sm);
  }

  &__content {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }

  &__title {
    font-size: var(--text-sm);
    font-weight: 700;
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
    gap: 6px;
    margin-top: 4px;
  }
}

.mini-item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 8px 3px 4px;
  font-size: 0.72rem;
  background: var(--color-bg-inset);
  border: 1px solid var(--color-border-subtle);
  border-left-width: 2px;
  border-radius: var(--radius-xs);

  &--weapon {
    border-left-color: var(--color-weapon);
  }

  &--vitality {
    border-left-color: var(--color-vitality);
  }

  &--spirit {
    border-left-color: var(--color-spirit);
  }

  img {
    border-radius: 2px;
    object-fit: cover;
  }

  &__name {
    font-weight: 600;
    color: var(--color-text-primary);
  }

  &__cost {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    @include tabular-nums;
    color: var(--color-soul);
  }
}
</style>
