<script setup lang="ts">
import type { PlayerTeammateSummary } from '~~/shared/types/deadlock'
import { ChevronRight, Users } from '@lucide/vue'

const props = defineProps<{
  teammates: PlayerTeammateSummary[]
  windowDays: number | null
}>()

const { t } = useI18n()

const subtitleText = computed(() => {
  if (props.windowDays)
    return t('player.teammates.subtitleWindow', { days: props.windowDays })
  return t('player.teammates.subtitleAllTime')
})

function winRateClass(wr: number): string | undefined {
  if (wr >= 55)
    return 'mate-row__wr--good'
  if (wr <= 45)
    return 'mate-row__wr--bad'
  return undefined
}
</script>

<template>
  <UiPanel
    class="mates-card"
    :caption="t('player.teammates.caption')"
    :title="t('player.teammates.title')"
    :subtitle="subtitleText"
    heading-id="player-teammates-heading"
  >
    <div v-if="teammates.length === 0" class="mates-card__empty">
      <Users class="mates-card__empty-icon" :size="20" :stroke-width="1.9" aria-hidden="true" />
      <p class="mates-card__empty-text">
        {{ t('player.teammates.empty') }}
      </p>
    </div>

    <ul v-else class="mates-card__list">
      <li v-for="mate in teammates" :key="mate.accountId">
        <NuxtLink
          class="mate-row"
          :to="`/player/${mate.accountId}`"
          :title="t('player.teammates.openProfileTitle', { name: mate.personaName })"
        >
          <AvatarWell
            :src="mate.avatarUrl"
            :fallback="mate.personaName"
            kind="player"
            size="md"
          />

          <span class="mate-row__body">
            <span class="mate-row__name" :title="mate.personaName">
              {{ mate.personaName }}
            </span>
            <span class="mate-row__meta">
              {{ t('player.teammates.gamesRecord', { matches: mate.matchesPlayed, wins: mate.wins, losses: mate.losses }) }}
            </span>
          </span>

          <span class="mate-row__aside">
            <span class="mate-row__wr" :class="winRateClass(mate.winRatePct)">
              {{ mate.winRatePct }}%
            </span>
            <ChevronRight class="mate-row__chevron" :size="15" :stroke-width="2" aria-hidden="true" />
          </span>
        </NuxtLink>
      </li>
    </ul>
  </UiPanel>
</template>

<style lang="scss" scoped>
.mates-card {
  height: 100%;

  &__empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-xs);
    flex: 1;
    min-height: 140px;
    padding: var(--space-md);
    text-align: center;
  }

  &__empty-icon {
    color: var(--color-text-muted);
  }

  &__empty-text {
    font-size: var(--text-xs);
    color: var(--color-text-muted);
  }

  &__list {
    display: flex;
    flex-direction: column;
    gap: var(--space-xs);
  }
}

.mate-row {
  display: grid;
  grid-template-columns: 36px minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--space-xs);
  padding: var(--space-2xs) var(--space-xs);
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border-default);
  border-radius: var(--radius-xs);
  transition:
    background-color var(--transition-fast),
    border-color var(--transition-fast);

  @include focus-ring;

  &:hover {
    background: var(--color-bg-hover);
    border-color: var(--color-border-strong);
  }

  &__body {
    display: flex;
    flex-direction: column;
    gap: 1px;
    min-width: 0;
  }

  &__name {
    @include type-card-title;
    @include truncate;
  }

  &__meta {
    @include tabular-nums;

    font-size: var(--text-2xs);
    color: var(--color-text-muted);
  }

  &__aside {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2xs);
    flex-shrink: 0;
  }

  &__wr {
    @include tabular-nums;

    font-size: var(--text-xs);
    font-weight: 700;
    color: var(--color-text-primary);

    &--good {
      color: var(--color-good-text);
    }

    &--bad {
      color: var(--color-danger-text);
    }
  }

  &__chevron {
    color: var(--color-text-muted);
    transition: transform var(--transition-fast), color var(--transition-fast);
  }

  &:hover &__chevron {
    color: var(--color-brass-text);
    transform: translateX(2px);
  }
}
</style>
