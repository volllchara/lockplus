<script setup lang="ts">
import type { PlayerProfileSummary } from '~~/shared/types/deadlock'
import { ArrowUpRight } from '@lucide/vue'
import { formatNumber } from '~/utils/formatters'

const props = withDefaults(
  defineProps<{
    profile: PlayerProfileSummary
    selectedHeroId?: number | null
  }>(),
  {
    selectedHeroId: null,
  },
)

const emit = defineEmits<{
  filterHero: [heroId: number]
}>()

const { t } = useI18n()

const winRateTone = computed<'good' | 'danger' | 'default'>(() => {
  if (props.profile.stats.totalMatches < 5)
    return 'default'
  if (props.profile.stats.winRatePct >= 52)
    return 'good'
  if (props.profile.stats.winRatePct <= 47)
    return 'danger'
  return 'default'
})

const rankSubLabel = computed(() => {
  const progress = props.profile.rankProgress
  if (props.profile.rankIsUnranked && progress?.calibrationGamesRemaining)
    return t('player.profile.rankCalibration', { count: progress.calibrationGamesRemaining })
  if (!props.profile.rankIsUnranked && progress?.demotionProtectionGames)
    return t('player.profile.rankDemotionShield', { count: progress.demotionProtectionGames })
  if (props.profile.rankIsUnranked)
    return t('player.profile.rankNoRankedMatches')
  return t('player.profile.rankLastRanked')
})

const matchesSubLabel = computed(() => {
  if (typeof props.profile.matchesPlayedLast30d === 'number' && props.profile.matchesPlayedLast30d > 0)
    return t('player.profile.matchesLast30d', { count: props.profile.matchesPlayedLast30d })
  return props.profile.recentMatches.length > 0
    ? t('player.profile.matchesInHistory', { count: props.profile.recentMatches.length })
    : undefined
})
</script>

<template>
  <header class="player-card">
    <div class="player-card__top">
      <div class="player-card__identity">
        <AvatarWell
          :src="profile.avatarUrl"
          :fallback="profile.personaName"
          kind="player"
          size="xl"
          elevated
        />

        <div class="player-card__titles">
          <h1 class="player-card__name" :title="profile.personaName">
            {{ profile.personaName }}
          </h1>

          <div class="player-card__meta">
            <UiBadge variant="tag" tone="neutral" size="sm">
              <span class="player-card__id">#{{ profile.accountId }}</span>
            </UiBadge>
            <UiBadge v-if="profile.countryCode" variant="tag" tone="neutral" size="sm">
              {{ profile.countryCode }}
            </UiBadge>
            <a
              v-if="profile.profileUrl"
              class="player-card__steam-link"
              :href="profile.profileUrl"
              target="_blank"
              rel="noopener noreferrer"
            >
              <span>Steam</span>
              <ArrowUpRight :size="12" :stroke-width="2.1" aria-hidden="true" />
            </a>
          </div>
        </div>
      </div>

      <RankBadge
        :rank="profile.rank"
        size="lg"
        variant="seal"
        :eyebrow="t('player.profile.rankEyebrow')"
        :sub="rankSubLabel"
      />
    </div>

    <dl class="player-card__kpis">
      <UiStat
        :label="t('player.profile.kpiMatches')"
        :value="profile.stats.totalMatches > 0 ? formatNumber(profile.stats.totalMatches) : '-'"
        :sub="matchesSubLabel"
        boxed
      />
      <UiStat
        :label="t('player.profile.kpiWinRate')"
        :value="profile.stats.totalMatches > 0 ? `${profile.stats.winRatePct}%` : '-'"
        :sub="profile.stats.totalMatches > 0 ? `${profile.stats.wins}W · ${profile.stats.losses}L` : undefined"
        :tone="winRateTone"
        boxed
      />
      <UiStat
        :label="t('player.profile.kpiAvgKda')"
        :value="profile.stats.totalMatches > 0 ? `${profile.stats.avgKills} / ${profile.stats.avgDeaths} / ${profile.stats.avgAssists}` : '-'"
        :sub="profile.stats.totalMatches > 0 ? `KDA ${profile.stats.kdaRatio.toFixed(2)}` : undefined"
        boxed
      />
    </dl>

    <section
      v-if="profile.topHeroes.length > 0"
      class="player-card__heroes"
      :aria-label="t('player.profile.topHeroesAria')"
    >
      <div class="player-card__heroes-head">
        <span class="player-card__heroes-label">{{ t('player.profile.topHeroesTitle') }}</span>
        <span class="player-card__heroes-hint">{{ t('player.profile.topHeroesHint') }}</span>
      </div>

      <ul class="player-card__hero-grid">
        <li v-for="entry in profile.topHeroes" :key="entry.hero.id">
          <button
            type="button"
            class="player-hero-tile"
            :class="{ 'player-hero-tile--active': selectedHeroId === entry.hero.id }"
            :aria-pressed="selectedHeroId === entry.hero.id"
            @click="emit('filterHero', entry.hero.id)"
          >
            <AvatarWell
              :src="entry.hero.cardImage || entry.hero.smallImage"
              :fallback="entry.hero.name"
              kind="hero"
              size="md"
            />

            <span class="player-hero-tile__body">
              <span class="player-hero-tile__name" :title="entry.hero.name">
                {{ entry.hero.name }}
              </span>
              <span class="player-hero-tile__stats">
                <span>{{ t('player.profile.heroGames', { count: entry.matches }) }}</span>
                <span aria-hidden="true">·</span>
                <span
                  :class="entry.winRatePct >= 52 ? 'player-hero-tile__wr--good' : entry.winRatePct <= 47 ? 'player-hero-tile__wr--bad' : undefined"
                >
                  {{ entry.winRatePct }}%
                </span>
                <span aria-hidden="true">·</span>
                <span>{{ entry.kdaRatio.toFixed(1) }} KDA</span>
              </span>
            </span>
          </button>
        </li>
      </ul>
    </section>
  </header>
