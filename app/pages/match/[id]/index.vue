<script setup lang="ts">
import type { MatchRosterResponse } from '~~/shared/types/deadlock'
import { ArrowLeft, Clock, FileText, RefreshCw, Sparkles, Trophy } from '@lucide/vue'
import {
  DEFAULT_FALLBACK_MIN_BADGE,
  DEFAULT_FALLBACK_RANK_LABEL,
  quantizeBadgeToTier,
  RANK_FILTER_PRESETS,
} from '~~/shared/analyzer/ranks'
import { extractApiError, formatDuration, formatTeamName } from '~/utils/formatters'

const route = useRoute()
const router = useRouter()
const { record } = useRecentMatches()

const matchIdParam = computed(() => String(route.params.id ?? ''))

onMounted(() => {
  if (matchIdParam.value)
    record(matchIdParam.value)
})

const selectedAccountId = computed<number | null>(() => {
  const fromQuery = Number(route.query.player)
  if (Number.isInteger(fromQuery) && fromQuery > 0)
    return fromQuery
  return null
})

const selectedMinBadge = computed<number | null>(() => {
  const fromQuery = Number(route.query.minBadge)
  if (Number.isInteger(fromQuery) && fromQuery >= 11 && fromQuery <= 116)
    return quantizeBadgeToTier(fromQuery)
  return null
})

const rosterPromise = useFetch<MatchRosterResponse>(
  () => `/api/match/${encodeURIComponent(matchIdParam.value)}`,
  {
    watch: [matchIdParam],
    lazy: import.meta.client,
  },
)

const hasRosterError = ref(false)
const {
  analysis,
  loading: analysisLoading,
  error: analysisError,
  hydrateInitial,
  retry: retryAnalysis,
} = useMatchAnalysis({
  matchId: matchIdParam,
  accountId: selectedAccountId,
  minBadge: selectedMinBadge,
  suppressInitialError: computed(() => hasRosterError.value),
})

const [
  {
    data: roster,
    status: rosterStatus,
    error: rosterError,
    refresh: refreshRoster,
  },
] = await Promise.all([
  rosterPromise,
  hydrateInitial(),
])

hasRosterError.value = Boolean(rosterError.value)
if (hasRosterError.value)
  analysisError.value = null

const rankFilterModel = computed({
  get: () => (selectedMinBadge.value
    ? String(selectedMinBadge.value)
    : ''),
  set: (value: string) => {
    const current = selectedMinBadge.value
      ? String(selectedMinBadge.value)
      : ''
    if (value === current)
      return
    const nextQuery = { ...route.query }
    if (value)
      nextQuery.minBadge = value
    else
      delete nextQuery.minBadge
    router.replace({ query: nextQuery })
  },
})

const rankFilterOptions = computed(() => {
  const presets = roster.value?.rankOptions?.length
    ? roster.value.rankOptions
    : RANK_FILTER_PRESETS
  const fallbackPreset = presets.find(preset => preset.badge === DEFAULT_FALLBACK_MIN_BADGE)
  const avgRankLabel = roster.value?.matchRank
    ? `${roster.value.matchRank.tierName} I+`
    : fallbackPreset
      ? fallbackPreset.label.replace(/\s*\(\d+\+\)$/, '')
      : `${DEFAULT_FALLBACK_RANK_LABEL}+`

  return [
    { value: '', label: `Аверага (${avgRankLabel})` },
    ...presets.map(preset => ({
      value: String(preset.badge),
      label: preset.label,
    })),
  ]
})

function selectPlayer(accountId: number) {
  if (accountId === selectedAccountId.value)
    return
  router.replace({
    query: {
      ...route.query,
      player: String(accountId),
    },
  })
}

type AnalysisTabKey = 'build' | 'coaching' | 'threats'

const groupMode = ref<'stage' | 'order'>('stage')

const activeTab = computed<AnalysisTabKey>({
  get: () => {
    const raw = String(route.query.tab ?? 'build')
    if (raw === 'coaching' && analysis.value?.coaching)
      return 'coaching'
    if (raw === 'threats')
      return 'threats'
    return 'build'
  },
  set: (tab: AnalysisTabKey) => {
    const nextQuery = { ...route.query }
    if (tab === 'build')
      delete nextQuery.tab
    else
      nextQuery.tab = tab
    router.replace({ query: nextQuery })
  },
})

const analysisTabs = computed(() => {
  const tabs: Array<{ value: AnalysisTabKey, label: string, badge?: number }> = [
    { value: 'build', label: 'Билд и закупка' },
  ]
  if (analysis.value?.coaching) {
    tabs.push({
      value: 'coaching',
      label: 'Коучинг',
      badge: analysis.value.coaching.topActions.length || undefined,
    })
  }
  tabs.push({
    value: 'threats',
    label: 'Угрозы и враги',
    badge: analysis.value?.insights.length || undefined,
  })
  return tabs
})

