<script setup lang="ts">
import type {
  PlayerMatchModeFilter,
  PlayerRecentMatchItem,
} from '~~/shared/types/deadlock'
import { ChevronLeft, ChevronRight, Clock } from '@lucide/vue'
import {
  formatDuration,
  formatMatchDateTime,
  formatMatchIsoDateTime,
  formatMatchMode,
  formatSouls,
  scrollIntoViewRespectingMotion,
} from '~/utils/formatters'

const props = withDefaults(
  defineProps<{
    matches: PlayerRecentMatchItem[]
    availableModes: Array<Exclude<PlayerMatchModeFilter, 'all'>>
    pageSize?: number
  }>(),
  {
    pageSize: 15,
  },
)

const emit = defineEmits<{
  resetFilters: []
}>()

const { t } = useI18n()

const modeFilter = defineModel<PlayerMatchModeFilter>('mode', { default: 'all' })
const heroFilter = defineModel<string>('hero', { default: '' })
const currentPage = defineModel<number>('page', { default: 1 })

const panelAnchor = ref<HTMLElement | null>(null)

const modeOptions = computed(() => {
  if (props.availableModes.length <= 1)
    return []
  const labels: Record<PlayerMatchModeFilter, string> = {
    all: t('player.recentMatches.modeAll'),
    ranked: 'Ranked',
    normal: 'Normal',
    brawl: 'Street Brawl',
  }
  return [
    { value: 'all', label: labels.all },
    ...props.availableModes.map(mode => ({
      value: mode,
      label: labels[mode],
    })),
  ]
})

const heroOptions = computed(() => {
  const counts = new Map<number, { name: string, count: number }>()
  for (const m of props.matches) {
    const prev = counts.get(m.hero.id)
    if (prev)
      prev.count += 1
    else
      counts.set(m.hero.id, { name: m.hero.name, count: 1 })
  }
  const sorted = Array.from(counts.entries())
    .sort((a, b) => (b[1].count - a[1].count) || a[1].name.localeCompare(b[1].name))
  return [
    {
      value: '',
      label: t('player.recentMatches.allHeroesOption', { count: props.matches.length }),
    },
    ...sorted.map(([id, info]) => ({
      value: String(id),
      label: `${info.name} (${info.count})`,
    })),
  ]
})

const filteredMatches = computed(() => {
  const heroIdNum = heroFilter.value
    ? Number(heroFilter.value)
    : null
  return props.matches.filter((m) => {
    if (modeFilter.value !== 'all' && m.modeCategory !== modeFilter.value)
      return false
    if (heroIdNum && m.hero.id !== heroIdNum)
      return false
    return true
  })
})

const totalPages = computed(() => Math.max(1, Math.ceil(filteredMatches.value.length / props.pageSize)))
const safePage = computed(() => Math.min(totalPages.value, Math.max(1, Math.floor(currentPage.value || 1))))

watch(
  [safePage, totalPages],
  ([safe]) => {
    if (currentPage.value !== safe)
      currentPage.value = safe
  },
)

const pageStartIndex = computed(() => (safePage.value - 1) * props.pageSize)
const pageMatches = computed(() =>
  filteredMatches.value.slice(pageStartIndex.value, pageStartIndex.value + props.pageSize),
)

const rangeLabel = computed(() => {
  const total = filteredMatches.value.length
  if (total === 0)
    return t('player.recentMatches.showingZero')
  const from = pageStartIndex.value + 1
  const to = Math.min(total, pageStartIndex.value + pageMatches.value.length)
  return t('player.recentMatches.showingRange', { from, to, total })
})

type PageToken = number | 'ellipsis-left' | 'ellipsis-right'

const paginationTokens = computed<PageToken[]>(() => {
  const total = totalPages.value
  const current = safePage.value
  if (total <= 7)
    return Array.from({ length: total }, (_, idx) => idx + 1)

  const tokens: PageToken[] = [1]
  const start = Math.max(2, current - 1)
  const end = Math.min(total - 1, current + 1)

  if (start > 2)
    tokens.push('ellipsis-left')
  for (let p = start; p <= end; p += 1)
    tokens.push(p)
  if (end < total - 1)
    tokens.push('ellipsis-right')
  tokens.push(total)
  return tokens
})

function goToPage(nextPage: number) {
  const clamped = Math.min(totalPages.value, Math.max(1, nextPage))
  if (clamped === safePage.value)
    return
  currentPage.value = clamped
  scrollIntoViewRespectingMotion(panelAnchor.value, 'start')
}

function resetFilters() {
  emit('resetFilters')
}
</script>

