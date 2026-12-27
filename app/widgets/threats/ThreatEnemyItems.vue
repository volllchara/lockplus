<script setup lang="ts">
import type { MatchBuildAnalysis } from '~~/shared/types/deadlock'

withDefaults(
  defineProps<{
    enemies: MatchBuildAnalysis['enemies']
    headingId?: string
    title?: string
  }>(),
  {
    headingId: 'threat-enemy-items-heading',
    title: 'Предметы врагов',
  },
)
</script>

<template>
  <UiPanel :title="title" :heading-id="headingId">
    <ul class="threat-enemy-items">
      <li v-for="enemy in enemies" :key="enemy.accountId" class="threat-enemy-row">
        <div class="threat-enemy-row__hero">
          <img
            v-if="enemy.hero.smallImage || enemy.hero.cardImage"
            class="threat-enemy-row__portrait"
            :src="enemy.hero.smallImage || enemy.hero.cardImage"
            alt=""
            aria-hidden="true"
            width="34"
            height="34"
            loading="lazy"
          >
          <div class="threat-enemy-row__meta">
            <p class="threat-enemy-row__name">
              {{ enemy.hero.name }}
            </p>
            <p class="threat-enemy-row__kda">
              {{ enemy.kills }} / {{ enemy.deaths }} / {{ enemy.assists }}
            </p>
          </div>
        </div>

        <ul class="threat-enemy-row__items" :aria-label="`Предметы ${enemy.hero.name}`">
          <li v-for="item in enemy.keyItems" :key="item.id">
            <ItemChip :item="item" />
          </li>
        </ul>
      </li>
    </ul>
  </UiPanel>
</template>

<style lang="scss" scoped>
.threat-enemy-items {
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

.threat-enemy-row {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  padding: var(--space-sm);
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-sm);
  break-inside: avoid;

  &__hero {
    display: flex;
    align-items: center;
    gap: var(--space-xs);
  }

  &__portrait {
    width: 34px;
    height: 34px;
    border-radius: var(--radius-xs);
    object-fit: cover;
    background: var(--color-bg-inset);
    border: 1px solid var(--color-border-subtle);
    flex-shrink: 0;
  }

  &__meta {
    min-width: 0;
  }

  &__name {
    font-size: var(--text-sm);
    font-weight: 600;
    color: var(--color-text-primary);
  }

  &__kda {
    @include tabular-nums;

    font-size: var(--text-xs);
    color: var(--color-text-muted);
  }

  &__items {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2xs);
  }
}
</style>