const shareCardUrl = computed(() => {
  if (!selectedAccountId.value)
    return null
  const params = new URLSearchParams({
    player: String(selectedAccountId.value),
  })
  if (selectedMinBadge.value)
    params.set('minBadge', String(selectedMinBadge.value))
  if (groupMode.value !== 'stage')
    params.set('group', groupMode.value)
  return `/match/${matchIdParam.value}/card?${params.toString()}`
})

const rosterErrorMessage = computed(() =>
  rosterError.value
    ? extractApiError(rosterError.value, 'Проверьте корректность Match ID и повторите попытку.')
    : '',
)

useHead(() => ({
  title: roster.value
    ? `Матч #${roster.value.matchId} - LOCK+`
    : 'Анализ матча - LOCK+',
}))
</script>

<template>
  <div class="container match-page">
    <!-- Compact Match Header -->
    <header class="match-bar">
      <div class="match-bar__info">
        <div class="match-bar__top">
          <UiButton to="/" variant="ghost" size="sm" class="match-bar__back">
            <ArrowLeft :size="14" :stroke-width="2" aria-hidden="true" />
            Назад
          </UiButton>
          <h1 class="match-bar__title">
            Матч #{{ roster?.matchId ?? matchIdParam }}
          </h1>
          <UiBadge v-if="roster?.matchRank" tone="neutral" size="md">
            <img
              v-if="roster.matchRank.imageUrl"
              :src="roster.matchRank.imageUrl"
              :alt="roster.matchRank.label"
              width="15"
              height="15"
            >
            {{ roster.matchRank.label }}
          </UiBadge>
        </div>

        <dl v-if="roster" class="match-bar__meta">
          <div class="match-bar__meta-item">
            <dt class="sr-only">
              Длительность
            </dt>
            <dd>
              <Clock :size="13" :stroke-width="2" aria-hidden="true" />
              <time :datetime="`PT${roster.durationS}S`">
                {{ formatDuration(roster.durationS) }}
              </time>
            </dd>
          </div>
          <div class="match-bar__meta-item">
            <dt class="sr-only">
              Победитель
            </dt>
            <dd
              class="match-bar__winner"
              :class="roster.winningTeam === 0 ? 'match-bar__winner--amber' : 'match-bar__winner--sapphire'"
            >
              <Trophy :size="13" :stroke-width="2" aria-hidden="true" />
              {{ formatTeamName(roster.winningTeam) }}
            </dd>
          </div>
        </dl>
      </div>

      <div class="match-bar__search">
        <MatchSearchForm
          :initial-match-id="matchIdParam"
          :loading="rosterStatus === 'pending'"
          compact
        />
      </div>
    </header>

    <!-- Loading Roster State -->
    <UiState
      v-if="rosterStatus === 'pending'"
      kind="loading"
      title="Загружаем состав матча..."
      :skeleton-lines="4"
    />

    <!-- Roster Error State -->
    <UiState
      v-else-if="rosterError"
      kind="error"
      title="Не удалось загрузить матч"
      :description="rosterErrorMessage"
    >
      <template #actions>
        <UiButton variant="secondary" size="sm" @click="refreshRoster()">
          <RefreshCw :size="14" :stroke-width="2" aria-hidden="true" />
          Повторить
        </UiButton>
      </template>
    </UiState>

    <!-- Step 1: No player selected -> Full 2-faction Roster -->
    <template v-else-if="roster && !selectedAccountId">
      <MatchRoster
        :players="roster.players"
        :winning-team="roster.winningTeam"
        :selected-account-id="selectedAccountId"
        @select="selectPlayer"
      />

      <UiState
        kind="info"
        title="Выберите героя выше"
        description="Откроется подробный разбор матча: оптимальный билд, 5-осевой коучинг, инвесты 4.8k и профиль угроз."
      >
        <template #icon>
          <Sparkles :size="18" :stroke-width="2" />
        </template>
      </UiState>
    </template>

    <!-- Step 2: Player selected -> 2-Column Tactical Workspace -->
    <div
      v-else-if="roster"
      class="workspace"
      :aria-busy="analysisLoading"
    >
      <aside class="workspace__rail" aria-label="Досье героя и выбор игрока">
        <HeroDossier
          v-if="analysis"
          :analysis="analysis"
          :loading="analysisLoading"
          layout="rail"
        >
          <template #controls>
            <UiSelect
              v-model="rankFilterModel"
              label="Ранг статистики"
              size="sm"
              block
              :disabled="analysisLoading"
              :options="rankFilterOptions"
            />
            <UiButton
              v-if="shareCardUrl"
              :to="shareCardUrl"
              variant="secondary"
              size="sm"
              block
            >
              <FileText :size="14" :stroke-width="2" aria-hidden="true" />
              Открыть PDF-отчёт
            </UiButton>
          </template>
        </HeroDossier>

        <MatchRoster
          :players="roster.players"
          :winning-team="roster.winningTeam"
          :selected-account-id="selectedAccountId"
          :loading-account-id="analysisLoading ? selectedAccountId : null"
          compact
          @select="selectPlayer"
        />
      </aside>

      <section class="workspace__main">
        <UiState
          v-if="analysisLoading"
          kind="loading"
          title="Собираем разбор матча: билд, коучинг и профиль угроз..."
          :skeleton-lines="6"
        />

        <UiState
          v-else-if="analysisError"
          kind="error"
          title="Ошибка анализа"
          :description="analysisError"
        >
          <template #actions>
            <UiButton variant="secondary" size="sm" @click="retryAnalysis">
              <RefreshCw :size="14" :stroke-width="2" aria-hidden="true" />
              Повторить
            </UiButton>
          </template>
        </UiState>

        <div v-else-if="analysis" class="workspace__stack">
          <UiSegmented
            v-model="activeTab"
            :options="analysisTabs"
            id-prefix="match-analysis"
            legend="Разделы разбора матча"
            variant="tabs"
            size="md"
          />

          <div
            v-if="activeTab === 'build'"
            id="match-analysis-panel-build"
            class="tab-panel"
            role="tabpanel"
            aria-labelledby="match-analysis-tab-build"
          >
            <BuildComparison
              :actual-build="analysis.actualBuild"
              :recommended-build="analysis.recommendedBuild"
              :purchase-order="analysis.purchaseOrder"
              :missed-high-impact-items="analysis.missedHighImpactItems"
              :initial-group-mode="groupMode"
              @update:group-mode="groupMode = $event"
            />

            <InvestmentComparison :investments="analysis.investments" />
          </div>

          <div
            v-else-if="activeTab === 'coaching' && analysis.coaching"
            id="match-analysis-panel-coaching"
            class="tab-panel"
            role="tabpanel"
            aria-labelledby="match-analysis-tab-coaching"
          >
            <CoachingOverview
              :coaching="analysis.coaching"
              :hero-name="analysis.player.hero.name"
            />
          </div>

          <div
            v-else
            id="match-analysis-panel-threats"
            class="tab-panel"
            role="tabpanel"
            aria-labelledby="match-analysis-tab-threats"
          >
            <ThreatProfileCard :threat="analysis.threatProfile" />

            <BuildInsights :insights="analysis.insights" />

            <EnemyItemsList :enemies="analysis.enemies" />
          </div>
        </div>
      </section>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.match-page {
  display: flex;
  flex-direction: column;
  gap: var(--space-lg);
}

