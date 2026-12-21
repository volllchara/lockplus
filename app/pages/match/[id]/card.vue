<script setup lang="ts">
import type { MatchBuildAnalysis } from '~~/shared/types/deadlock'
import { ArrowLeft, Check, Copy, Printer } from '@lucide/vue'
import { formatDuration, formatSoulsExact, formatTeamName } from '~/utils/formatters'

definePageMeta({
  layout: 'print',
})

const route = useRoute()
const matchId = computed(() => String(route.params.id ?? ''))
const playerId = computed(() => {
  const n = Number(route.query.player)
  return Number.isInteger(n) && n > 0
    ? n
    : null
})
const minBadge = computed(() => {
  const n = Number(route.query.minBadge)
  return Number.isInteger(n) && n >= 11 && n <= 116
    ? n
    : null
})
const initialGroupMode = computed<'category' | 'stage' | 'order'>(() =>
  route.query.group === 'stage'
    ? 'stage'
    : route.query.group === 'order'
      ? 'order'
      : 'category',
)

const {
  data: analysis,
  status,
  error,
} = await useFetch<MatchBuildAnalysis>(() => `/api/match/${matchId.value}/analyze`, {
  query: computed(() => ({
    player: playerId.value ?? undefined,
    minBadge: minBadge.value ?? undefined,
  })),
  immediate: Boolean(playerId.value),
})

const backUrl = computed(() => {
  const params = new URLSearchParams()
  if (playerId.value)
    params.set('player', String(playerId.value))
  if (minBadge.value)
    params.set('minBadge', String(minBadge.value))
  const qs = params.toString()
  return `/match/${matchId.value}${qs
    ? `?${qs}`
    : ''}`
})

const copyState = ref<'idle' | 'copied' | 'error'>('idle')

async function copyShareLink() {
  if (!import.meta.client)
    return
  try {
    await navigator.clipboard.writeText(window.location.href)
    copyState.value = 'copied'
  }
  catch {
    copyState.value = 'error'
  }
  setTimeout(() => {
    copyState.value = 'idle'
  }, 2200)
}

function printReport() {
  if (!import.meta.client)
    return
  window.print()
}

useHead(() => ({
  title: analysis.value
    ? `${analysis.value.player.hero.name} · Матч #${analysis.value.matchId} - LOCK+ PDF`
    : `Разбор билда - LOCK+ PDF`,
}))
</script>

