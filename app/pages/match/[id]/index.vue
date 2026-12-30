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

const rosterViewMode = ref<'teams' | 'table'>('teams')
const rosterViewOptions = [
  { value: 'teams', label: 'Команды' },
  { value: 'table', label: 'Таблица' },
]

const groupMode = ref<'stage' | 'order'>('stage')

const activeTab = computed<AnalysisTabKey>({
  get: () => {
    const raw = route.query.tab
      ? String(route.query.tab)
      : null
    if (raw === 'build')
      return 'build'
    if (raw === 'threats')
      return 'threats'
    if (raw === 'coaching' && analysis.value?.coaching)
      return 'coaching'
    return analysis.value?.coaching
      ? 'coaching'
      : 'build'
  },
  set: (tab: AnalysisTabKey) => {
    const defaultTab: AnalysisTabKey = analysis.value?.coaching
      ? 'coaching'
      : 'build'
    const nextQuery = { ...route.query }
    if (tab === defaultTab)
      delete nextQuery.tab
    else
      nextQuery.tab = tab
    router.replace({ query: nextQuery })
  },
})

const promotedActionIds = computed(() =>
  analysis.value?.coaching?.topActions.map(a => a.id) ?? [],
)

const actionableInsightsCount = computed(() =>
  analysis.value?.insights.filter(i => i.severity !== 'low').length ?? 0,
)

const analysisTabs = computed(() => {
  const tabs: Array<{ value: AnalysisTabKey, label: string, badge?: number }> = []
  if (analysis.value?.coaching) {
    tabs.push({
      value: 'coaching',
      label: 'Коучинг',
      badge: analysis.value.coaching.topActions.length || undefined,
    })
  }
  tabs.push(
    {
      value: 'threats',
      label: 'Угрозы и враги',
      badge: actionableInsightsCount.value || undefined,
    },
    { value: 'build', label: 'Билд и закупка' },
  )
  return tabs
})

useHead(() => ({
  title: roster.value
    ? `Дело #${roster.value.matchId} - LOCK+`
    : 'Анализ матча - LOCK+',
}))
</script>

