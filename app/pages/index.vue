<script setup lang="ts">
import type { ResolvedBadgeInfo } from '~~/shared/types/deadlock'
import { formatDuration } from '~/utils/formatters'

interface RecentMatch {
  matchId: number
  durationS: number
  startTime: number
  playerCount: number
  averageBadge: number | null
  rank: ResolvedBadgeInfo | null
}

const { data: recentMatches } = await useFetch<RecentMatch[]>('/api/matches/recent', {
  default: () => [],
})

useHead({
  title: 'LOCK+ — Разбор билдов Deadlock',
})
</script>

<template>
  <div class="container home">
    <section class="hero" aria-labelledby="hero-heading">
      <div class="hero__crest" aria-hidden="true">
        <CategoryIcon name="weapon" :size="18" />
        <CategoryIcon name="vitality" :size="18" />
        <CategoryIcon name="spirit" :size="18" />
      </div>

      <h1 id="hero-heading" class="hero__title">
        Разбор билдов Deadlock
      </h1>
      <p class="hero__lead">
        Введите ID матча и выберите героя — покажем оптимальный билд и инвесты под этот матч.
      </p>

      <div class="hero__panel">
        <MatchSearchForm />

        <div class="hero__actions">
          <NuxtLink class="demo-btn" to="/match/demo">
            Демо-матч
          </NuxtLink>
          <ul
            v-if="recentMatches && recentMatches.length > 0"
            class="recent-list"
            aria-label="Недавние матчи"
          >
            <li v-for="m in recentMatches" :key="m.matchId">
              <NuxtLink class="recent-chip" :to="`/match/${m.matchId}`">
                <img
                  v-if="m.rank?.imageUrl"
                  class="recent-chip__rank"
                  :src="m.rank.imageUrl"
                  :alt="m.rank.label"
                  width="16"
                  height="16"
                >
                <span class="recent-chip__id">#{{ m.matchId }}</span>
                <time class="recent-chip__time" :datetime="`PT${m.durationS}S`">
                  {{ formatDuration(m.durationS) }}
                </time>
              </NuxtLink>
            </li>
          </ul>
        </div>
      </div>
    </section>
  </div>
</template>

<style lang="scss" scoped>
.home {
  display: grid;
  place-items: center;
  min-height: calc(100dvh - 200px);
}

.hero {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  width: 100%;
  max-width: 640px;

  &__crest {
    display: inline-flex;
    align-items: center;
    gap: var(--space-sm);
    padding: 6px 14px;
    margin-bottom: var(--space-md);
    background: var(--color-bg-surface);
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-pill);
  }

  &__title {
    font-family: var(--font-poster);
    font-size: var(--text-hero);
    line-height: 1.08;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--color-text-primary);
  }

  &__lead {
    margin-top: var(--space-sm);
    max-width: 46ch;
    font-size: var(--text-base);
    color: var(--color-text-secondary);
  }

  &__panel {
    @include deadlock-panel;
    width: 100%;
    margin-top: var(--space-lg);
    padding: var(--space-lg);
    text-align: left;
    display: flex;
    flex-direction: column;
    gap: var(--space-md);
  }

  &__actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-xs);
  }
}

.demo-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 34px;
  padding: 0 0.9rem;
  font-size: var(--text-xs);
  font-weight: 700;
  line-height: 1;
  text-align: center;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: var(--color-soul);
  background: var(--color-soul-soft);
  border: 1px solid rgba(112, 248, 193, 0.32);
  border-radius: var(--radius-sm);
  transition: background-color var(--transition-fast), border-color var(--transition-fast);
  @include focus-ring;

  &:hover {
    background: rgba(112, 248, 193, 0.2);
    border-color: var(--color-soul);
  }
}

.recent-list {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-xs);
}

.recent-chip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 34px;
  padding: 0 10px;
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-sm);
  font-size: var(--text-xs);
  line-height: 1;
  transition: border-color var(--transition-fast), background-color var(--transition-fast);
  @include focus-ring;

  &:hover {
    background: var(--color-bg-hover);
    border-color: var(--color-border-accent);
  }

  &__rank {
    flex-shrink: 0;
  }

  &__id {
    @include tabular-nums;
    font-weight: 600;
    color: var(--color-text-primary);
  }

  &__time {
    @include tabular-nums;
    color: var(--color-text-muted);
  }
}
</style>
