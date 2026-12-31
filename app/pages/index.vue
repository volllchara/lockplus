<script setup lang="ts">
import type { PlayerSearchResult } from '~~/shared/types/deadlock'
import { History, Users, X } from '@lucide/vue'
import { isAbortError } from '~~/shared/utils/abort'
import { resolveHeroCardImage } from '~~/shared/utils/local-assets'
import { searchPlayers } from '~/services/deadlock/player'
import { extractApiError } from '~/utils/formatters'

useHead({
  title: 'LOCK+ - Анализ матчей и игроков Deadlock',
})

const route = useRoute()
const router = useRouter()
const { recentMatches } = useRecentMatches()
const {
  recentPlayers,
  record: recordRecentPlayer,
  remove: removeRecentPlayer,
} = useRecentPlayers()

const activePlayerQuery = ref(
  typeof route.query.q === 'string'
    ? route.query.q.trim()
    : '',
)
const searchResults = shallowRef<PlayerSearchResult[]>([])
const searchLoading = ref(false)
const searchError = ref<string | null>(null)
const hasActiveSearch = ref(activePlayerQuery.value.length >= 2)

let searchAbortController: AbortController | null = null
let searchSeq = 0

function cancelActiveSearch() {
  if (searchAbortController) {
    searchAbortController.abort()
    searchAbortController = null
  }
}

async function runPlayerSearch(query: string, syncUrl = true) {
  const cleaned = query.trim()
  if (!cleaned)
    return

  cancelActiveSearch()
  const seq = ++searchSeq
  const controller = new AbortController()
  searchAbortController = controller

  activePlayerQuery.value = cleaned
  hasActiveSearch.value = true
  searchLoading.value = true
  searchError.value = null

  if (syncUrl) {
    const nextQuery = { ...route.query, q: cleaned }
    void router.replace({ query: nextQuery })
  }

  try {
    const data = await searchPlayers(cleaned, { limit: 8, signal: controller.signal })
    if (seq !== searchSeq)
      return
    searchResults.value = data
    searchLoading.value = false
  }
  catch (err: unknown) {
    if (seq !== searchSeq || isAbortError(err))
      return
    searchResults.value = []
    searchError.value = extractApiError(err, 'Не удалось выполнить поиск игроков.')
    searchLoading.value = false
  }
  finally {
    if (searchAbortController === controller)
      searchAbortController = null
  }
}

function resetPlayerSearchState() {
  cancelActiveSearch()
  hasActiveSearch.value = false
  searchLoading.value = false
  searchError.value = null
  searchResults.value = []
  activePlayerQuery.value = ''
}

function closePlayerSearch() {
  resetPlayerSearchState()

  if (route.query.q) {
    const nextQuery = { ...route.query }
    delete nextQuery.q
    void router.replace({ query: nextQuery })
  }
}

function handleSelectResult(player: PlayerSearchResult) {
  recordRecentPlayer({
    accountId: player.accountId,
    personaName: player.personaName,
    avatarUrl: player.avatarUrl,
  })
}

watch(
  () => route.query.q,
  (rawQ) => {
    const q = typeof rawQ === 'string'
      ? rawQ.trim()
      : ''
    if (q.length >= 2) {
      if (q !== activePlayerQuery.value || !hasActiveSearch.value)
        void runPlayerSearch(q, false)
    }
    else if (hasActiveSearch.value || activePlayerQuery.value) {
      resetPlayerSearchState()
    }
  },
  { immediate: true },
)

onBeforeUnmount(cancelActiveSearch)

const HERO_STRIPS = [
  {
    index: '01',
    name: 'Abrams',
    className: 'hero_atlas',
    pos: '50% 20%',
  },
  {
    index: '02',
    name: 'Haze',
    className: 'hero_haze',
    pos: '50% 24%',
  },
  {
    index: '03',
    name: 'Infernus',
    className: 'hero_inferno',
    pos: '50% 22%',
  },
  {
    index: '04',
    name: 'Paradox',
    className: 'hero_chrono',
    pos: '50% 22%',
  },
]