<template>
  <div class="report-page">
    <!-- Screen-only Action Toolbar -->
    <nav class="report-toolbar" aria-label="Действия с разбором">
      <UiButton variant="ghost" size="sm" :to="backUrl">
        <ArrowLeft :size="14" :stroke-width="2" aria-hidden="true" />
        К матчу
      </UiButton>

      <div class="report-toolbar__right">
        <UiButton variant="secondary" size="sm" @click="copyShareLink">
          <Check v-if="copyState === 'copied'" :size="14" :stroke-width="2" aria-hidden="true" />
          <Copy v-else :size="14" :stroke-width="2" aria-hidden="true" />
          {{
            copyState === 'copied'
              ? 'Ссылка скопирована'
              : copyState === 'error'
                ? 'Не удалось скопировать'
                : 'Скопировать ссылку'
          }}
        </UiButton>
        <UiButton
          variant="primary"
          size="sm"
          :disabled="!analysis"
          @click="printReport"
        >
          <Printer :size="14" :stroke-width="2" aria-hidden="true" />
          Сохранить в PDF
        </UiButton>
      </div>
    </nav>

    <section v-if="!playerId" class="report-state" role="alert">
      <h1>Не выбран игрок</h1>
      <p>Откройте матч и выберите героя для экспорта разбора.</p>
      <NuxtLink class="toolbar-btn toolbar-btn--primary" :to="`/match/${matchId}`">
        Перейти к матчу
      </NuxtLink>
    </section>

    <section v-else-if="status === 'pending'" class="report-state" aria-live="polite" aria-busy="true">
      <p>Готовим разбор для печати...</p>
    </section>

    <section v-else-if="error" class="report-state" role="alert">
      <h1>Не удалось загрузить разбор</h1>
      <p>{{ error.statusMessage || 'Попробуйте вернуться к матчу.' }}</p>
      <NuxtLink class="toolbar-btn" :to="backUrl">Назад</NuxtLink>
    </section>

    <!-- Complete Printable Full Analysis Report -->
    <article v-else-if="analysis" class="full-report" aria-labelledby="report-hero-title">
      <!-- Hero & Match Summary Header -->
      <header class="report-head">
        <img
          v-if="analysis.player.hero.backgroundImage"
          class="report-head__bg"
          :src="analysis.player.hero.backgroundImage"
          alt=""
          aria-hidden="true"
        >
        <div class="report-head__inner">
          <div class="report-head__left">
            <figure class="report-head__portrait">
              <img
                v-if="analysis.player.hero.cardImage || analysis.player.hero.smallImage"
                :src="analysis.player.hero.cardImage || analysis.player.hero.smallImage"
                :alt="analysis.player.hero.name"
                width="76"
                height="96"
              >
            </figure>

            <div class="report-head__meta">
              <div class="report-head__eyebrow">
                <span class="report-brand">LOCK<span>+</span></span>
                <span aria-hidden="true">·</span>
                <span class="report-match">Матч #{{ analysis.matchId }}</span>
                <span aria-hidden="true">·</span>
                <time :datetime="`PT${analysis.durationS}S`">
                  {{ formatDuration(analysis.durationS) }}
                </time>
                <span v-if="analysis.matchRank" class="report-rank">
                  <img
                    v-if="analysis.matchRank.imageUrl"
                    :src="analysis.matchRank.imageUrl"
                    :alt="analysis.matchRank.label"
                    width="15"
                    height="15"
                  >
                  {{ analysis.matchRank.label }}
                </span>
              </div>

              <h1 id="report-hero-title" class="report-head__hero">
                {{ analysis.player.hero.name }}
              </h1>

              <p class="report-head__player">
                {{ analysis.player.personaName }}
                <span
                  class="report-result"
                  :class="analysis.player.won ? 'report-result--win' : 'report-result--loss'"
                >
                  {{ analysis.player.won ? 'Победа' : 'Поражение' }} ·
                  {{ formatTeamName(analysis.player.team) }}
                </span>
              </p>

              <dl class="report-kpis">
                <div>
                  <dt>K / D / A</dt>
                  <dd>
                    {{ analysis.player.kills }} / {{ analysis.player.deaths }} /
                    {{ analysis.player.assists }}
                  </dd>
                </div>
                <div>
                  <dt>Души</dt>
                  <dd class="report-souls">
                    <SoulIcon :size="13" />
                    {{ formatSoulsExact(analysis.player.netWorth) }}
                  </dd>
                </div>
                <div>
                  <dt>Статистика</dt>
                  <dd>
                    {{ analysis.statsFilterRank.label }}+
                    <span v-if="analysis.statsMeta.baselineSampleMatches > 0">
                      ({{ analysis.statsMeta.baselineSampleMatches.toLocaleString('ru-RU') }})
                    </span>
                  </dd>
                </div>
              </dl>
            </div>
          </div>

          <div class="report-score">
            <span class="report-score__val">{{ analysis.buildAlignmentScore }}%</span>
            <span class="report-score__lbl">Эффективность</span>
          </div>
        </div>
      </header>

      <!-- Top-3 Coaching Actions (Print-Friendly) -->
      <section
        v-if="analysis.coaching && analysis.coaching.topActions.length > 0"
        class="coaching-print report-block"
        aria-labelledby="report-coaching-heading"
      >
        <h2 id="report-coaching-heading" class="coaching-print__title">
          План улучшений ({{ analysis.coaching.scores.overall }}/100)
        </h2>
        <ol class="coaching-print__grid">
          <li v-for="(act, idx) in analysis.coaching.topActions" :key="act.id" class="coaching-print__card">
            <p class="coaching-print__head">
              <strong>{{ idx + 1 }}. {{ act.title }}</strong>
              <span>{{ act.impactLabel }}</span>
            </p>
            <p class="coaching-print__ev">
              {{ act.evidence }}
            </p>
            <p class="coaching-print__rec">
              {{ act.recommendation }}
            </p>
          </li>
        </ol>
      </section>

      <!-- Full Investment Comparison -->
      <div class="report-block">
        <InvestmentComparison :investments="analysis.investments" />
      </div>

      <!-- Full Threat Profile -->
      <div class="report-block">
        <ThreatProfileCard :threat="analysis.threatProfile" />
      </div>

      <!-- Full Key Insights -->
      <div class="report-block">
        <BuildInsights :insights="analysis.insights" />
      </div>

      <!-- Full Optimal vs Actual Build Comparison -->
      <div class="report-block report-block--flow">
        <BuildComparison
          :actual-build="analysis.actualBuild"
          :recommended-build="analysis.recommendedBuild"
          :purchase-order="analysis.purchaseOrder"
          :missed-high-impact-items="analysis.missedHighImpactItems"
          :initial-group-mode="initialGroupMode"
        />
      </div>

      <!-- Enemy Team Key Items -->
      <section class="enemy-panel report-block" aria-labelledby="report-enemies-heading">
        <h2 id="report-enemies-heading" class="enemy-panel__title">
          Предметы врагов
        </h2>
        <ul class="enemy-panel__grid">
          <li v-for="enemy in analysis.enemies" :key="enemy.accountId" class="enemy-row">
            <div class="enemy-row__hero">
              <img
                v-if="enemy.hero.smallImage || enemy.hero.cardImage"
                :src="enemy.hero.smallImage || enemy.hero.cardImage"
                :alt="enemy.hero.name"
                width="32"
                height="32"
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
      </section>

      <footer class="report-foot">
        <span>LOCK+ · Полный разбор матча #{{ analysis.matchId }}</span>
        <span>Статистика {{ analysis.statsFilterRank.label }}+</span>
      </footer>
    </article>
  </div>
