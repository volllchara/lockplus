<script setup lang="ts">
import type { MatchOverviewInteractions, MatchRosterResponse } from '~~/shared/types/deadlock'
import { Clock, LayoutDashboard, RefreshCw, Sparkles } from '@lucide/vue'
import {
  DEFAULT_FALLBACK_MIN_BADGE,
  DEFAULT_FALLBACK_RANK_LABEL,
  quantizeBadgeToTier,
  RANK_FILTER_PRESETS,
} from '~~/shared/analyzer/ranks'
import { DeadlockClientError } from '~/services/deadlock/api'
import { loadMatchReplay, loadMatchRosterAndOverview } from '~/services/deadlock/orchestrator'
import {
  formatDuration,
  formatMatchDateTime,
  formatMatchIsoDateTime,
  formatMatchMode,
  scrollIntoViewRespectingMotion,
} from '~/utils/formatters'

const route = useRoute()
const router = useRouter()
const { t } = useI18n()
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

const rosterReq = useAbortableRequest<MatchRosterResponse>()
const {
  data: roster,
  loading: rosterLoading,
  error: rosterError,
  retryable: rosterErrorRetryable,
} = rosterReq

function fetchRosterNow(id: string) {
  if (!id) {
    rosterReq.reset()
    rosterError.value = t('match.page.missingIdError')
    rosterErrorRetryable.value = false
    return
  }
  void rosterReq.run(
    signal => loadMatchRosterAndOverview(id, signal),
    {
      fallbackError: t('match.page.rosterErrorFallback'),
      clearDataOnError: true,
      onError: (err) => {
        if (err instanceof DeadlockClientError && (err.statusCode === 404 || err.statusCode === 400)) {
          showError(createError({
            statusCode: 404,
            statusMessage: t('match.page.notFoundStatus'),
            fatal: true,
          }))
        }
      },
    },
  )
}

function refreshRoster() {
  fetchRosterNow(matchIdParam.value)
}

watch(
  matchIdParam,
  (id) => {
    roster.value = null
    fetchRosterNow(id)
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
    {
      value: '',
      label: t('match.page.averageRankOption', { rank: avgRankLabel }),
    },
    ...presets.map(preset => ({
      value: String(preset.badge),
      label: preset.label,
    })),
  ]
})

const matchStartIso = computed<string | null>(() => {
  const startTime = roster.value?.startTime
  return typeof startTime === 'number'
    ? (formatMatchIsoDateTime(startTime) ?? null)
    : null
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

const replayReq = useAbortableRequest<MatchOverviewInteractions>()
const {
  data: replayData,
  loading: replayLoading,
  error: replayError,
} = replayReq
const loadedReplayMatchId = ref<string | null>(null)

function fetchReplayNow(id: string) {
  void replayReq.run(
    signal => loadMatchReplay(id, signal),
    {
      fallbackError: t('match.page.replayErrorFallback'),
      clearDataOnError: true,
      onSuccess: () => {
        loadedReplayMatchId.value = id
      },
      onError: () => {
        loadedReplayMatchId.value = null
      },
    },
  )
}

function retryReplay() {
  if (roster.value)
    fetchReplayNow(String(roster.value.matchId))
}

const replayTargetId = computed(() =>
  roster.value && selectedAccountId.value === null
    ? String(roster.value.matchId)
    : null,
)

watch(matchIdParam, () => {
  focusedWindow.value = null
  replayReq.reset()
  loadedReplayMatchId.value = null
})

watch(
  replayTargetId,
  (targetId) => {
    if (
      targetId !== null
      && loadedReplayMatchId.value !== targetId
      && !replayLoading.value
      && !replayError.value
    ) {
      fetchReplayNow(targetId)
    }
  },
  { immediate: true },
)

function handleFocusWindow(payload: { startTimeS: number, endTimeS: number, view?: 'timeline' | 'economy' }) {
  focusedWindow.value = { ...payload }
  scrollIntoViewRespectingMotion(timelineAnchor.value, 'nearest')
}

type AnalysisTabKey = 'build' | 'coaching' | 'threats'

const rosterViewMode = ref<'teams' | 'table'>('teams')
const rosterViewOptions = computed(() => [
  {
    value: 'teams',
    label: t('match.page.viewTeams'),
  },
  {
    value: 'table',
    label: t('match.page.viewTable'),
  },
])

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
      label: t('match.page.tabCoaching'),
      badge: analysis.value.coaching.topActions.length || undefined,
    })
  }
  tabs.push(
    {
      value: 'threats',
      label: t('match.page.tabThreats'),
      badge: actionableInsightsCount.value || undefined,
    },
    {
      value: 'build',
      label: t('match.page.tabBuild'),
    },
  )
  return tabs
})

useHead(() => ({
  title: roster.value
    ? t('match.page.titleWithId', { id: roster.value.matchId })
    : t('match.page.defaultTitle'),
}))
</script>