const heroStrips = HERO_STRIPS
  .map(hero => ({
    ...hero,
    src: resolveHeroCardImage(hero.className, ''),
  }))
  .filter(hero => Boolean(hero.src))

const hasAnyRecent = computed(() => recentMatches.value.length > 0 || recentPlayers.value.length > 0)
</script>

<template>
  <div class="container home-stage">
    <div class="home-stage__grid" :class="{ 'home-stage__grid--searching': hasActiveSearch }">
      <section class="home-desk" aria-labelledby="hero-heading">
        <div class="home-desk__head">
          <h1 id="hero-heading" class="home-desk__title">
            Разбор матчей и игроков Deadlock
          </h1>
        </div>

        <div class="home-desk__form">
          <MatchSearchForm
            :initial-query="activePlayerQuery"
            :loading="searchLoading"
            @search-player="runPlayerSearch($event, true)"
          />
        </div>

        <div v-if="hasAnyRecent" class="recent-history">
          <nav
            v-if="recentPlayers.length > 0"
            class="recent-group"
            aria-label="Недавние игроки"
          >
            <span class="recent-group__label">
              <Users :size="13" :stroke-width="2.1" aria-hidden="true" />
              Игроки:
            </span>
            <ul class="recent-group__list">
              <li
                v-for="player in recentPlayers"
                :key="player.accountId"
                class="recent-player-chip"
              >
                <NuxtLink
                  class="recent-player-chip__link"
                  :to="`/player/${player.accountId}`"
                  :title="`${player.personaName} (#${player.accountId})`"
                >
                  <span class="recent-player-chip__avatar">
                    <img
                      v-if="player.avatarUrl"
                      :src="player.avatarUrl"
                      alt=""
                      aria-hidden="true"
                      width="18"
                      height="18"
                      loading="lazy"
                    >
                    <span v-else class="recent-player-chip__fallback" aria-hidden="true">
                      {{ player.personaName.slice(0, 1) }}
                    </span>
                  </span>
                  <span class="recent-player-chip__name">{{ player.personaName }}</span>
                </NuxtLink>
                <button
                  type="button"
                  class="recent-player-chip__remove"
                  :aria-label="`Убрать ${player.personaName} из недавних`"
                  @click="removeRecentPlayer(player.accountId)"
                >
                  <X :size="11" :stroke-width="2.2" aria-hidden="true" />
                </button>
              </li>
            </ul>
          </nav>

          <nav
            v-if="recentMatches.length > 0"
            class="recent-group"
            aria-label="Недавние матчи"
          >
            <span class="recent-group__label">
              <History :size="13" :stroke-width="2.1" aria-hidden="true" />
              Матчи:
            </span>
            <ul class="recent-group__list">
              <li v-for="id in recentMatches" :key="id">
                <NuxtLink class="recent-match-chip" :to="`/match/${id}`">
                  {{ id }}
                </NuxtLink>
              </li>
            </ul>
          </nav>
        </div>
      </section>

      <div class="home-stage__right">
        <PlayerSearchResults
          v-if="hasActiveSearch"
          :query="activePlayerQuery"
          :results="searchResults"
          :loading="searchLoading"
          :error="searchError"
          @close="closePlayerSearch"
          @retry="runPlayerSearch(activePlayerQuery, false)"
          @select="handleSelectResult"
        />

        <div v-else class="hero-gallery" aria-hidden="true">
          <div class="hero-gallery__ritual">
            <span class="hero-gallery__ring hero-gallery__ring--outer" />
            <span class="hero-gallery__ring hero-gallery__ring--inner" />
          </div>
          <figure
            v-for="(hero, idx) in heroStrips"
            :key="hero.name"
            class="hero-strip"
            :class="`hero-strip--${idx + 1}`"
          >
            <img
              class="hero-strip__img"
              :src="hero.src"
              alt=""
              width="240"
              height="420"
              :style="{ objectPosition: hero.pos }"
              :loading="idx < 2 ? 'eager' : 'lazy'"
              :fetchpriority="idx === 0 ? 'high' : undefined"
              decoding="async"
            >
            <span class="hero-strip__halftone" />
            <span class="hero-strip__scrim" />
            <figcaption class="hero-strip__meta">
              <span class="hero-strip__index">{{ hero.index }}</span>
              <span class="hero-strip__name">{{ hero.name }}</span>
            </figcaption>
          </figure>
        </div>
      </div>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.home-stage {
  flex: 1;
  display: grid;
  align-items: center;

  &__grid {
    width: 100%;
    max-width: 1140px;
    margin-inline: auto;
    display: grid;
    grid-template-columns: 1fr;
    gap: var(--space-md);
    align-items: center;

    @include bp-md {
      grid-template-columns: minmax(0, 0.92fr) minmax(0, 1.08fr);
      gap: var(--space-xl);
    }

    &--searching {
      @include bp-md {
        align-items: start;
      }
    }
  }

  &__right {
    min-width: 0;
  }
}

