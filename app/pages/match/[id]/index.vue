<script setup lang="ts">
import type { MatchRosterResponse } from '~~/server/api/match/[id].get'
import { DEFAULT_FALLBACK_RANK_LABEL, RANK_FILTER_PRESETS } from '~~/shared/analyzer/ranks'
import type { MatchBuildAnalysis } from '~~/shared/types/deadlock'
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

const rankFilterOptions = computed(() => {
  const avgLabel = roster.value?.matchRank
    ? `Аверага матча (${roster.value.matchRank.label}+)`
    : `Аверага матча (${DEFAULT_FALLBACK_RANK_LABEL}+)`

  return [
    { value: '', label: avgLabel },
    ...RANK_FILTER_PRESETS.map((preset) => ({
      value: String(preset.badge),
      label: preset.label,
    })),
  ]
})

function selectPlayer(accountId: number) {
  if (accountId === selectedAccountId.value) return
  router.replace({
    query: {
      ...route.query,
      player: String(accountId),
    },
  })
}

function onRankFilterChange(event: Event) {
  const value = (event.target as HTMLSelectElement).value
  const current = selectedMinBadge.value ? String(selectedMinBadge.value) : ''
  if (value === current) return
  const nextQuery = { ...route.query }
  if (value) {
    nextQuery.minBadge = value
  } else {
    delete nextQuery.minBadge
  }
  router.replace({ query: nextQuery })
}

const groupMode = ref<'category' | 'stage' | 'order'>('category')
const analysisSectionRef = ref<HTMLElement | null>(null)
const rankSelectId = useId()

const shareCardUrl = computed(() => {
  if (!selectedAccountId.value) return null
  const params = new URLSearchParams({ player: String(selectedAccountId.value) })
  if (selectedMinBadge.value) params.set('minBadge', String(selectedMinBadge.value))
  if (groupMode.value !== 'category') params.set('group', groupMode.value)
  return `/match/${matchIdParam.value}/card?${params.toString()}`
})

const analysisCache = new Map<string, MatchBuildAnalysis>()
const analysis = ref<MatchBuildAnalysis | null>(null)
const analysisLoading = ref(false)
const analysisError = ref<string | null>(null)

let activeAbortController: AbortController | null = null
let debounceTimer: ReturnType<typeof setTimeout> | null = null
let requestSeq = 0

function isClientAbort(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false
  const e = err as { name?: unknown; cause?: { name?: unknown } }
  return e.name === 'AbortError' || e.cause?.name === 'AbortError'
}

function extractAnalysisError(err: unknown): string {
  const e = err as { data?: { statusMessage?: string }; statusMessage?: string } | null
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
    if (minBadge) query.minBadge = minBadge

    const result = await $fetch<MatchBuildAnalysis>(`/api/match/${matchId}/analyze`, {
      query,
      signal: controller.signal,
    })

    if (seq !== requestSeq) return
    analysisCache.set(cacheKey, result)
    analysis.value = result
    analysisLoading.value = false
  } catch (err: unknown) {
    if (seq !== requestSeq || isClientAbort(err)) return
    analysisError.value = extractAnalysisError(err)
    analysisLoading.value = false
  } finally {
    if (activeAbortController === controller) {
      activeAbortController = null
    }
  }
}

// Initial SSR/hydration load when player query param is already in URL
if (matchIdParam.value && selectedAccountId.value) {
  const initialKey = `analysis-ssr-${matchIdParam.value}-${selectedAccountId.value}-${selectedMinBadge.value ?? 'auto'}`
  const { data: initialData, error: initialErr } = await useAsyncData<MatchBuildAnalysis | null>(
    initialKey,
    async () => {
      if (!matchIdParam.value || !selectedAccountId.value) return null
      const query: Record<string, string | number> = { player: selectedAccountId.value }
      if (selectedMinBadge.value) query.minBadge = selectedMinBadge.value
      return await $fetch<MatchBuildAnalysis>(`/api/match/${matchIdParam.value}/analyze`, { query })
    },
  )
  if (initialData.value) {
    const cacheKey = `${matchIdParam.value}:${selectedAccountId.value}:${selectedMinBadge.value ?? 'auto'}`
    analysisCache.set(cacheKey, initialData.value)
    analysis.value = initialData.value
  } else if (initialErr.value) {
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
    }, 220)
  },
)

