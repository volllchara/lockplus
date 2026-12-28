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
    title: 'Улики вражеского пика',
  },
)
</script>

<template>
  <UiPanel
    v-if="enemies.length > 0"
    :title="title"
    caption="ПРЕДМЕТЫ ВРАГОВ"
    :heading-id="headingId"
  >
    <ul class="threat-enemy-items">
      <li v-for="enemy in enemies" :key="enemy.accountId" class="threat-enemy-row">
        <div class="threat-enemy-row__hero">
          <span class="threat-enemy-row__portrait">
            <img
              v-if="enemy.hero.cardImage || enemy.hero.smallImage"
              :src="enemy.hero.cardImage || enemy.hero.smallImage"
              alt=""
              aria-hidden="true"
              width="32"
              height="38"
              loading="lazy"
            >
          </span>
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
  border: 1px solid var(--color-border-default);
  border-radius: var(--radius-xs);

  &__hero {
    display: flex;
    align-items: center;
    gap: var(--space-xs);
    padding-bottom: var(--space-xs);
    border-bottom: 1px dashed var(--color-border-default);
  }

  &__portrait {
    display: block;
    width: 32px;
    height: 38px;
    background: var(--color-art-well);
    border: var(--border-ink-thin);
    border-radius: var(--radius-xs);
    box-shadow: var(--shadow-ink-xs);
    overflow: hidden;
    flex-shrink: 0;

    img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      object-position: center 12%;
    }
  }

  &__meta {
    min-width: 0;
  }

  &__name {
    font-family: var(--font-display);
    font-size: var(--text-sm);
    font-weight: 700;
    letter-spacing: 0.03em;
    text-transform: uppercase;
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