</template>

<style lang="scss" scoped>
.player-card {
  @include comic-panel(var(--shadow-ink-md));

  display: flex;
  flex-direction: column;
  gap: var(--space-md);
  padding: var(--space-md);
  border-top: 3px solid var(--color-border-brass);

  @include bp-md {
    padding: var(--space-lg);
  }

  &__top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-md);
  }

  &__identity {
    display: flex;
    align-items: center;
    gap: var(--space-md);
    min-width: 0;
  }

  &__titles {
    display: flex;
    flex-direction: column;
    gap: var(--space-xs);
    min-width: 0;
  }

  &__name {
    @include type-page-title;
    @include truncate;
  }

  &__meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-xs);
  }

  &__id {
    @include tabular-nums;
  }

  &__steam-link {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    min-height: 22px;
    padding: var(--space-3xs) var(--space-xs);
    font-family: var(--font-mono);
    font-size: var(--text-2xs);
    font-weight: 600;
    color: var(--color-text-secondary);
    background: var(--color-bg-elevated);
    border: 1px solid var(--color-border-default);
    border-radius: var(--radius-xs);
    transition: color var(--transition-fast), border-color var(--transition-fast);

    @include focus-ring;

    &:hover {
      color: var(--color-brass-text);
      border-color: var(--color-border-brass);
    }
  }

  &__kpis {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-xs);
    padding-top: var(--space-md);
    border-top: 1px solid var(--color-border-subtle);

    > :last-child {
      grid-column: 1 / -1;
    }

    @include bp-sm {
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: var(--space-sm);

      > :last-child {
        grid-column: auto;
      }
    }
  }

  &__heroes {
    display: flex;
    flex-direction: column;
    gap: var(--space-xs);
    padding-top: var(--space-md);
    border-top: 1px solid var(--color-border-subtle);
  }

  &__heroes-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-2xs) var(--space-sm);
  }

  &__heroes-label {
    @include eyebrow-label;
  }

  &__heroes-hint {
    font-size: var(--text-2xs);
    color: var(--color-text-muted);
  }

  &__hero-grid {
    display: grid;
    grid-template-columns: 1fr;
    gap: var(--space-xs);

    @include bp-sm {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    @include bp-lg {
      grid-template-columns: repeat(5, minmax(0, 1fr));
    }
  }
}

.player-hero-tile {
  display: grid;
  grid-template-columns: 32px minmax(0, 1fr);
  align-items: center;
  gap: var(--space-xs);
  width: 100%;
  padding: var(--space-2xs) var(--space-xs);
  text-align: left;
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

  &--active {
    background: var(--color-bg-hover);
    border-color: var(--color-border-brass);
    border-left: 3px solid var(--color-border-brass);
  }

  &__body {
    display: flex;
    flex-direction: column;
    gap: var(--space-3xs);
    min-width: 0;
  }

  &__name {
    @include type-card-title;
    @include truncate;
  }

  &__stats {
    @include tabular-nums;

    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2xs);
    font-size: var(--text-2xs);
    color: var(--color-text-muted);
  }

  &__wr--good {
    color: var(--color-good-text);
  }

  &__wr--bad {
    color: var(--color-danger-text);
  }
}
</style>
