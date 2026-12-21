<script setup lang="ts">
import type { MatchRosterResponse } from '~~/server/api/match/[id].get'
import type { MatchBuildAnalysis } from '~~/shared/types/deadlock'
import { ArrowLeft, Clock, FileText, RefreshCw, Sparkles, Trophy, Users } from '@lucide/vue'
import { DEFAULT_FALLBACK_RANK_LABEL, RANK_FILTER_PRESETS } from '~~/shared/analyzer/ranks'
import { formatDuration, formatSoulsExact, formatTeamName } from '~/utils/formatters'

const route = useRoute()
const router = useRouter()

const matchIdParam = computed(() => String(route.params.id ?? ''))

const {
  data: roster,
  status: rosterStatus,
  error: rosterError,
  refresh: refreshRoster,
} = await useFetch<MatchRosterResponse>(() => `/api/match/${matchIdParam.value}`, {
  watch: [matchIdParam],
})

const selectedAccountId = computed<number | null>(() => {
  const fromQuery = Number(route.query.player)
  if (Number.isInteger(fromQuery) && fromQuery > 0) {
    return fromQuery
  }
  return null
})

const selectedMinBadge = computed<number | null>(() => {
  const fromQuery = Number(route.query.minBadge)
  if (Number.isInteger(fromQuery) && fromQuery >= 11 && fromQuery <= 116) {
    return fromQuery
  }
  return null
})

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
    if (value) {
      nextQuery.minBadge = value
    }
    else {
      delete nextQuery.minBadge
    }
    router.replace({ query: nextQuery })
  },
})