onBeforeUnmount(() => {
  cancelPendingAnalysis()
})

watch(selectedAccountId, (playerId, prevPlayerId) => {
  if (playerId && playerId !== prevPlayerId && import.meta.client) {
    nextTick(() => {
      analysisSectionRef.value?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
  }
})

useHead(() => ({
  title: roster.value ? `Матч #${roster.value.matchId} — LOCK+` : `Анализ матча — LOCK+`,
}))
</script>

<template>
  <div class="container match-page">
    <!-- Top Bar: Match summary & quick switch -->
    <header class="match-bar">
      <div class="match-bar__info">
        <div class="match-bar__eyebrow">
          <NuxtLink class="match-bar__back" to="/">← Все матчи</NuxtLink>
          <span v-if="roster?.matchRank" class="rank-pill">
            <img
              v-if="roster.matchRank.imageUrl"
              :src="roster.matchRank.imageUrl"
              :alt="roster.matchRank.label"
              width="18"
              height="18"
            >
            Аверага: {{ roster.matchRank.label }}
          </span>
        </div>

        <h1 class="match-bar__title">
          Матч #{{ roster?.matchId ?? matchIdParam }}
        </h1>

        <dl v-if="roster" class="match-bar__meta">
          <div class="match-bar__meta-item">
            <dt>Длительность</dt>
            <dd>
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
              {{ formatTeamName(roster.winningTeam) }}
            </dd>
          </div>
          <div class="match-bar__meta-item">
            <dt>Участников</dt>
            <dd>{{ roster.players.length }}</dd>
          </div>
        </dl>
      </div>

      <div class="match-bar__search">
        <MatchSearchForm :initial-match-id="matchIdParam" compact />
      </div>
    </header>

    <!-- Loading Roster State -->
    <section
      v-if="rosterStatus === 'pending'"
      class="state-box"
      aria-live="polite"
      aria-busy="true"
    >
      <p class="state-box__title">Загружаем матч...</p>
    </section>

    <!-- Roster Error State -->
    <section v-else-if="rosterError" class="state-box state-box--error" role="alert">
      <h2 class="state-box__title">Не удалось загрузить матч</h2>
      <p class="state-box__desc">
        {{ rosterError.statusMessage || 'Проверьте корректность Match ID и повторите попытку.' }}
      </p>
      <div class="state-box__actions">
        <button type="button" class="action-btn" @click="refreshRoster()">
          Повторить
        </button>
      </div>
    </section>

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
        ref="analysisSectionRef"
        class="analysis-workspace"
        aria-live="polite"
        :aria-busy="analysisLoading"
      >
        <div v-if="!selectedAccountId" class="prompt-banner">
          <CategoryIcon name="spirit" :size="18" />
          <p>Выберите героя выше для разбора билда.</p>
        </div>

        <div v-else-if="analysisLoading" class="state-box">
          <p class="state-box__title">Считаем оптимальный билд...</p>
        </div>

        <div v-else-if="analysisError" class="state-box state-box--error" role="alert">
          <h2 class="state-box__title">Ошибка анализа</h2>
          <p class="state-box__desc">{{ analysisError }}</p>
        </div>

        <div v-else-if="analysis" class="analysis-stack">
          <!-- Selected Hero Summary Banner -->
          <article class="hero-banner">
            <img
              v-if="analysis.player.hero.backgroundImage"
              class="hero-banner__bg"
              :src="analysis.player.hero.backgroundImage"
              alt=""
              aria-hidden="true"
            >
            <div class="hero-banner__inner">
              <div class="hero-banner__identity">
                <figure class="hero-banner__portrait">
                  <img
                    v-if="analysis.player.hero.cardImage || analysis.player.hero.smallImage"
                    :src="analysis.player.hero.cardImage || analysis.player.hero.smallImage"
                    :alt="analysis.player.hero.name"
                    width="74"
                    height="92"
                  >
                </figure>

                <div class="hero-banner__titles">
                  <span
                    class="hero-banner__verdict"
                    :class="analysis.player.won ? 'hero-banner__verdict--win' : 'hero-banner__verdict--loss'"
                  >
                    {{ analysis.player.won ? 'Победа' : 'Поражение' }} ·
                    {{ formatTeamName(analysis.player.team) }}
                  </span>
                  <h2 class="hero-banner__hero">{{ analysis.player.hero.name }}</h2>
                  <p class="hero-banner__persona">{{ analysis.player.personaName }}</p>

                  <dl class="hero-banner__kpis">
                    <div>
                      <dt>K / D / A</dt>
                      <dd>
                        {{ analysis.player.kills }} / {{ analysis.player.deaths }} /
                        {{ analysis.player.assists }}
                      </dd>
                    </div>
                    <div>
                      <dt>Души</dt>
                      <dd class="hero-banner__souls">
                        <SoulIcon :size="14" />
                        {{ formatSoulsExact(analysis.player.netWorth) }}
                      </dd>
                    </div>
                    <div>
                      <dt>Статистика</dt>
                      <dd class="hero-banner__rank-stat">
                        <img
                          v-if="analysis.statsFilterRank.imageUrl"
                          :src="analysis.statsFilterRank.imageUrl"
                          :alt="analysis.statsFilterRank.label"
                          width="16"
                          height="16"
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

              <div class="hero-banner__side">
                <div class="alignment-meter" aria-label="Совпадение билда">
                  <span class="alignment-meter__value">{{ analysis.buildAlignmentScore }}%</span>
                  <span class="alignment-meter__label">Точность билда</span>
                </div>

                <NuxtLink v-if="shareCardUrl" class="share-card-btn" :to="shareCardUrl">
                  Весь разбор в PDF
                </NuxtLink>

                <div class="rank-filter">
                  <label class="rank-filter__label" :for="rankSelectId">
                    Ранг статистики
                  </label>
                  <select
                    :id="rankSelectId"
                    class="rank-filter__select"
                    :value="selectedMinBadge ? String(selectedMinBadge) : ''"
                    @change="onRankFilterChange"
                  >
                    <option
                      v-for="opt in rankFilterOptions"
                      :key="opt.value"
                      :value="opt.value"
                    >
                      {{ opt.label }}
                    </option>
                  </select>
                </div>
              </div>
            </div>
          </article>

          <!-- Investment Thresholds Tracker -->
          <InvestmentComparison :investments="analysis.investments" />

          <!-- Threat Profile -->
          <ThreatProfileCard :threat="analysis.threatProfile" />

          <!-- Key Data-Backed Insights -->
          <BuildInsights :insights="analysis.insights" />

          <!-- Side-by-Side Optimal vs Actual Build -->
          <BuildComparison
            :actual-build="analysis.actualBuild"
            :recommended-build="analysis.recommendedBuild"
            :purchase-order="analysis.purchaseOrder"
            :missed-high-impact-items="analysis.missedHighImpactItems"
            :initial-group-mode="groupMode"
            @update:group-mode="groupMode = $event"
          />

          <!-- Enemy Team Key Items Reference -->
          <section class="enemy-panel" aria-labelledby="enemy-items-heading">
            <header class="enemy-panel__header">
              <h2 id="enemy-items-heading" class="enemy-panel__title">Предметы врагов</h2>
            </header>

            <ul class="enemy-panel__grid">
              <li v-for="enemy in analysis.enemies" :key="enemy.accountId" class="enemy-row">
                <div class="enemy-row__hero">
                  <img
                    v-if="enemy.hero.smallImage || enemy.hero.cardImage"
                    :src="enemy.hero.smallImage || enemy.hero.cardImage"
                    :alt="enemy.hero.name"
                    width="36"
                    height="36"
                    loading="lazy"
                  >
                  <div>
                    <p class="enemy-row__name">{{ enemy.hero.name }}</p>
                    <p class="enemy-row__kda">
                      {{ enemy.kills }}/{{ enemy.deaths }}/{{ enemy.assists }}
                    </p>
                  </div>
                </div>

                <ul class="enemy-row__items" :aria-label="`Предметы ${enemy.hero.name}`">
                  <li
                    v-for="item in enemy.keyItems"
                    :key="item.id"
                    class="enemy-item"
                    :class="`enemy-item--${item.slotType}`"
                    :title="`${item.name} (${formatSoulsExact(item.cost)})`"
                  >
                    <img
                      v-if="item.shopImage || item.image"
                      :src="item.shopImage || item.image"
                      :alt="item.name"
                      width="26"
                      height="26"
                      loading="lazy"
                    >
                    <span>{{ item.name }}</span>
                  </li>
                </ul>
              </li>
            </ul>
          </section>
        </div>
      </section>
    </template>
  </div>
</template>

<style lang="scss" scoped>
.match-page {
  display: flex;
  flex-direction: column;
  gap: var(--space-xl);
}

.match-bar {
  display: flex;
  flex-direction: column;
  gap: var(--space-md);
  padding-bottom: var(--space-lg);
  border-bottom: 1px solid var(--color-border-subtle);

  @include bp-md {
    flex-direction: row;
    align-items: flex-end;
    justify-content: space-between;
  }

  &__eyebrow {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-sm);
    margin-bottom: var(--space-2xs);
  }

  &__back {
    font-size: var(--text-xs);
    color: var(--color-text-muted);
    transition: color var(--transition-fast);
    @include focus-ring;

    &:hover {
      color: var(--color-weapon-light);
    }
  }

  &__title {
    font-family: var(--font-display);
    font-size: var(--text-2xl);
    letter-spacing: 0.04em;
  }

  &__meta {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-sm) var(--space-lg);
    margin-top: var(--space-xs);
    font-size: var(--text-xs);
  }

  &__meta-item {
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

  &__winner {
    font-family: var(--font-sans);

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
      max-width: 360px;
    }
  }
}

