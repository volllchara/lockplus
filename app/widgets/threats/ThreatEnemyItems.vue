<script setup lang="ts">
import type { MatchBuildAnalysis } from '~~/shared/types/deadlock'

const props = withDefaults(
  defineProps<{
    enemies: MatchBuildAnalysis['enemies']
    headingId?: string
    title?: string
  }>(),
  {
    headingId: 'threat-enemy-items-heading',
    title: undefined,
  },
)

const { t } = useI18n()
</script>

<template>
  <UiPanel
    v-if="enemies.length > 0"
    :title="props.title ?? t('threats.enemyItems.title')"
    :caption="t('threats.enemyItems.caption')"
    :heading-id="headingId"
  >
    <ul class="threat-enemy-items">
      <li v-for="enemy in enemies" :key="enemy.accountId" class="threat-enemy-row">
        <div class="threat-enemy-row__hero">
          <AvatarWell
            :src="enemy.hero.cardImage || enemy.hero.smallImage"
            :fallback="enemy.hero.name"
            kind="hero"
            size="md"
            elevated
          />
          <div class="threat-enemy-row__meta">
            <p class="threat-enemy-row__name">
              {{ enemy.hero.name }}
            </p>
            <p class="threat-enemy-row__kda">
              {{ enemy.kills }} / {{ enemy.deaths }} / {{ enemy.assists }}
            </p>
          </div>
        </div>

        <ul class="threat-enemy-row__items" :aria-label="t('threats.enemyItems.itemsAria', { hero: enemy.hero.name })">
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

  &__meta {
    min-width: 0;
  }

  &__name {
    @include type-card-title;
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