const rankFilterOptions = computed(() => {
  const avgLabel = roster.value?.matchRank
    ? `Аверага (${roster.value.matchRank.label}+)`
    : `Аверага (${DEFAULT_FALLBACK_RANK_LABEL}+)`

  return [
    { value: '', label: avgLabel },
    ...RANK_FILTER_PRESETS.map(preset => ({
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

const activeTab = ref<'build' | 'coaching' | 'threats'>('build')
const groupMode = ref<'category' | 'stage' | 'order'>('category')
const analysis = ref<MatchBuildAnalysis | null>(null)
const analysisLoading = ref(false)
const analysisError = ref<string | null>(null)

const analysisTabs = computed(() => [
  { value: 'build', label: 'Билд и закупка' },
  {
    value: 'coaching',
    label: 'Коучинг',
    badge: analysis.value?.coaching?.topActions.length || undefined,
  },
  {
    value: 'threats',
    label: 'Угрозы и враги',
    badge: analysis.value?.insights.length || undefined,
  },
])

const shareCardUrl = computed(() => {
  if (!selectedAccountId.value)
    return null
  const params = new URLSearchParams({
    player: String(selectedAccountId.value),
  })
  if (selectedMinBadge.value)
    params.set('minBadge', String(selectedMinBadge.value))
  if (groupMode.value !== 'category')
    params.set('group', groupMode.value)
  return `/match/${matchIdParam.value}/card?${params.toString()}`
})

const analysisCache = new Map<string, MatchBuildAnalysis>()

let activeAbortController: AbortController | null = null
let debounceTimer: ReturnType<typeof setTimeout> | null = null
let requestSeq = 0

function isClientAbort(err: unknown): boolean {
  if (typeof err !== 'object' || err === null)
    return false
  const e = err as { name?: unknown, cause?: { name?: unknown } }
  return e.name === 'AbortError' || e.cause?.name === 'AbortError'
}

function extractAnalysisError(err: unknown): string {
  const e = err as { data?: { statusMessage?: string }, statusMessage?: string } | null
  return e?.data?.statusMessage || e?.statusMessage || 'Не удалось выполнить анализ билда.'
}

function cancelPendingAnalysis() {
  if (debounceTimer) {
    clearTimeout(debounceTimer)
    debounceTimer = null
  }
  if (activeAbortController) {
    activeAbortController.abort()
    activeAbortController = null
  }
}

async function fetchAnalysisNow(matchId: string, accountId: number, minBadge: number | null) {
  const cacheKey = `${matchId}:${accountId}:${minBadge ?? 'auto'}`
  const cached = analysisCache.get(cacheKey)
  if (cached) {
    analysis.value = cached
    analysisError.value = null
    analysisLoading.value = false
    return
  }

  const seq = ++requestSeq
  const controller = new AbortController()
  activeAbortController = controller
  analysisLoading.value = true
  analysisError.value = null

  try {
    const query: Record<string, string | number> = { player: accountId }
    if (minBadge)
      query.minBadge = minBadge

    const result = await $fetch<MatchBuildAnalysis>(`/api/match/${matchId}/analyze`, {
      query,
      signal: controller.signal,
    })

    if (seq !== requestSeq)
      return
    analysisCache.set(cacheKey, result)
    analysis.value = result
    analysisLoading.value = false
  }
  catch (err: unknown) {
    if (seq !== requestSeq || isClientAbort(err))
      return
    analysisError.value = extractAnalysisError(err)
    analysisLoading.value = false
  }
  finally {
    if (activeAbortController === controller) {
      activeAbortController = null
    }
  }
}

if (matchIdParam.value && selectedAccountId.value) {
  const initialKey = `analysis-ssr-${matchIdParam.value}-${selectedAccountId.value}-${selectedMinBadge.value ?? 'auto'}`
  const { data: initialData, error: initialErr } = await useAsyncData<MatchBuildAnalysis | null>(
    initialKey,
    async () => {
      if (!matchIdParam.value || !selectedAccountId.value)
        return null
      const query: Record<string, string | number> = { player: selectedAccountId.value }
      if (selectedMinBadge.value)
        query.minBadge = selectedMinBadge.value
      return await $fetch<MatchBuildAnalysis>(`/api/match/${matchIdParam.value}/analyze`, { query })
    },
  )
  if (initialData.value) {
    const cacheKey = `${matchIdParam.value}:${selectedAccountId.value}:${selectedMinBadge.value ?? 'auto'}`
    analysisCache.set(cacheKey, initialData.value)
    analysis.value = initialData.value
  }
  else if (initialErr.value) {
    analysisError.value = extractAnalysisError(initialErr.value)
  }
}

watch(
  [matchIdParam, selectedAccountId, selectedMinBadge],
  ([matchId, accountId, minBadge]) => {
    cancelPendingAnalysis()
    if (!matchId || !accountId) {
      analysis.value = null
      analysisError.value = null
      analysisLoading.value = false
      return
    }

    const cacheKey = `${matchId}:${accountId}:${minBadge ?? 'auto'}`
    const cached = analysisCache.get(cacheKey)
    if (cached) {
      analysis.value = cached
      analysisError.value = null
      analysisLoading.value = false
      return
    }

    analysisLoading.value = true
    analysisError.value = null
    debounceTimer = setTimeout(() => {
      debounceTimer = null
      void fetchAnalysisNow(matchId, accountId, minBadge)
    }, 180)
  },
)

onBeforeUnmount(() => {
  cancelPendingAnalysis()
})

useHead(() => ({
  title: roster.value
    ? `Матч #${roster.value.matchId} - LOCK+`
    : `Анализ матча - LOCK+`,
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
          <UiBadge v-if="roster?.matchRank" tone="neutral" size="md" pill>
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
          <div class="match-bar__meta-item">
            <dt class="sr-only">
              Участников
            </dt>
            <dd>
              <Users :size="13" :stroke-width="2" aria-hidden="true" />
              {{ roster.players.length }} игроков
            </dd>
          </div>
        </dl>
      </div>

      <div class="match-bar__search">
        <MatchSearchForm :initial-match-id="matchIdParam" compact />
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
      :description="rosterError.statusMessage || 'Проверьте корректность Match ID и повторите попытку.'"
    >
      <template #actions>
        <UiButton variant="secondary" size="sm" @click="refreshRoster()">
          <RefreshCw :size="14" :stroke-width="2" aria-hidden="true" />
          Повторить
        </UiButton>
      </template>
    </UiState>

    <!-- Loaded Roster + Analysis Workspace -->
    <template v-else-if="roster">
      <MatchRoster
        :players="roster.players"
        :winning-team="roster.winningTeam"
        :selected-account-id="selectedAccountId"
        :loading-account-id="analysisLoading ? selectedAccountId : null"
        @select="selectPlayer"
      />

      <!-- Analysis Section -->
      <section
        class="analysis-workspace"
        aria-live="polite"
        :aria-busy="analysisLoading"
      >
        <UiState
          v-if="!selectedAccountId"
          kind="info"
          title="Выберите героя выше"
          description="Откроется разбор оптимального билда, инвестов и профиля угроз."
        >
          <template #icon>
            <Sparkles :size="18" :stroke-width="2" />
          </template>
        </UiState>

        <UiState
          v-else-if="analysisLoading"
          kind="loading"
          title="Считаем оптимальный билд под пик врагов..."
          :skeleton-lines="5"
        />

        <UiState
          v-else-if="analysisError"
          kind="error"
          title="Ошибка анализа"
          :description="analysisError"
        />

        <div v-else-if="analysis" class="analysis-stack">
          <!-- Clean Hero Context Header -->
          <article class="hero-summary">
            <img
              v-if="analysis.player.hero.backgroundImage"
              class="hero-summary__bg"
              :src="analysis.player.hero.backgroundImage"
              alt=""
              aria-hidden="true"
            >
            <div class="hero-summary__inner">
              <div class="hero-summary__identity">
                <figure class="hero-summary__portrait">
                  <img
                    v-if="analysis.player.hero.cardImage || analysis.player.hero.smallImage"
                    :src="analysis.player.hero.cardImage || analysis.player.hero.smallImage"
                    :alt="analysis.player.hero.name"
                    width="60"
                    height="74"
                  >
                </figure>

                <div class="hero-summary__titles">
                  <div class="hero-summary__headline">
                    <h2 class="hero-summary__hero">
                      {{ analysis.player.hero.name }}
                    </h2>
                    <UiBadge :tone="analysis.player.won ? 'good' : 'danger'">
                      {{ analysis.player.won ? 'Победа' : 'Поражение' }}
                    </UiBadge>
                    <span class="hero-summary__persona">{{ analysis.player.personaName }}</span>
                  </div>

                  <dl class="hero-summary__kpis">
                    <div class="hero-summary__kpi">
                      <dt>K/D/A</dt>
                      <dd>
                        {{ analysis.player.kills }} / {{ analysis.player.deaths }} /
                        {{ analysis.player.assists }}
                      </dd>
                    </div>
                    <div class="hero-summary__kpi">
                      <dt>Души</dt>
                      <dd class="hero-summary__souls">
                        <SoulIcon :size="13" />
                        {{ formatSoulsExact(analysis.player.netWorth) }}
                      </dd>
                    </div>
                    <div class="hero-summary__kpi">
                      <dt>Выборка</dt>
                      <dd class="hero-summary__rank">
                        <img
                          v-if="analysis.statsFilterRank.imageUrl"
                          :src="analysis.statsFilterRank.imageUrl"
                          :alt="analysis.statsFilterRank.label"
                          width="15"
                          height="15"
                        >
                        {{ analysis.statsFilterRank.label }}+
                        <span v-if="analysis.statsMeta.baselineSampleMatches > 0">
                          ({{ analysis.statsMeta.baselineSampleMatches.toLocaleString('ru-RU') }})
                        </span>
                      </dd>
                    </div>
                  </dl>
                </div>
              </div>

              <div class="hero-summary__controls">
                <div class="alignment-score" aria-label="Эффективность билда">
                  <span class="alignment-score__value">{{ analysis.buildAlignmentScore }}%</span>
                  <span class="alignment-score__label">Эффективность</span>
                </div>

                <div class="hero-summary__actions">
                  <UiSelect
                    v-model="rankFilterModel"
                    label="Ранг статистики"
                    hide-label
                    size="sm"
                    :options="rankFilterOptions"
                  />
                  <UiButton
                    v-if="shareCardUrl"
                    :to="shareCardUrl"
                    variant="secondary"
                    size="sm"
                  >
                    <FileText :size="14" :stroke-width="2" aria-hidden="true" />
                    PDF
                  </UiButton>
                </div>
              </div>
            </div>
          </article>

          <!-- Primary Analysis Tabs -->
          <div class="analysis-tabs">
            <UiSegmented
              v-model="activeTab"
              :options="analysisTabs"
              legend="Разделы разбора матча"
              variant="tabs"
              size="md"
            />
          </div>

          <!-- Tab 1: Build & Investments -->
          <div v-if="activeTab === 'build'" class="tab-panel" role="tabpanel">
            <dl
              v-if="analysis.efficiencyBreakdown"
              class="efficiency-strip"
              aria-label="Разбор оценки эффективности билда"
            >
              <div class="efficiency-pill">
                <dt>Полезность билда</dt>
                <dd>{{ analysis.efficiencyBreakdown.utilityRatioPct }}%</dd>
              </div>
              <div class="efficiency-pill">
                <dt>Инвесты и 4.8k</dt>
                <dd>{{ analysis.efficiencyBreakdown.investmentEfficiencyPct }}%</dd>
              </div>
              <div class="efficiency-pill">
                <dt>Покрытие угроз</dt>
                <dd>{{ analysis.efficiencyBreakdown.threatCoveragePct }}%</dd>
              </div>
              <div v-if="analysis.efficiencyBreakdown.recommendedEhp > 0" class="efficiency-pill">
                <dt>Боевой EHP</dt>
                <dd>
                  {{ analysis.efficiencyBreakdown.actualEhp.toLocaleString('ru-RU') }}
                  <span>/ {{ analysis.efficiencyBreakdown.recommendedEhp.toLocaleString('ru-RU') }}</span>
                </dd>
              </div>
            </dl>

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

          <!-- Tab 2: 5-Dimensional Coaching & Top-3 Actions -->
          <div v-else-if="activeTab === 'coaching' && analysis.coaching" class="tab-panel" role="tabpanel">
            <CoachingOverview
              :coaching="analysis.coaching"
              :hero-name="analysis.player.hero.name"
            />
          </div>

          <!-- Tab 3: Threats, Insights & Enemy Items -->
          <div v-else class="tab-panel" role="tabpanel">
            <ThreatProfileCard :threat="analysis.threatProfile" />

            <BuildInsights :insights="analysis.insights" />

            <UiPanel title="Предметы врагов" heading-id="enemy-items-heading">
              <ul class="enemy-grid">
                <li v-for="enemy in analysis.enemies" :key="enemy.accountId" class="enemy-row">
                  <div class="enemy-row__hero">
                    <img
                      v-if="enemy.hero.smallImage || enemy.hero.cardImage"
                      :src="enemy.hero.smallImage || enemy.hero.cardImage"
                      :alt="enemy.hero.name"
                      width="34"
                      height="34"
                      loading="lazy"
                    >
                    <div>
                      <p class="enemy-row__name">
                        {{ enemy.hero.name }}
                      </p>
                      <p class="enemy-row__kda">
                        {{ enemy.kills }}/{{ enemy.deaths }}/{{ enemy.assists }}
                      </p>
                    </div>
                  </div>

                  <ul class="enemy-row__items" :aria-label="`Предметы ${enemy.hero.name}`">
                    <li v-for="item in enemy.keyItems" :key="item.id">
                      <ItemChip :item="item" />
                    </li>
                  </ul>
                </li>
              </ul>
            </UiPanel>
          </div>
        </div>
      </section>
    </template>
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
  border-bottom: 1px solid var(--color-border-subtle);

  @include bp-md {
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
  }

  &__info {
    display: flex;
    flex-direction: column;
    gap: 6px;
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
    letter-spacing: 0.03em;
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
    gap: 5px;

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

.analysis-stack {
  display: flex;
  flex-direction: column;
  gap: var(--space-md);
}

.hero-summary {
  position: relative;
  overflow: hidden;

  @include deadlock-panel;

  border-color: var(--color-border-default);

  &__bg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    opacity: 0.1;
    filter: saturate(0.7);
    pointer-events: none;
  }

  &__inner {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: var(--space-md);
    padding: var(--space-md);
    background: linear-gradient(90deg, rgb(17, 20, 26, 0.94), rgb(17, 20, 26, 0.78));

    @include bp-md {
      flex-direction: row;
      align-items: center;
      justify-content: space-between;
      padding: var(--space-md) var(--space-lg);
    }
  }

  &__identity {
    display: flex;
    align-items: center;
    gap: var(--space-md);
    min-width: 0;
  }

  &__portrait {
    flex-shrink: 0;
    width: 58px;
    height: 72px;
    overflow: hidden;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border-accent);
    background: var(--color-bg-inset);

    img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
  }

  &__titles {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }

  &__headline {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-xs);
  }

  &__hero {
    font-family: var(--font-poster);
    font-size: var(--text-xl);
    letter-spacing: 0.04em;
    text-transform: uppercase;
    line-height: 1.1;
  }

  &__persona {
    font-size: var(--text-xs);
    color: var(--color-text-muted);
  }

  &__kpis {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-xs) var(--space-lg);
    font-size: var(--text-xs);
  }

  &__kpi {
    display: inline-flex;
    align-items: center;
    gap: 6px;

    dt {
      color: var(--color-text-muted);
    }

    dd {
      @include tabular-nums;

      font-weight: 600;
      color: var(--color-text-primary);
    }
  }

  &__souls {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--color-soul);
  }

  &__rank {
    display: inline-flex;
    align-items: center;
    gap: 4px;

    span {
      color: var(--color-text-muted);
      font-weight: 500;
    }
  }

  &__controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-sm);

    @include bp-md {
      justify-content: flex-end;
    }
  }

  &__actions {
    display: flex;
    align-items: center;
    gap: var(--space-xs);
  }
}

.alignment-score {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  padding: 6px 12px;
  background: var(--color-bg-inset);
  border: 1px solid var(--color-border-default);
  border-radius: var(--radius-sm);

  &__value {
    @include tabular-nums;

    font-family: var(--font-poster);
    font-size: var(--text-xl);
    line-height: 1;
    color: var(--color-soul);
  }

  &__label {
    @include eyebrow-label;
  }
}

.analysis-tabs {
  display: flex;
}

.efficiency-strip {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-xs);

  @include bp-md {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}

.efficiency-pill {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-xs);
  padding: var(--space-xs) var(--space-sm);
  background: var(--color-bg-surface);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-sm);
  font-size: var(--text-xs);

  dt {
    color: var(--color-text-muted);
  }

  dd {
    @include tabular-nums;

    font-weight: 700;
    color: var(--color-text-primary);

    span {
      font-weight: 400;
      color: var(--color-text-muted);
    }
  }
}

.tab-panel {
  display: flex;
  flex-direction: column;
  gap: var(--space-lg);
}

.enemy-grid {
  display: grid;
  grid-template-columns: 1fr;
  gap: var(--space-sm);

  @include bp-md {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.enemy-row {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  padding: var(--space-sm);
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-sm);

  &__hero {
    display: flex;
    align-items: center;
    gap: var(--space-xs);

    img {
      border-radius: var(--radius-xs);
      object-fit: cover;
      background: var(--color-bg-inset);
    }
  }

  &__name {
    font-size: var(--text-sm);
    font-weight: 600;
  }

  &__kda {
    @include tabular-nums;

    font-size: var(--text-xs);
    color: var(--color-text-muted);
  }

  &__items {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
  }
}
</style>