.match-bar {
  display: flex;
  flex-direction: column;
  gap: var(--space-md);
  padding-bottom: var(--space-md);
  border-bottom: 1px solid var(--color-border-default);

  @include bp-md {
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
  }

  &__info {
    display: flex;
    flex-direction: column;
    gap: var(--space-2xs);
    min-width: 0;
  }

  &__top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-xs);
  }

  &__back {
    margin-left: calc(var(--space-sm) * -1);
  }

  &__title {
    font-family: var(--font-display);
    font-size: var(--text-xl);
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  &__meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-xs) var(--space-md);
    font-size: var(--text-xs);
    color: var(--color-text-secondary);
  }

  &__meta-item dd {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2xs);

    @include tabular-nums;
  }

  &__winner {
    font-family: var(--font-sans);
    font-weight: 600;

    &--amber {
      color: var(--color-team-amber-bright);
    }

    &--sapphire {
      color: var(--color-team-sapphire-bright);
    }
  }

  &__search {
    width: 100%;

    @include bp-md {
      max-width: 320px;
    }
  }
}

.workspace {
  display: grid;
  grid-template-columns: 1fr;
  gap: var(--space-lg);
  align-items: start;

  @include bp-lg {
    grid-template-columns: 300px minmax(0, 1fr);
  }

  &__rail {
    display: flex;
    flex-direction: column;
    gap: var(--space-md);

    @include bp-lg {
      position: sticky;
      top: var(--space-md);
      z-index: var(--z-sticky);
    }
  }

  &__main {
    min-width: 0;
    container-type: inline-size;
    container-name: workspace-main;
  }

  &__stack {
    display: flex;
    flex-direction: column;
    gap: var(--space-md);
  }
}

.tab-panel {
  display: flex;
  flex-direction: column;
  gap: var(--space-lg);
}
</style>