.home-desk {
  display: flex;
  flex-direction: column;
  gap: var(--space-md);

  &__head {
    display: flex;
    flex-direction: column;
    gap: var(--space-xs);
  }

  &__title {
    font-family: var(--font-display);
    font-size: var(--text-hero);
    font-weight: 700;
    line-height: 1.06;
    letter-spacing: 0.015em;
    color: var(--color-text-primary);
  }

  &__form {
    padding-top: var(--space-2xs);
  }
}

.recent-history {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
  padding-top: var(--space-sm);

  @include dashed-tear-line(top);
}

.recent-group {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-xs);

  &__label {
    @include eyebrow-label;

    display: inline-flex;
    align-items: center;
    gap: var(--space-2xs);
    min-width: 78px;
  }

  &__list {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-xs);
  }
}

.recent-match-chip {
  @include tabular-nums;
  @include focus-ring;
  @include tactile-press(var(--shadow-ink-xs), var(--shadow-ink-sm));

  display: inline-flex;
  align-items: center;
  min-height: 28px;
  padding: 2px var(--space-xs);
  font-size: var(--text-xs);
  font-weight: 600;
  color: var(--color-text-primary);
  background: var(--color-bg-elevated);
  border: var(--border-ink-thin);
  border-left: 3px solid var(--color-border-brass);
  border-radius: var(--radius-xs);

  &:hover {
    background: var(--color-bg-hover);
  }
}

.recent-player-chip {
  display: inline-flex;
  align-items: center;
  min-height: 28px;
  background: var(--color-bg-elevated);
  border: var(--border-ink-thin);
  border-left: 3px solid var(--color-border-brass);
  border-radius: var(--radius-xs);
  box-shadow: var(--shadow-ink-xs);
  transition: background-color var(--transition-fast);

  &:hover {
    background: var(--color-bg-hover);
  }

  &__link {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2xs);
    padding: 2px var(--space-xs) 2px var(--space-2xs);
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--color-text-primary);
    border-radius: var(--radius-xs);

    @include focus-ring;
  }

  &__avatar {
    display: grid;
    place-items: center;
    width: 18px;
    height: 18px;
    aspect-ratio: 1;
    overflow: hidden;
    background: var(--color-art-well);
    border: 1px solid var(--color-border-ink);
    border-radius: 1px;
    flex-shrink: 0;

    img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
  }

  &__fallback {
    font-family: var(--font-display);
    font-size: var(--text-2xs);
    font-weight: 700;
    color: var(--color-text-muted);
    line-height: 1;
  }

  &__name {
    max-width: 120px;

    @include truncate;
  }

  &__remove {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 24px;
    padding: 0;
    color: var(--color-text-muted);
    background: transparent;
    border: 0;
    border-left: 1px solid var(--color-border-subtle);
    border-radius: 0 var(--radius-xs) var(--radius-xs) 0;
    transition: color var(--transition-fast);

    @include focus-ring;

    &:hover {
      color: var(--color-danger-text);
    }
  }
}

