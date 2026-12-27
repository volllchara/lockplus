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
  <UiPanel v-if="enemies.length > 0" :title="title" :heading-id="headingId">
    <ul class="threat-enemy-items">
      <li v-for="enemy in enemies" :key="enemy.accountId" class="threat-enemy-row">
        <div class="threat-enemy-row__hero">
          <img
            v-if="enemy.hero.smallImage || enemy.hero.cardImage"
            class="threat-enemy-row__portrait"
            :style="enemy.hero.accentColor ? { '--hero-accent': enemy.hero.accentColor } : undefined"
            :src="enemy.hero.smallImage || enemy.hero.cardImage"
            alt=""
            aria-hidden="true"
            width="36"
            height="36"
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
}

.threat-enemy-row {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  padding: var(--space-sm);
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-sm);

  &__hero {
    display: flex;
    align-items: center;
    gap: var(--space-xs);
  }

  &__portrait {
    width: 36px;
    height: 36px;
    border-radius: 50%;
    object-fit: cover;
    object-position: center top;
    border: 2px solid color-mix(in srgb, var(--hero-accent, var(--color-border-strong)) 75%, var(--color-bg-canvas));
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
