<script setup lang="ts">
import type { PlayerSearchResult } from '~~/shared/types/deadlock'
import { ChevronRight, RefreshCw, SearchX, X } from '@lucide/vue'

defineProps<{
  query: string
  results: PlayerSearchResult[]
  loading: boolean
  error: string | null
}>()

const emit = defineEmits<{
  close: []
  retry: []
  select: [player: PlayerSearchResult]
}>()
</script>

<template>
  <UiPanel
    class="player-search-results"
    caption="ИГРОКИ"
    :title="query ? `Результаты: «${query}»` : 'Результаты поиска'"
    :subtitle="!loading && !error ? (results.length > 0 ? `Найдено профилей: ${results.length}` : 'Попробуйте другой ник или SteamID') : undefined"
    heading-id="player-search-results-heading"
    padding="md"
  >
    <template #actions>
      <UiButton variant="ghost" size="sm" @click="emit('close')">
        <X :size="14" :stroke-width="2.1" aria-hidden="true" />
        <span>Скрыть</span>
      </UiButton>
    </template>

    <div v-if="loading" class="player-search-results__skeleton" role="status" aria-live="polite">
      <span v-for="idx in 4" :key="idx" class="player-search-results__skel-row" aria-hidden="true" />
      <span class="sr-only">Выполняем поиск игроков...</span>
    </div>

    <div v-else-if="error" class="player-search-results__feedback" role="alert">
      <p class="player-search-results__error-text">
        {{ error }}
      </p>
      <UiButton variant="secondary" size="sm" @click="emit('retry')">
        <RefreshCw :size="14" :stroke-width="2" aria-hidden="true" />
        <span>Повторить</span>
      </UiButton>
    </div>

    <div v-else-if="results.length === 0" class="player-search-results__feedback">
      <SearchX class="player-search-results__empty-icon" :size="24" :stroke-width="1.8" aria-hidden="true" />
      <p class="player-search-results__empty-text">
        Игроки с таким ником или ID не найдены. Убедитесь, что аккаунт играл в Deadlock, или введите SteamID64 / ссылку на профиль Steam.
      </p>
    </div>

    <ul v-else class="player-search-results__list" aria-live="polite">
      <li v-for="player in results" :key="player.accountId">
        <NuxtLink
          class="player-result-card"
          :to="`/player/${player.accountId}`"
          @click="emit('select', player)"
        >
          <span class="player-result-card__avatar">
            <img
              v-if="player.avatarUrl"
              :src="player.avatarUrl"
              alt=""
              aria-hidden="true"
              width="44"
              height="44"
              loading="lazy"
              decoding="async"
            >
            <span v-else class="player-result-card__fallback" aria-hidden="true">
              {{ player.personaName.slice(0, 2) }}
            </span>
          </span>

          <span class="player-result-card__body">
            <span class="player-result-card__name" :title="player.personaName">
              {{ player.personaName }}
            </span>
            <span class="player-result-card__meta">
              <span>#{{ player.accountId }}</span>
              <span v-if="player.countryCode" class="player-result-card__dot" aria-hidden="true">·</span>
              <span v-if="player.countryCode">{{ player.countryCode }}</span>
              <span v-if="player.matchesPlayedLast30d > 0" class="player-result-card__dot" aria-hidden="true">·</span>
              <span v-if="player.matchesPlayedLast30d > 0">{{ player.matchesPlayedLast30d }} игр / 30д</span>
            </span>
          </span>

          <ChevronRight class="player-result-card__chevron" :size="16" :stroke-width="2" aria-hidden="true" />
        </NuxtLink>
      </li>
    </ul>
  </UiPanel>
</template>

<style lang="scss" scoped>
.player-search-results {
  min-height: 320px;

  &__skeleton {
    display: flex;
    flex-direction: column;
    gap: var(--space-xs);
  }

  &__skel-row {
    display: block;
    height: 64px;
    border-radius: var(--radius-xs);
    border: 1px solid var(--color-border-subtle);
    background: linear-gradient(
      90deg,
      var(--color-bg-elevated) 25%,
      var(--color-bg-hover) 50%,
      var(--color-bg-elevated) 75%
    );
    background-size: 200% 100%;
    animation: results-shimmer 1.4s ease-in-out infinite;
  }

  &__feedback {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-sm);
    min-height: 200px;
    padding: var(--space-md);
    text-align: center;
  }

  &__empty-icon {
    color: var(--color-text-muted);
  }

  &__empty-text {
    max-width: 38ch;
    font-size: var(--text-sm);
    line-height: 1.45;
    color: var(--color-text-secondary);
  }

  &__error-text {
    max-width: 38ch;
    font-size: var(--text-sm);
    color: var(--color-danger-text);
  }

  &__list {
    display: flex;
    flex-direction: column;
    gap: var(--space-xs);
  }
}

.player-result-card {
  display: grid;
  grid-template-columns: 44px minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--space-sm);
  padding: var(--space-xs) var(--space-sm);
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border-default);
  border-left: 3px solid var(--color-border-brass);
  border-radius: var(--radius-xs);
  transition:
    background-color var(--transition-fast),
    border-color var(--transition-fast);

  @include focus-ring;

  &:hover {
    background: var(--color-bg-hover);
    border-color: var(--color-border-strong);
    border-left-color: var(--color-border-brass);
  }

  &__avatar {
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    aspect-ratio: 1;
    overflow: hidden;
    background: var(--color-art-well);
    border: var(--border-ink-thin);
    border-radius: var(--radius-xs);
    box-shadow: var(--shadow-ink-xs);

    img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
  }

  &__fallback {
    font-family: var(--font-display);
    font-size: var(--text-xs);
    font-weight: 700;
    color: var(--color-text-muted);
  }

  &__body {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  &__name {
    @include type-card-title;
    @include truncate;
  }

  &__meta {
    @include tabular-nums;

    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2xs);
    font-size: var(--text-2xs);
    color: var(--color-text-muted);
  }

  &__dot {
    opacity: 0.6;
  }

  &__chevron {
    color: var(--color-text-muted);
    flex-shrink: 0;
    transition: transform var(--transition-fast), color var(--transition-fast);
  }

  &:hover &__chevron {
    color: var(--color-brass-text);
    transform: translateX(2px);
  }
}

@keyframes results-shimmer {
  0% {
    background-position: 200% 0;
  }

  100% {
    background-position: -200% 0;
  }
}
</style>
