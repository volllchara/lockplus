<script setup lang="ts">
import type { PlayerProfileSummary } from '~~/shared/types/deadlock'
import { ArrowUpRight } from '@lucide/vue'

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

const avatarBroken = ref(false)

watch(
  () => props.profile.avatarUrl,
  () => {
    avatarBroken.value = false
  },
)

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
    return `Калибровка: осталось ${progress.calibrationGamesRemaining}`
  if (!props.profile.rankIsUnranked && progress?.demotionProtectionGames)
    return `Щит ранга: ${progress.demotionProtectionGames}`
  if (props.profile.rankIsUnranked)
    return 'Нет рейтинговых матчей'
  return 'По последнему ранговому матчу'
})

const matchesSubLabel = computed(() => {
  if (typeof props.profile.matchesPlayedLast30d === 'number' && props.profile.matchesPlayedLast30d > 0)
    return `${props.profile.matchesPlayedLast30d} за 30д`
  return props.profile.recentMatches.length > 0
    ? `${props.profile.recentMatches.length} в истории`
    : undefined
})
</script>

<template>
  <header class="player-card">
    <div class="player-card__top">
      <div class="player-card__identity">
        <div class="player-card__avatar">
          <img
            v-if="profile.avatarUrl && !avatarBroken"
            :src="profile.avatarUrl"
            alt=""
            aria-hidden="true"
            width="72"
            height="72"
            decoding="async"
            @error="avatarBroken = true"
          >
          <span v-else class="player-card__avatar-fallback" aria-hidden="true">
            {{ profile.personaName.slice(0, 2) }}
          </span>
        </div>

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
        eyebrow="РАНГ ИГРОКА"
        :sub="rankSubLabel"
        unranked-label="Без ранга"
      />
    </div>

    <dl class="player-card__kpis">
      <UiStat
        label="Матчи"
        :value="profile.stats.totalMatches > 0 ? profile.stats.totalMatches.toLocaleString('ru-RU') : '-'"
        :sub="matchesSubLabel"
        boxed
      />
      <UiStat
        label="Винрейт"
        :value="profile.stats.totalMatches > 0 ? `${profile.stats.winRatePct}%` : '-'"
        :sub="profile.stats.totalMatches > 0 ? `${profile.stats.wins}W · ${profile.stats.losses}L` : undefined"
        :tone="winRateTone"
        boxed
      />
      <UiStat
        label="Средний K / D / A"
        :value="profile.stats.totalMatches > 0 ? `${profile.stats.avgKills} / ${profile.stats.avgDeaths} / ${profile.stats.avgAssists}` : '-'"
        :sub="profile.stats.totalMatches > 0 ? `KDA ${profile.stats.kdaRatio.toFixed(2)}` : undefined"
        boxed
      />
    </dl>

    <section
      v-if="profile.topHeroes.length > 0"
      class="player-card__heroes"
      aria-label="Самые частые герои"
    >
      <div class="player-card__heroes-head">
        <span class="player-card__heroes-label">Частые герои</span>
        <span class="player-card__heroes-hint">Кликните по герою, чтобы отфильтровать матчи</span>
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
            <span class="player-hero-tile__portrait">
              <img
                v-if="entry.hero.cardImage || entry.hero.smallImage"
                :src="entry.hero.cardImage || entry.hero.smallImage"
                alt=""
                aria-hidden="true"
                width="32"
                height="38"
                loading="lazy"
                decoding="async"
              >
            </span>

            <span class="player-hero-tile__body">
              <span class="player-hero-tile__name" :title="entry.hero.name">
                {{ entry.hero.name }}
              </span>
              <span class="player-hero-tile__stats">
                <span>{{ entry.matches }} игр</span>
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

  &__avatar {
    display: grid;
    place-items: center;
    width: 64px;
    height: 64px;
    aspect-ratio: 1;
    overflow: hidden;
    background: var(--color-art-well);
    border: var(--border-ink);
    border-radius: var(--radius-xs);
    box-shadow: var(--shadow-ink-xs);
    flex-shrink: 0;

    @include bp-sm {
      width: 72px;
      height: 72px;
    }

    img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
  }

  &__avatar-fallback {
    font-family: var(--font-display);
    font-size: var(--text-xl);
    font-weight: 700;
    color: var(--color-text-muted);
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

  &__portrait {
    display: block;
    width: 32px;
    height: 38px;
    aspect-ratio: 32 / 38;
    overflow: hidden;
    background: var(--color-art-well);
    border: var(--border-ink-thin);
    border-radius: var(--radius-xs);
    flex-shrink: 0;

    img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      object-position: center 12%;
    }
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