.rank-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 2px 9px 2px 5px;
  font-size: 0.72rem;
  font-weight: 600;
  color: var(--color-text-primary);
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-pill);
}

.state-box {
  @include deadlock-panel;
  padding: var(--space-xl);
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-xs);

  &--error {
    border-color: rgba(224, 82, 82, 0.45);
  }

  &__title {
    font-family: var(--font-display);
    font-size: var(--text-lg);
  }

  &__desc {
    max-width: 52ch;
    font-size: var(--text-sm);
    color: var(--color-text-secondary);
  }

  &__actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-sm);
    margin-top: var(--space-sm);
  }
}

.action-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 36px;
  padding: 0 1rem;
  font-size: var(--text-xs);
  font-weight: 600;
  line-height: 1;
  text-align: center;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  @include focus-ring;

  &:hover {
    background: var(--color-bg-hover);
  }
}

.prompt-banner {
  @include deadlock-panel;
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  padding: var(--space-md) var(--space-lg);
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
  border-color: var(--color-border-accent);
}

.analysis-workspace {
  scroll-margin-top: 84px;
}

.analysis-stack {
  display: flex;
  flex-direction: column;
  gap: var(--space-xl);
}

.hero-banner {
  position: relative;
  overflow: hidden;
  @include deadlock-panel;
  border-color: var(--color-border-strong);

  &__bg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    opacity: 0.14;
    filter: saturate(0.75) blur(1px);
    pointer-events: none;
  }

  &__inner {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: var(--space-lg);
    padding: var(--space-lg);
    background: linear-gradient(90deg, rgba(13, 15, 19, 0.92), rgba(13, 15, 19, 0.74));

    @include bp-md {
      flex-direction: row;
      align-items: center;
      justify-content: space-between;
    }
  }

  &__identity {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-md);
  }

  &__portrait {
    flex-shrink: 0;
    width: 74px;
    height: 92px;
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

  &__verdict {
    display: inline-block;
    font-size: var(--text-xs);
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;

    &--win {
      color: var(--color-vitality-light);
    }

    &--loss {
      color: var(--color-status-danger-light);
    }
  }

  &__hero {
    font-family: var(--font-poster);
    font-size: var(--text-2xl);
    letter-spacing: 0.04em;
    text-transform: uppercase;
    line-height: 1.1;
    margin-top: 2px;
  }

  &__persona {
    font-size: var(--text-sm);
    color: var(--color-text-secondary);
  }

  &__kpis {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-sm) var(--space-lg);
    margin-top: var(--space-sm);
    font-size: var(--text-xs);

    dt {
      color: var(--color-text-muted);
      margin-bottom: 2px;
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

  &__rank-stat {
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }

  &__side {
    display: flex;
    flex-direction: column;
    gap: var(--space-sm);
    min-width: 190px;
  }
}

.alignment-meter {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: var(--space-sm) var(--space-md);
  background: rgba(12, 14, 18, 0.78);
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-md);

  &__value {
    @include tabular-nums;
    font-size: 1.85rem;
    font-weight: 700;
    line-height: 1;
    color: var(--color-soul);
  }

  &__label {
    margin-top: 4px;
    font-size: var(--text-xs);
    color: var(--color-text-secondary);
    text-align: center;
  }
}