<template>
  <div class="container match-page">
    <!-- Case Passport Header -->
    <header class="match-bar">
      <div class="match-bar__top">
        <div class="match-bar__title-group">
          <h1 class="match-bar__title">
            {{ t('match.page.heading', { id: roster?.matchId ?? matchIdParam }) }}
          </h1>
        </div>

        <RankBadge
          v-if="roster?.matchRank"
          :rank="roster.matchRank"
          size="md"
          variant="seal"
          :eyebrow="roster.matchRankSource === 'current' ? t('match.page.rankEyebrowCurrent') : t('match.page.rankEyebrowAverage')"
          :title="roster.matchRankSource === 'current'
            ? t('match.page.rankTitleCurrent', { label: roster.matchRank.label })
            : t('match.page.rankTitleAverage', { label: roster.matchRank.label })"
        />
      </div>

      <dl v-if="roster" class="match-bar__meta">
        <div class="match-bar__meta-item">
          <dt>{{ t('match.page.metaMode') }}</dt>
          <dd>{{ formatMatchMode(roster.gameMode, roster.matchMode) }}</dd>
        </div>
        <div v-if="roster.rankRange" class="match-bar__meta-item">
          <dt>{{ t('match.page.metaRankRange') }}</dt>
          <dd class="match-bar__rank-range">
            <RankBadge :rank="roster.rankRange.min" size="xs" variant="inline" />
            <span class="match-bar__range-sep" aria-hidden="true">-</span>
            <RankBadge :rank="roster.rankRange.max" size="xs" variant="inline" />
          </dd>
        </div>
        <div v-if="matchStartIso" class="match-bar__meta-item">
          <dt>{{ t('match.page.metaPlayedAt') }}</dt>
          <dd>
            <time :datetime="matchStartIso">
              {{ formatMatchDateTime(roster.startTime) }}
            </time>
          </dd>
        </div>
        <div class="match-bar__meta-item">
          <dt>{{ t('match.page.metaDuration') }}</dt>
          <dd>
            <Clock :size="13" :stroke-width="2.1" aria-hidden="true" />
            <time :datetime="`PT${roster.durationS}S`">
              {{ formatDuration(roster.durationS) }}
            </time>
          </dd>
        </div>
        <div class="match-bar__meta-item">
          <dt>{{ t('match.page.metaWinner') }}</dt>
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
      :title="t('match.page.loadingOverview')"
    />

    <!-- Roster Error State -->
    <UiState
      v-else-if="rosterError"
      kind="error"
      :title="t('match.page.errorTitle')"
      :description="rosterError"
    >
      <template #actions>
        <UiButton
          v-if="rosterErrorRetryable"
          variant="secondary"
          size="sm"
          @click="refreshRoster()"
        >
          <RefreshCw :size="14" :stroke-width="2" aria-hidden="true" />
          {{ t('actions.retry') }}
        </UiButton>
        <UiButton to="/" variant="ghost" size="sm">
          {{ t('actions.backToSearch') }}
        </UiButton>
      </template>
    </UiState>

    <!-- Step 1: No player selected -> Unified Match Overview -->
    <template v-else-if="roster && !selectedAccountId">
      <template v-if="roster.overview">
        <UiPanel
          :title="t('match.page.rosterPanelTitle')"
          :subtitle="t('match.page.rosterPanelSubtitle')"
          :caption="t('match.page.rosterPanelCaption')"
          heading-id="match-roster-heading"
        >
          <template #actions>
            <UiSegmented
              v-model="rosterViewMode"
              :options="rosterViewOptions"
              :legend="t('match.page.rosterViewLegend')"
              size="sm"
            />
          </template>

          <MatchRoster
            v-if="rosterViewMode === 'teams'"
            :players="roster.players"
            :winning-team="roster.winningTeam"
            :selected-account-id="selectedAccountId"
            :ratings="roster.overview.ratings"
            :team-ranks="roster.teamRanks"
            embedded
            @select="selectPlayer"
          />

          <MatchScoreboard
            v-else
            :overview="roster.overview"
            :players="roster.players"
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
          :team-ranks="roster.teamRanks"
          @select="selectPlayer"
        />

        <UiState
          kind="info"
          :title="t('match.page.selectHeroTitle')"
          :description="t('match.page.selectHeroDesc')"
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
      <aside class="workspace__rail" :aria-label="t('match.page.railAria')">
        <UiButton
          variant="secondary"
          size="sm"
          block
          @click="backToOverview"
        >
          <LayoutDashboard :size="14" :stroke-width="2" aria-hidden="true" />
          {{ t('actions.backToOverview') }}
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
              :label="t('match.page.rankFilterLabel')"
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
          :title="t('match.page.loadingHero')"
        />

        <UiState
          v-else-if="analysisError && !analysis"
          kind="error"
          :title="t('match.page.analysisErrorTitle')"
          :description="analysisError"
        >
          <template #actions>
            <UiButton variant="secondary" size="sm" @click="retryAnalysis">
              <RefreshCw :size="14" :stroke-width="2" aria-hidden="true" />
              {{ t('actions.retry') }}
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
            :title="t('match.page.analysisRefreshErrorTitle')"
            :description="analysisError"
          >
            <template #actions>
              <UiButton variant="secondary" size="sm" @click="retryAnalysis">
                <RefreshCw :size="14" :stroke-width="2" aria-hidden="true" />
                {{ t('actions.retry') }}
              </UiButton>
            </template>
          </UiState>

          <div class="folder-deck">
            <UiSegmented
              v-model="activeTab"
              :options="analysisTabs"
              id-prefix="match-analysis"
              :legend="t('match.page.tabsLegend')"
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
                v-model:group-mode="groupMode"
                :actual-build="analysis.actualBuild"
                :recommended-build="analysis.recommendedBuild"
                :purchase-order="analysis.purchaseOrder"
                :missed-high-impact-items="analysis.missedHighImpactItems"
                :special-items="analysis.specialItems"
                :is-brawl-mode="analysis.coaching?.isBrawlMode"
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

  &__rank-range {
    gap: var(--space-2xs);
  }

  &__range-sep {
    color: var(--color-text-muted);
    font-family: var(--font-mono);
    font-size: var(--text-xs);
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
