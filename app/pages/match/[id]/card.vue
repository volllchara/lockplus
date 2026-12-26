<script setup lang="ts">
import type { MatchBuildAnalysis } from '~~/shared/types/deadlock'
import { ArrowLeft, Check, Copy, Printer } from '@lucide/vue'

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
} = await useFetch<MatchBuildAnalysis>(
  () => `/api/match/${encodeURIComponent(matchId.value)}/analyze`,
  {
    query: computed(() => ({
      player: playerId.value ?? undefined,
      minBadge: minBadge.value ?? undefined,
    })),
    immediate: Boolean(playerId.value),
  },
)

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
    : 'Разбор матча - LOCK+ PDF',
}))

const errorMessage = computed(() => {
  if (!error.value)
    return ''
  const err = error.value as {
    data?: { message?: string, statusMessage?: string }
    statusMessage?: string
  }
  return err.data?.message || err.data?.statusMessage || err.statusMessage || 'Попробуйте вернуться к матчу.'
})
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

    <UiState
      v-if="!playerId"
      kind="error"
      heading-tag="h1"
      title="Не выбран игрок"
      description="Откройте матч и выберите героя для экспорта разбора."
    >
      <template #actions>
        <UiButton variant="primary" size="sm" :to="`/match/${matchId}`">
          Перейти к матчу
        </UiButton>
      </template>
    </UiState>

    <UiState
      v-else-if="status === 'pending'"
      kind="loading"
      title="Готовим разбор для печати..."
      :skeleton-lines="5"
    />

    <UiState
      v-else-if="error"
      kind="error"
      heading-tag="h1"
      title="Не удалось загрузить разбор"
      :description="errorMessage"
    >
      <template #actions>
        <UiButton variant="secondary" size="sm" :to="backUrl">
          Назад
        </UiButton>
      </template>
    </UiState>

    <!-- Complete Printable Full Analysis Report -->
    <article v-else-if="analysis" class="full-report" aria-labelledby="report-hero-title">
      <div class="report-block">
        <HeroDossier
          :analysis="analysis"
          layout="banner"
          heading-tag="h1"
          heading-id="report-hero-title"
        />
      </div>

      <!-- Top-3 Coaching Actions -->
      <UiPanel
        v-if="analysis.coaching && analysis.coaching.topActions.length > 0"
        class="report-block"
        :title="`План улучшений (${analysis.coaching.scores.overall}/100)`"
        heading-id="report-coaching-heading"
        tone="accent"
      >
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
      </UiPanel>

      <div class="report-block">
        <InvestmentComparison :investments="analysis.investments" />
      </div>

      <div class="report-block">
        <ThreatProfileCard :threat="analysis.threatProfile" />
      </div>

      <div class="report-block">
        <BuildInsights :insights="analysis.insights" />
      </div>

      <div class="report-block report-block--flow">
        <BuildComparison
          :actual-build="analysis.actualBuild"
          :recommended-build="analysis.recommendedBuild"
          :purchase-order="analysis.purchaseOrder"
          :missed-high-impact-items="analysis.missedHighImpactItems"
          :initial-group-mode="initialGroupMode"
        />
      </div>

      <div class="report-block">
        <EnemyItemsList :enemies="analysis.enemies" heading-id="report-enemies-heading" />
      </div>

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

.full-report {
  display: flex;
  flex-direction: column;
  gap: var(--space-lg);
  container-type: inline-size;
  container-name: workspace-main;
  print-color-adjust: exact;
  -webkit-print-color-adjust: exact;
}

.coaching-print {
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
    gap: var(--space-2xs);
    padding: var(--space-sm);
    background: var(--color-bg-elevated);
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-xs);
    break-inside: avoid;
  }

  &__head {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: var(--space-2xs);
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

.report-foot {
  @include tabular-nums;

  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-top: var(--space-sm);
  border-top: 1px solid var(--color-border-subtle);
  font-size: var(--text-xs);
  color: var(--color-text-muted);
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
    gap: var(--space-sm);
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
  :deep(.threat-metric),
  :deep(.order-step) {
    break-inside: avoid;
  }

  .coaching-print__grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  :deep(.comparison__columns) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-xs);
  }

  :deep(.order-stage__list) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  :deep(.invest-panel__grid) {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  :deep(.threat-grid) {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }

  :deep(.insights__list),
  :deep(.enemy-list) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