<template>
  <div ref="panelAnchor">
    <UiPanel
      :caption="t('player.recentMatches.caption')"
      :title="t('player.recentMatches.title')"
      :subtitle="t('player.recentMatches.subtitle')"
      heading-id="player-matches-heading"
    >
      <template #actions>
        <div class="matches-toolbar">
          <UiSegmented
            v-if="modeOptions.length > 0"
            v-model="modeFilter"
            :options="modeOptions"
            :legend="t('player.recentMatches.modeFilterLegend')"
            size="sm"
          />
          <UiSelect
            v-if="heroOptions.length > 2"
            v-model="heroFilter"
            class="matches-toolbar__hero-select"
            :label="t('player.recentMatches.heroFilterLabel')"
            hide-label
            size="sm"
            :options="heroOptions"
          />
        </div>
      </template>

      <UiState
        v-if="matches.length === 0"
        kind="empty"
        :title="t('player.recentMatches.emptyTitle')"
        :description="t('player.recentMatches.emptyDesc')"
      />

      <UiState
        v-else-if="filteredMatches.length === 0"
        kind="empty"
        :title="t('player.recentMatches.filteredEmptyTitle')"
        :description="t('player.recentMatches.filteredEmptyDesc')"
      >
        <template #actions>
          <UiButton variant="secondary" size="sm" @click="resetFilters">
            {{ t('actions.resetFilters') }}
          </UiButton>
        </template>
      </UiState>

      <template v-else>
        <ul class="player-match-list" aria-live="polite">
          <li v-for="match in pageMatches" :key="match.matchId">
            <NuxtLink
              class="player-match-row"
              :class="match.won ? 'player-match-row--win' : 'player-match-row--loss'"
              :to="`/match/${match.matchId}`"
            >
              <span class="player-match-row__portrait">
                <img
                  v-if="match.hero.cardImage || match.hero.smallImage"
                  :src="match.hero.cardImage || match.hero.smallImage"
                  alt=""
                  aria-hidden="true"
                  width="40"
                  height="48"
                  loading="lazy"
                  decoding="async"
                >
              </span>

              <span class="player-match-row__identity">
                <span class="player-match-row__hero-line">
                  <span class="player-match-row__hero" :title="match.hero.name">
                    {{ match.hero.name }}
                  </span>
                  <UiBadge variant="tag" tone="neutral" size="sm">
                    {{ formatMatchMode(match.gameMode, match.matchMode) }}
                  </UiBadge>
                  <UiBadge
                    v-if="match.abandonedTimeS"
                    variant="stamp"
                    tone="danger"
                    size="sm"
                  >
                    {{ t('verdicts.leaver') }}
                  </UiBadge>
                </span>
                <span class="player-match-row__sub">
                  <time :datetime="formatMatchIsoDateTime(match.startTime)">
                    {{ formatMatchDateTime(match.startTime) }}
                  </time>
                  <span aria-hidden="true">·</span>
                  <span class="player-match-row__dur">
                    <Clock :size="11" :stroke-width="2.1" aria-hidden="true" />
                    {{ formatDuration(match.durationS) }}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>#{{ match.matchId }}</span>
                </span>
              </span>

              <span class="player-match-row__outcome">
                <UiBadge
                  variant="stamp"
                  :tone="match.won ? 'good' : 'danger'"
                  size="sm"
                >
                  {{ match.won ? t('player.performance.win') : t('player.performance.loss') }}
                </UiBadge>
              </span>

              <span class="player-match-row__stats">
                <span class="player-match-row__kda">
                  {{ match.kills }} / {{ match.deaths }} / {{ match.assists }}
                </span>
                <span class="player-match-row__souls">
                  <SoulIcon :size="12" />
                  {{ formatSouls(match.netWorth) }}
                </span>
              </span>

              <ChevronRight class="player-match-row__chevron" :size="16" :stroke-width="2" aria-hidden="true" />
            </NuxtLink>
          </li>
        </ul>

        <nav
          v-if="totalPages > 1"
          class="matches-pagination"
          :aria-label="t('player.recentMatches.paginationAria')"
        >
          <span class="matches-pagination__range">
            {{ rangeLabel }}
          </span>

          <div class="matches-pagination__controls">
            <UiButton
              variant="secondary"
              size="sm"
              :disabled="safePage <= 1"
              :aria-label="t('player.recentMatches.prevPageAria')"
              @click="goToPage(safePage - 1)"
            >
              <ChevronLeft :size="14" :stroke-width="2.1" aria-hidden="true" />
              <span class="matches-pagination__btn-text">{{ t('player.recentMatches.prevPage') }}</span>
            </UiButton>

            <span class="matches-pagination__mobile-status">
              {{ t('player.recentMatches.mobilePageStatus', { current: safePage, total: totalPages }) }}
            </span>

            <ol class="matches-pagination__pages">
              <li v-for="token in paginationTokens" :key="String(token)">
                <span
                  v-if="typeof token !== 'number'"
                  class="matches-pagination__ellipsis"
                  aria-hidden="true"
                >
                  ...
                </span>
                <button
                  v-else
                  type="button"
                  class="matches-pagination__page"
                  :class="{ 'matches-pagination__page--active': token === safePage }"
                  :aria-current="token === safePage ? 'page' : undefined"
                  @click="goToPage(token)"
                >
                  {{ token }}
                </button>
              </li>
            </ol>

            <UiButton
              variant="secondary"
              size="sm"
              :disabled="safePage >= totalPages"
              :aria-label="t('player.recentMatches.nextPageAria')"
              @click="goToPage(safePage + 1)"
            >
              <span class="matches-pagination__btn-text">{{ t('player.recentMatches.nextPage') }}</span>
              <ChevronRight :size="14" :stroke-width="2.1" aria-hidden="true" />
            </UiButton>
          </div>
        </nav>
      </template>
    </UiPanel>
  </div>