<template>
  <div class="container match-page">
    <!-- Case Passport Header -->
    <header class="match-bar">
      <div class="match-bar__top">
        <div class="match-bar__title-group">
          <h1 class="match-bar__title">
            Дело #{{ roster?.matchId ?? matchIdParam }}
          </h1>
        </div>

        <div v-if="roster?.matchRank" class="match-bar__rank-seal">
          <span v-if="roster.matchRank.imageUrl" class="match-bar__rank-medallion">
            <img
              :src="roster.matchRank.imageUrl"
              alt=""
              aria-hidden="true"
              width="20"
              height="20"
            >
          </span>
          <span class="match-bar__rank-copy">
            <span class="match-bar__rank-eyebrow">СРЕДНИЙ РАНГ</span>
            <strong class="match-bar__rank-label">{{ roster.matchRank.label }}</strong>
          </span>
        </div>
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
            <Clock :size="13" :stroke-width="2.1" aria-hidden="true" />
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
    </header>

    <!-- Loading Roster State (geometry-matched skeleton -> 0 CLS) -->
    <UiState
      v-if="rosterLoading"
      kind="loading"
      skeleton-variant="overview"
      title="Загружаем обзор матча и статистику игроков..."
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

    <!-- Step 1: No player selected -> Unified Match Overview -->
    <template v-else-if="roster && !selectedAccountId">
      <template v-if="roster.overview">
        <UiPanel
          title="Состав и оценки матча"
          subtitle="Кликните по игроку, чтобы открыть коучинг, профиль угроз и разбор билда"
          caption="СОСТАВ"
          heading-id="match-roster-heading"
        >
          <template #actions>
            <UiSegmented
              v-model="rosterViewMode"
              :options="rosterViewOptions"
              legend="Формат отображения состава матча"
              size="sm"
            />
          </template>

          <MatchRoster
            v-if="rosterViewMode === 'teams'"
            :players="roster.players"
            :winning-team="roster.winningTeam"
            :selected-account-id="selectedAccountId"
            :ratings="roster.overview.ratings"
            embedded
            @select="selectPlayer"
          />

          <MatchScoreboard
            v-else
            :overview="roster.overview"
            :players="roster.players"
            embedded
            @select-player="selectPlayer"
          />
        </UiPanel>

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
      </template>

      <template v-else>
        <MatchRoster
          :players="roster.players"
          :winning-team="roster.winningTeam"
          :selected-account-id="selectedAccountId"
          @select="selectPlayer"
        />

        <UiState
          kind="info"
          title="Выберите героя выше"
          description="Откроется подробный разбор матча: коучинг, оптимальный билд, инвесты 4.8k и профиль угроз."
        >
          <template #icon>
            <Sparkles :size="18" :stroke-width="2" />
          </template>
        </UiState>
      </template>
    </template>

    <!-- Step 2: Player selected -> 2-Column Dossier & Folder Tabs Workspace -->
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
          v-if="analysisLoading && !analysis"
          kind="loading"
          skeleton-variant="workspace"
          title="Загружаем разбор героя: коучинг, профиль угроз и билд..."
        />

        <UiState
          v-else-if="analysisError && !analysis"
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

        <div
          v-else-if="analysis"
          class="workspace__stack"
          :class="{ 'workspace__stack--busy': analysisLoading }"
        >
          <UiState
            v-if="analysisError"
            kind="error"
            title="Не удалось обновить анализ"
            :description="analysisError"
          >
            <template #actions>
              <UiButton variant="secondary" size="sm" @click="retryAnalysis">
                <RefreshCw :size="14" :stroke-width="2" aria-hidden="true" />
                Повторить
              </UiButton>
            </template>
          </UiState>

          <div class="folder-deck">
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
                :special-items="analysis.specialItems"
                :is-brawl-mode="analysis.coaching?.isBrawlMode"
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

              <ThreatInsights
                :insights="analysis.insights"
                :promoted-ids="promotedActionIds"
              />

              <ThreatEnemyItems :enemies="analysis.enemies" />
            </div>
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
  @include comic-panel(var(--shadow-ink-md));

  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
  padding: var(--space-md) var(--space-lg);
  border-top: 3px solid var(--color-border-brass);

  &__top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-sm);
  }

  &__title-group {
    display: flex;
    flex-direction: column;
    gap: var(--space-3xs);
    min-width: 0;
  }

  &__title {
    @include type-page-title;

    font-variant-numeric: tabular-nums;
  }

  &__rank-seal {
    display: inline-flex;
    align-items: center;
    gap: var(--space-xs);
    padding: var(--space-2xs) var(--space-sm) var(--space-2xs) var(--space-2xs);
    background: var(--color-bg-elevated);
    border: var(--border-ink);
    border-radius: var(--radius-xs);
    box-shadow: var(--shadow-ink-xs);
  }

  &__rank-medallion {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    background: var(--color-art-well);
    border: 1px solid var(--color-border-ink);
    border-radius: var(--radius-xs);
    flex-shrink: 0;
  }

  &__rank-copy {
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  &__rank-eyebrow {
    font-family: var(--font-mono);
    font-size: var(--text-2xs);
    line-height: 1.1;
    color: var(--color-text-muted);
    letter-spacing: 0.06em;
  }

  &__rank-label {
    font-size: var(--text-xs);
    font-weight: 600;
    line-height: 1.2;
    color: var(--color-text-primary);
  }

  &__meta {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: var(--space-sm) var(--space-lg);
    padding-top: var(--space-sm);
    border-top: 1px solid var(--color-border-subtle);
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
      font-weight: 600;

      @include tabular-nums;
    }
  }

  &__winner {
    gap: var(--space-xs);
    font-family: var(--font-sans);

    &--amber {
      color: var(--color-team-amber-text);
    }

    &--sapphire {
      color: var(--color-team-sapphire-text);
    }
  }
}

.workspace {
  display: grid;
  grid-template-columns: 1fr;
  gap: var(--space-lg);
  align-items: start;

  @include bp-lg {
    grid-template-columns: 312px minmax(0, 1fr);
  }

  &__rail {
    display: flex;
    flex-direction: column;
    gap: var(--space-md);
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
    transition: opacity var(--transition-fast);

    &--busy {
      opacity: 0.62;
      pointer-events: none;
    }
  }
}

.folder-deck {
  display: flex;
  flex-direction: column;
}

.tab-panel {
  display: flex;
  flex-direction: column;
  gap: var(--space-lg);
  padding-top: var(--space-md);
}
</style>
