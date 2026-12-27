<script setup lang="ts">
import type { MatchOverviewInteractions, MatchRosterResponse } from '~~/shared/types/deadlock'
import { Clock, LayoutDashboard, RefreshCw, Sparkles } from '@lucide/vue'
import {
  DEFAULT_FALLBACK_MIN_BADGE,
  DEFAULT_FALLBACK_RANK_LABEL,
  quantizeBadgeToTier,
  RANK_FILTER_PRESETS,
} from '~~/shared/analyzer/ranks'
import { isAbortError } from '~~/shared/utils/abort'
import { loadMatchReplay, loadMatchRosterAndOverview } from '~/services/deadlock/orchestrator'
import { extractApiError, formatDuration, formatMatchDateTime, formatMatchMode } from '~/utils/formatters'

const route = useRoute()
const router = useRouter()
const { record } = useRecentMatches()

const matchIdParam = computed(() => String(route.params.id ?? ''))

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

const roster = shallowRef<MatchRosterResponse | null>(null)
const rosterLoading = ref(false)
const rosterError = ref<string | null>(null)

let rosterAbortController: AbortController | null = null
let rosterSeq = 0

function cancelRosterRequest() {
  if (rosterAbortController) {
    rosterAbortController.abort()
    rosterAbortController = null
  }
}

async function fetchRosterNow(id: string) {
  cancelRosterRequest()
  if (!id) {
    roster.value = null
    rosterError.value = 'Не указан Match ID.'
    rosterLoading.value = false
    return
  }

  const seq = ++rosterSeq
  const controller = new AbortController()
  rosterAbortController = controller
  rosterLoading.value = true
  rosterError.value = null

  try {
    const data = await loadMatchRosterAndOverview(id, controller.signal)
    if (seq !== rosterSeq)
      return
    roster.value = data
    rosterLoading.value = false
  }
  catch (err: unknown) {
    if (seq !== rosterSeq || isAbortError(err))
      return
    roster.value = null
    rosterError.value = extractApiError(err, 'Проверьте корректность Match ID и повторите попытку.')
    rosterLoading.value = false
  }
  finally {
    if (rosterAbortController === controller)
      rosterAbortController = null
  }
}

function refreshRoster() {
  void fetchRosterNow(matchIdParam.value)
}

watch(
  matchIdParam,
  (id) => {
    roster.value = null
    void fetchRosterNow(id)
  },
  { immediate: true },
)

const analysisEnabled = computed(() => !rosterError.value)

const {
  analysis,
  loading: analysisLoading,
  error: analysisError,
  retry: retryAnalysis,
} = useMatchAnalysis({
  matchId: matchIdParam,
  accountId: selectedAccountId,
  minBadge: selectedMinBadge,
  enabled: analysisEnabled,
})

watch(
  () => roster.value?.matchId,
  (id) => {
    if (id)
      record(String(id))
  },
  { immediate: true },
)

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

const matchStartIso = computed<string | null>(() => {
  const startTime = roster.value?.startTime
  if (typeof startTime !== 'number' || !Number.isFinite(startTime) || startTime <= 0)
    return null
  const date = new Date(startTime * 1000)
  if (Number.isNaN(date.getTime()))
    return null
  return date.toISOString()
})