.hero-gallery {
  position: relative;
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: var(--space-xs);
  padding-block: var(--space-sm);

  @include bp-md {
    gap: var(--space-sm);
    padding-block: var(--space-lg);
  }

  &__ritual {
    position: absolute;
    inset: -12px;
    z-index: 0;
    display: grid;
    place-items: center;
    overflow: hidden;
    pointer-events: none;

    @include bp-md {
      inset: -32px;
      overflow: visible;
    }
  }

  &__ring {
    grid-area: 1 / 1;
    mask-repeat: no-repeat;
    mask-position: center;
    mask-size: contain;

    &--outer {
      width: min(100%, 240px);
      aspect-ratio: 1;
      background-color: var(--color-border-brass);
      opacity: 0.16;
      mask-image: url('/game-assets/ornaments/brawl-sigil-outer.webp');
      animation: gallery-spin 150s linear infinite;

      @include bp-md {
        width: min(100%, 490px);
      }
    }

    &--inner {
      width: min(74%, 175px);
      aspect-ratio: 1;
      background-color: var(--color-text-muted);
      opacity: 0.14;
      mask-image: url('/game-assets/ornaments/brawl-sigil-inner.webp');
      animation: gallery-spin 100s linear infinite reverse;

      @include bp-md {
        width: min(74%, 350px);
      }
    }
  }
}

@keyframes gallery-spin {
  from {
    transform: rotate(0deg);
  }

  to {
    transform: rotate(360deg);
  }
}

.hero-strip {
  position: relative;
  z-index: 1;
  height: 168px;
  overflow: hidden;
  background: var(--color-art-well);
  border: var(--border-ink);
  border-radius: var(--radius-sm);
  box-shadow: var(--bevel-panel), var(--shadow-ink-md);
  transition:
    border-color var(--transition-fast),
    box-shadow var(--transition-fast);

  @include bp-sm {
    height: 240px;
  }

  @include bp-md {
    height: clamp(310px, 50dvh, 430px);
  }

  &--1 {
    transform: translateY(10px);

    @include bp-md {
      transform: translateY(18px);
    }
  }

  &--2 {
    transform: translateY(-6px);

    @include bp-md {
      transform: translateY(-12px);
    }
  }

  &--3 {
    transform: translateY(6px);

    @include bp-md {
      transform: translateY(12px);
    }
  }

  &--4 {
    transform: translateY(-10px);

    @include bp-md {
      transform: translateY(-18px);
    }
  }

  &__img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    filter: contrast(1.08) saturate(0.76) brightness(0.92);
    transition:
      transform var(--transition-base),
      filter var(--transition-base);
  }

  &__halftone {
    position: absolute;
    inset: 0;
    pointer-events: none;
    transition: opacity var(--transition-base);

    @include halftone-wash;
  }

  &__scrim {
    position: absolute;
    inset: 0;
    pointer-events: none;
    background: linear-gradient(
      to top,
      var(--color-art-well-scrim-strong) 0%,
      var(--color-art-well-scrim-soft) 34%,
      transparent 60%
    );
  }

  &__meta {
    position: absolute;
    inset-inline: var(--space-xs);
    bottom: var(--space-xs);
    display: flex;
    flex-direction: column;
    gap: 1px;
    pointer-events: none;
  }

  &__index {
    font-family: var(--font-mono);
    font-size: var(--text-2xs);
    font-weight: 600;
    letter-spacing: 0.08em;
    color: var(--color-art-well-accent);
    line-height: 1;
  }

  &__name {
    font-size: var(--text-sm);
    font-weight: 600;
    color: var(--color-art-well-fg);
    line-height: 1.2;

    @include truncate;
  }

  &:hover {
    box-shadow: var(--bevel-panel), var(--shadow-ink-climax);

    .hero-strip__img {
      transform: scale(1.05);
      filter: contrast(1.06) saturate(1.12) brightness(1.02);
    }

    .hero-strip__halftone {
      opacity: 0.15;
    }
  }
}
</style>