</template>

<style lang="scss" scoped>
.matches-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-xs);

  &__hero-select {
    min-width: 175px;
  }
}

.player-match-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
}

.player-match-row {
  display: grid;
  grid-template-columns: 40px minmax(0, 1fr) auto;
  grid-template-areas:
    'portrait identity outcome'
    'portrait stats stats';
  align-items: center;
  gap: var(--space-2xs) var(--space-sm);
  padding: var(--space-xs) var(--space-sm);
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border-default);
  border-left-width: 3px;
  border-radius: var(--radius-xs);
  transition:
    background-color var(--transition-fast),
    border-color var(--transition-fast);

  @include focus-ring;

  @include bp-md {
    grid-template-columns: 40px minmax(0, 1fr) 108px 132px 18px;
    grid-template-areas: 'portrait identity outcome stats chevron';
    gap: var(--space-sm);
    padding: var(--space-xs) var(--space-md) var(--space-xs) var(--space-sm);
  }

  &--win {
    border-left-color: var(--color-vitality);
  }

  &--loss {
    border-left-color: var(--color-status-danger);
  }

  &:hover {
    background: var(--color-bg-hover);
    border-color: var(--color-border-strong);
  }

  &--win:hover {
    border-left-color: var(--color-vitality);
  }

  &--loss:hover {
    border-left-color: var(--color-status-danger);
  }

  &__portrait {
    grid-area: portrait;
    display: block;
    width: 40px;
    height: 48px;
    aspect-ratio: 5 / 6;
    overflow: hidden;
    background: var(--color-art-well);
    border: var(--border-ink-thin);
    border-radius: var(--radius-xs);
    box-shadow: var(--shadow-ink-xs);

    img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      object-position: center 12%;
    }
  }

  &__identity {
    grid-area: identity;
    display: flex;
    flex-direction: column;
    gap: var(--space-3xs);
    min-width: 0;
  }

  &__hero-line {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2xs);
    min-width: 0;
  }

  &__hero {
    @include type-card-title;
    @include truncate;
  }

  &__sub {
    @include tabular-nums;

    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2xs);
    font-size: var(--text-2xs);
    color: var(--color-text-muted);
  }

  &__dur {
    display: inline-flex;
    align-items: center;
    gap: 3px;
  }

  &__outcome {
    grid-area: outcome;
    justify-self: end;

    @include bp-md {
      justify-self: start;
    }
  }

  &__stats {
    grid-area: stats;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-xs);

    @include bp-md {
      flex-direction: column;
      align-items: flex-end;
      gap: var(--space-3xs);
    }
  }

  &__kda {
    @include tabular-nums;

    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--color-text-primary);
  }

  &__souls {
    @include tabular-nums;

    display: inline-flex;
    align-items: center;
    gap: var(--space-2xs);
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--color-soul-text);
  }

  &__chevron {
    grid-area: chevron;
    display: none;
    color: var(--color-text-muted);
    transition: transform var(--transition-fast), color var(--transition-fast);

    @include bp-md {
      display: block;
    }
  }

  &:hover &__chevron {
    color: var(--color-brass-text);
    transform: translateX(2px);
  }
}

.matches-pagination {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-sm);
  padding-top: var(--space-sm);
  border-top: 1px solid var(--color-border-subtle);

  &__range {
    @include tabular-nums;

    font-size: var(--text-xs);
    color: var(--color-text-muted);
  }

  &__controls {
    display: flex;
    align-items: center;
    gap: var(--space-xs);
  }

  &__btn-text {
    display: none;

    @include bp-sm {
      display: inline;
    }
  }

  &__mobile-status {
    @include tabular-nums;

    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--color-text-secondary);
    padding-inline: var(--space-2xs);

    @include bp-sm {
      display: none;
    }
  }

  &__pages {
    display: none;
    align-items: center;
    gap: var(--space-2xs);

    @include bp-sm {
      display: flex;
    }
  }

  &__ellipsis {
    @include tabular-nums;

    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 24px;
    height: var(--control-sm);
    font-size: var(--text-xs);
    color: var(--color-text-muted);
  }

  &__page {
    @include tabular-nums;
    @include focus-ring;

    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 32px;
    height: var(--control-sm);
    padding-inline: var(--space-xs);
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--color-text-secondary);
    background: var(--color-bg-elevated);
    border: var(--border-ink-thin);
    border-radius: var(--radius-xs);
    box-shadow: var(--shadow-ink-xs);
    transition:
      background-color var(--transition-fast),
      color var(--transition-fast);

    &:hover:not(&--active) {
      color: var(--color-text-primary);
      background: var(--color-bg-hover);
    }

    &--active {
      color: var(--color-caption-fg);
      background: var(--color-caption-bg);
      border-color: var(--color-border-ink);
    }
  }
}
</style>