const dossierPlayerRating = computed(() => {
  const id = analysis.value?.player.accountId ?? null
  const ratings = roster.value?.overview?.ratings
  if (id === null || !ratings)
    return null
  return ratings.find(r => r.accountId === id) ?? null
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

function backToOverview() {
  const nextQuery = { ...route.query }
  delete nextQuery.player
  delete nextQuery.tab
  router.replace({ query: nextQuery })
}

const focusedWindow = ref<{ startTimeS: number, endTimeS: number, view?: 'timeline' | 'economy' } | null>(null)
const timelineAnchor = ref<HTMLElement | null>(null)

const replayData = shallowRef<MatchOverviewInteractions | null>(null)
const replayLoading = ref(false)
const replayError = ref<string | null>(null)
const loadedReplayMatchId = ref<string | null>(null)

let replayAbortController: AbortController | null = null
let replaySeq = 0

function cancelReplayRequest() {
  if (replayAbortController) {
    replayAbortController.abort()
    replayAbortController = null
  }
}

async function fetchReplayNow(id: string) {
  cancelReplayRequest()
  const seq = ++replaySeq
  const controller = new AbortController()
  replayAbortController = controller
  replayLoading.value = true
  replayError.value = null

  try {
    const data = await loadMatchReplay(id, controller.signal)
    if (seq !== replaySeq)
      return
    replayData.value = data
    loadedReplayMatchId.value = id
    replayLoading.value = false
  }
  catch (err: unknown) {
    if (seq !== replaySeq || isAbortError(err))
      return
    replayData.value = null
    loadedReplayMatchId.value = null
    replayError.value = extractApiError(err, 'Не удалось построить реплей матча.')
    replayLoading.value = false
  }
  finally {
    if (replayAbortController === controller)
      replayAbortController = null
  }
}

function retryReplay() {
  if (roster.value)
    void fetchReplayNow(String(roster.value.matchId))
}

watch(
  [
    matchIdParam,
    () => roster.value?.matchId ?? null,
    selectedAccountId,
  ],
  ([id, rosterMatchId, playerId]) => {
    const canonicalId = rosterMatchId !== null
      ? String(rosterMatchId)
      : null
    if (loadedReplayMatchId.value !== null && loadedReplayMatchId.value !== canonicalId) {
      cancelReplayRequest()
      replayData.value = null
      replayError.value = null
      replayLoading.value = false
      loadedReplayMatchId.value = null
    }
    if (
      canonicalId !== null
      && Number(id) === rosterMatchId
      && playerId === null
      && loadedReplayMatchId.value !== canonicalId
      && !replayLoading.value
      && !replayError.value
    ) {
      void fetchReplayNow(canonicalId)
    }
  },
  { immediate: true },
)

watch(matchIdParam, () => {
  focusedWindow.value = null
})

onBeforeUnmount(() => {
  cancelRosterRequest()
  cancelReplayRequest()
})

function handleFocusWindow(payload: { startTimeS: number, endTimeS: number, view?: 'timeline' | 'economy' }) {
  focusedWindow.value = { ...payload }
  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
  timelineAnchor.value?.scrollIntoView({
    behavior: reduceMotion ? 'auto' : 'smooth',
    block: 'nearest',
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
          <h1 class="match-bar__title">
            Матч #{{ roster?.matchId ?? matchIdParam }}
          </h1>
          <UiBadge v-if="roster?.matchRank" tone="neutral" size="md">
            <img
              v-if="roster.matchRank.imageUrl"
              :src="roster.matchRank.imageUrl"
              alt=""
              aria-hidden="true"
              width="15"
              height="15"
            >
            {{ roster.matchRank.label }}
          </UiBadge>
        </div>

        <dl v-if="roster" class="match-bar__meta">
          <div class="match-bar__meta-item">
            <dt>Режим</dt>
            <dd>{{ formatMatchMode(roster.gameMode, roster.matchMode) }}</dd>
          </div>
          <div v-if="matchStartIso" class="match-bar__meta-item">
            <dt>Сыгран</dt>
            <dd>
              <time :datetime="matchStartIso">
                {{ formatMatchDateTime(roster.startTime) }}
              </time>
            </dd>
          </div>
          <div class="match-bar__meta-item">
            <dt>Длительность</dt>
            <dd>
              <Clock :size="13" :stroke-width="2" aria-hidden="true" />
              <time :datetime="`PT${roster.durationS}S`">
                {{ formatDuration(roster.durationS) }}
              </time>
            </dd>
          </div>
          <div class="match-bar__meta-item">
            <dt>Победитель</dt>
            <dd
              class="match-bar__winner"
              :class="roster.winningTeam === 0 ? 'match-bar__winner--amber' : 'match-bar__winner--sapphire'"
            >
              <TeamLogo :team="roster.winningTeam" size="sm" />
            </dd>
          </div>
        </dl>
      </div>
    </header>

    <!-- Loading Roster State -->
    <UiState
      v-if="rosterLoading"
      kind="loading"
      title="Загружаем состав матча..."
      :skeleton-lines="4"
    />

    <!-- Roster Error State -->
    <UiState
      v-else-if="rosterError"
      kind="error"
      title="Не удалось загрузить матч"
      :description="rosterError"
    >
      <template #actions>
        <UiButton variant="secondary" size="sm" @click="refreshRoster()">
          <RefreshCw :size="14" :stroke-width="2" aria-hidden="true" />
          Повторить
        </UiButton>
      </template>
    </UiState>

    <!-- Step 1: No player selected -> Full Match Overview Dashboard -->
    <template v-else-if="roster && !selectedAccountId">
      <MatchRoster
        :players="roster.players"
        :winning-team="roster.winningTeam"
        :selected-account-id="selectedAccountId"
        :ratings="roster.overview?.ratings"
        @select="selectPlayer"
      />

      <template v-if="roster.overview">
        <MatchVerdictPanel
          :overview="roster.overview"
          :players="roster.players"
          :winning-team="roster.winningTeam"
          @select-player="selectPlayer"
          @focus-window="handleFocusWindow"
        />

        <div ref="timelineAnchor">
          <MatchTimelineChart
            :overview="roster.overview"
            :focused-window="focusedWindow"
          />
        </div>

        <MatchReplayPanel
          :interactions="replayData"
          :loading="replayLoading"
          :error="replayError"
          :players="roster.players"
          :duration-s="roster.durationS"
          :focused-window="focusedWindow"
          @select-player="selectPlayer"
          @retry="retryReplay"
        />

        <MatchScoreboard
          :overview="roster.overview"
          :players="roster.players"
          @select-player="selectPlayer"
        />
      </template>

      <UiState
        v-else
        kind="info"
        title="Выберите героя выше"
        description="Откроется подробный разбор матча: оптимальный билд, 6-осевой коучинг, инвесты 4.8k и профиль угроз."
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
        <UiButton
          variant="secondary"
          size="sm"
          block
          @click="backToOverview"
        >
          <LayoutDashboard :size="14" :stroke-width="2" aria-hidden="true" />
          Обзор матча
        </UiButton>

        <MatchHeroDossier
          v-if="analysis"
          :analysis="analysis"
          :rating="dossierPlayerRating"
          :loading="analysisLoading"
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
          </template>
        </MatchHeroDossier>

        <MatchRoster
          :players="roster.players"
          :winning-team="roster.winningTeam"
          :selected-account-id="selectedAccountId"
          :ratings="roster.overview?.ratings"
          :loading-account-id="analysisLoading ? selectedAccountId : null"
          compact
          @select="selectPlayer"
        />
      </aside>

      <div class="workspace__main">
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

            <BuildInvestments :investments="analysis.investments" />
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
            <ThreatProfile :threat="analysis.threatProfile" />

            <ThreatInsights :insights="analysis.insights" />

            <ThreatEnemyItems :enemies="analysis.enemies" />
          </div>
        </div>
      </div>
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

  &__title {
    font-family: var(--font-display);
    font-size: var(--text-xl);
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  &__meta {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: var(--space-sm) var(--space-lg);
    margin-top: var(--space-2xs);
    color: var(--color-text-primary);
  }

  &__meta-item {
    display: flex;
    flex-direction: column;
    gap: var(--space-3xs);

    dt {
      @include eyebrow-label;
    }

    dd {
      display: inline-flex;
      align-items: center;
      gap: var(--space-2xs);
      min-height: 28px;
      font-size: var(--text-sm);
      font-weight: 500;

      @include tabular-nums;
    }
  }

  &__winner {
    gap: var(--space-xs);
    font-family: var(--font-sans);
    font-weight: 600;

    &--amber {
      color: var(--color-team-amber);
    }

    &--sapphire {
      color: var(--color-team-sapphire);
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