</template>

<style lang="scss" scoped>
.report-page {
  display: flex;
  flex-direction: column;
  gap: var(--space-md);
}

.report-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-sm);

  &__right {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-xs);
  }
}

.toolbar-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 38px;
  padding: 0 var(--space-md);
  font-size: var(--text-xs);
  font-weight: 700;
  line-height: 1;
  text-align: center;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: var(--color-text-primary);
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  transition: background-color var(--transition-fast), filter var(--transition-fast);

  @include focus-ring;

  &:hover:not(:disabled) {
    background: var(--color-bg-hover);
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  &--ghost {
    background: transparent;
    border-color: var(--color-border-subtle);
    color: var(--color-text-secondary);
  }

  &--primary {
    color: var(--color-text-inverse);
    background: linear-gradient(180deg, var(--color-weapon) 0%, var(--color-weapon-dark) 100%);
    border-color: var(--color-weapon-light);

    &:hover:not(:disabled) {
      background: linear-gradient(180deg, var(--color-weapon) 0%, var(--color-weapon-dark) 100%);
      filter: brightness(1.08);
    }
  }
}

.report-state {
  @include deadlock-panel;

  padding: var(--space-xl);
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-sm);
}

.full-report {
  display: flex;
  flex-direction: column;
  gap: var(--space-lg);
  print-color-adjust: exact;
  -webkit-print-color-adjust: exact;
}