.share-card-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 38px;
  padding: 0 var(--space-md);
  font-size: var(--text-xs);
  font-weight: 700;
  line-height: 1;
  text-align: center;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--color-text-inverse);
  background: linear-gradient(180deg, var(--color-weapon) 0%, var(--color-weapon-dark) 100%);
  border: 1px solid var(--color-weapon-light);
  border-radius: var(--radius-sm);
  transition: filter var(--transition-fast);
  @include focus-ring;

  &:hover {
    filter: brightness(1.08);
  }
}

.rank-filter {
  display: flex;
  flex-direction: column;
  gap: 4px;

  &__label {
    font-size: 0.68rem;
    font-weight: 600;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--color-text-muted);
  }

  &__select {
    min-height: 36px;
    padding: 0 var(--space-sm);
    font-size: var(--text-xs);
    background: var(--color-bg-inset);
    color: var(--color-text-primary);
    border: 1px solid var(--color-border-strong);
    border-radius: var(--radius-sm);
    @include focus-ring;
  }
}

.enemy-panel {
  @include deadlock-panel;
  padding: var(--space-lg);
  display: flex;
  flex-direction: column;
  gap: var(--space-md);

  &__title {
    font-family: var(--font-display);
    font-size: var(--text-lg);
    letter-spacing: 0.04em;
  }

  &__grid {
    display: grid;
    grid-template-columns: 1fr;
    gap: var(--space-sm);

    @include bp-md {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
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
    gap: 6px;
  }
}

.enemy-item {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 7px 2px 3px;
  font-size: 0.72rem;
  color: var(--color-text-secondary);
  background: var(--color-bg-inset);
  border: 1px solid var(--color-border-subtle);
  border-left-width: 2px;
  border-radius: var(--radius-xs);

  &--weapon {
    border-left-color: var(--color-weapon);
  }

  &--vitality {
    border-left-color: var(--color-vitality);
  }

  &--spirit {
    border-left-color: var(--color-spirit);
  }

  img {
    border-radius: 2px;
    object-fit: cover;
  }
}

@media print {
  .match-bar__search,
  .match-bar__back,
  .share-card-btn,
  .rank-filter,
  :deep(.roster),
  :deep(.view-switch) {
    display: none;
  }

  .hero-banner,
  .enemy-row,
  :deep(.item-card),
  :deep(.insight-item),
  :deep(.invest-track),
  :deep(.threat-metric) {
    break-inside: avoid;
  }
}
</style>