.report-head {
  position: relative;
  overflow: hidden;

  @include deadlock-panel;

  border-top: 3px solid var(--color-weapon);

  &__bg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    opacity: 0.16;
    pointer-events: none;
  }

  &__inner {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: var(--space-md);
    padding: var(--space-lg);
    background: linear-gradient(90deg, rgb(12, 14, 18, 0.92), rgb(12, 14, 18, 0.72));

    @include bp-sm {
      flex-direction: row;
      align-items: center;
      justify-content: space-between;
    }
  }

  &__left {
    display: flex;
    align-items: center;
    gap: var(--space-md);
    min-width: 0;
  }

  &__portrait {
    flex-shrink: 0;
    width: 76px;
    height: 96px;
    border-radius: var(--radius-sm);
    overflow: hidden;
    border: 1px solid var(--color-border-accent);
    background: var(--color-bg-inset);

    img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
  }

  &__eyebrow {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    font-size: 0.74rem;
    color: var(--color-text-secondary);
  }

  &__hero {
    font-family: var(--font-poster);
    font-size: clamp(1.6rem, 3vw, 2.2rem);
    letter-spacing: 0.05em;
    text-transform: uppercase;
    line-height: 1.08;
    margin-top: 4px;
  }

  &__player {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin-top: 2px;
    font-size: var(--text-sm);
    color: var(--color-text-secondary);
  }
}

.report-brand {
  font-family: var(--font-poster);
  letter-spacing: 0.1em;
  color: var(--color-text-primary);

  span {
    color: var(--color-soul);
  }
}

.report-match {
  @include tabular-nums;
}

.report-rank {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 8px 1px 4px;
  background: rgb(255, 255, 255, 0.06);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-pill);
  font-weight: 600;
  color: var(--color-text-primary);
}

.report-result {
  font-size: 0.72rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.05em;

  &--win {
    color: var(--color-vitality-light);
  }

  &--loss {
    color: var(--color-status-danger-light);
  }
}

.report-kpis {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-md);
  margin-top: var(--space-xs);
  font-size: 0.76rem;

  dt {
    color: var(--color-text-muted);
    font-size: 0.68rem;
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  dd {
    @include tabular-nums;

    font-weight: 700;
    color: var(--color-text-primary);
  }
}

.report-souls {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--color-soul);
}

.report-score {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  min-width: 124px;
  padding: var(--space-sm) var(--space-md);
  background: rgb(12, 14, 18, 0.85);
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);

  &__val {
    @include tabular-nums;

    font-family: var(--font-poster);
    font-size: 1.95rem;
    line-height: 1;
    color: var(--color-soul);
  }

  &__lbl {
    margin-top: 4px;
    font-size: 0.68rem;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--color-text-secondary);
  }
}

.coaching-print {
  @include deadlock-panel;

  padding: var(--space-md) var(--space-lg);
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);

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
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }

  &__card {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: var(--space-sm);
    background: var(--color-bg-elevated);
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-sm);
    break-inside: avoid;
  }

  &__head {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 4px;
    font-size: var(--text-xs);
    color: var(--color-text-primary);

    span {
      color: var(--color-soul);
      font-weight: 600;
    }
  }

  &__ev {
    font-size: var(--text-2xs);
    color: var(--color-text-muted);
    line-height: 1.4;
  }

  &__rec {
    font-size: var(--text-2xs);
    color: var(--color-text-secondary);
    line-height: 1.4;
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

    @include bp-sm {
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
  break-inside: avoid;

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

.enemy-item {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 7px 2px 3px;
  font-size: 0.7rem;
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

.report-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-top: var(--space-sm);
  border-top: 1px solid var(--color-border-subtle);
  font-size: 0.72rem;
  color: var(--color-text-muted);

  @include tabular-nums;
}

@page {
  size: a4 portrait;
  margin: 8mm;
}

@media print {
  .report-toolbar {
    display: none;
  }

  .full-report {
    gap: 12px;
  }

  .report-head {
    box-shadow: none;
    break-inside: avoid;
  }

  .report-block {
    break-inside: avoid;

    &--flow {
      break-inside: auto;
    }
  }

  :deep(.view-switch) {
    display: none;
  }

  :deep(.item-card),
  :deep(.insight-item),
  :deep(.invest-track),
  :deep(.threat-metric) {
    break-inside: avoid;
  }

  :deep(.comparison__columns) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }

  :deep(.invest-panel__grid) {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  :deep(.threat-grid) {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }

  :deep(.insights__list) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
