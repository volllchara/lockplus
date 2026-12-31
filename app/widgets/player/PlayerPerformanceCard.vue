<script setup lang="ts">
import type { PlayerRecentPerformance } from '~~/shared/types/deadlock'
import { formatCountRu } from '~~/shared/utils/pluralize'
import { formatSoulsExact, gradeToBadgeTone } from '~/utils/formatters'

const props = defineProps<{
  performance: PlayerRecentPerformance
}>()

const chronologicalDots = computed(() => [...props.performance.formDots].reverse())

const gradeTone = computed(() =>
  props.performance.grade
    ? gradeToBadgeTone(props.performance.grade)
    : 'neutral',
)

const streakLabel = computed(() => {
  if (!props.performance.streakKind || props.performance.streakCount < 2)
    return null
  return props.performance.streakKind === 'win'
    ? `Серия: ${formatCountRu(props.performance.streakCount, 'победа', 'победы', 'побед')}`
    : `Серия: ${formatCountRu(props.performance.streakCount, 'поражение', 'поражения', 'поражений')}`
})

const subtitleText = computed(() => {
  if (props.performance.benchmarkRankLabel)
    return `Калибровка по норме героев на ранге ${props.performance.benchmarkRankLabel}`
  return 'Сводка по последним играм без ранговой калибровки'
})

function pillarTone(score: number): 'soul' | 'vitality' | 'weapon' | 'danger' {
  if (score >= 76)
    return 'soul'
  if (score >= 60)
    return 'vitality'
  if (score >= 45)
    return 'weapon'
  return 'danger'
}

const BENCHMARK_MARKER = [
  { pct: 56 },
]
</script>

<template>
  <UiPanel
    class="perf-card"
    :caption="`ФОРМА · ${performance.sampleMatches} ИГР`"
    :title="`Перформанс за ${performance.sampleMatches} игр`"
    :subtitle="subtitleText"
    heading-id="player-performance-heading"
  >
    <template v-if="performance.grade && performance.score !== null" #actions>
      <div class="perf-card__grade-box">
        <UiBadge
          variant="stamp"
          :tone="gradeTone"
          size="md"
        >
          <span class="perf-card__grade">{{ performance.grade }}</span>
        </UiBadge>
        <span class="perf-card__score">{{ performance.score }} / 99</span>
      </div>
    </template>

    <!-- 20-game form strip -->
    <div class="perf-form">
      <div class="perf-form__head">
        <span class="perf-form__record">
          <strong>{{ performance.wins }}W - {{ performance.losses }}L</strong>
          <span
            class="perf-form__wr"
            :class="performance.winRatePct >= 52 ? 'perf-form__wr--good' : performance.winRatePct <= 47 ? 'perf-form__wr--bad' : undefined"
          >
            ({{ performance.winRatePct }}%)
          </span>
        </span>
        <UiBadge
          v-if="streakLabel"
          variant="tag"
          :tone="performance.streakKind === 'win' ? 'good' : 'danger'"
          size="sm"
        >
          {{ streakLabel }}
        </UiBadge>
      </div>

      <ol
        class="perf-form__strip"
        :style="{ '--dot-count': Math.max(1, chronologicalDots.length) }"
        aria-label="Результаты последних игр (слева направо: от ранних к последним)"
      >
        <li
          v-for="dot in chronologicalDots"
          :key="dot.matchId"
          class="perf-form__dot"
          :class="dot.won ? 'perf-form__dot--win' : 'perf-form__dot--loss'"
          :title="`${dot.heroName} · ${dot.won ? 'Победа' : 'Поражение'} · ${dot.kills}/${dot.deaths}/${dot.assists}`"
        >
          <span class="sr-only">
            {{ dot.heroName }}: {{ dot.won ? 'Победа' : 'Поражение' }}
          </span>
        </li>
      </ol>
    </div>

    <!-- 4 calibrated pillars -->
    <div v-if="performance.pillars.length > 0" class="perf-pillars">
      <div
        v-for="pillar in performance.pillars"
        :key="pillar.key"
        class="perf-pillar"
      >
        <div class="perf-pillar__head">
          <span class="perf-pillar__label">{{ pillar.label }}</span>
          <strong class="perf-pillar__score">{{ pillar.score }}</strong>
        </div>
        <UiMeter
          :value="pillar.score"
          :tone="pillarTone(pillar.score)"
          :markers="BENCHMARK_MARKER"
          height="sm"
          striped
        />
      </div>
    </div>

    <p v-else class="perf-card__fallback-note">
      Для ранговой оценки S+..F нужно минимум 3 обычных или рейтинговых матча и доступные бенчмарки героев.
    </p>

    <!-- Compact average stats -->
    <dl class="perf-metrics">
      <div class="perf-metrics__item">
        <dt>K / D / A</dt>
        <dd>{{ performance.avgKills }} / {{ performance.avgDeaths }} / {{ performance.avgAssists }}</dd>
      </div>
      <div class="perf-metrics__item">
        <dt>Душ / мин</dt>
        <dd>{{ formatSoulsExact(performance.avgSoulsPerMin) }}</dd>
      </div>
      <div v-if="performance.avgDamagePerMin !== null" class="perf-metrics__item">
        <dt>Урон / мин</dt>
        <dd>{{ formatSoulsExact(performance.avgDamagePerMin) }}</dd>
      </div>
      <div v-if="performance.mvpTop3RatePct !== null" class="perf-metrics__item">
        <dt>Top-3 MVP</dt>
        <dd>{{ performance.mvpTop3RatePct }}%</dd>
      </div>
    </dl>
  </UiPanel>
</template>

<style lang="scss" scoped>
.perf-card {
  height: 100%;

  &__grade-box {
    display: inline-flex;
    align-items: center;
    gap: var(--space-xs);
  }

  &__grade {
    font-family: var(--font-display);
    font-size: var(--text-base);
    font-weight: 700;
    letter-spacing: 0.04em;
    min-width: 24px;
    text-align: center;
  }

  &__score {
    @include tabular-nums;

    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--color-text-secondary);
  }

  &__fallback-note {
    font-size: var(--text-xs);
    line-height: 1.45;
    color: var(--color-text-muted);
    padding: var(--space-xs) var(--space-sm);
    background: var(--color-bg-inset);
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-xs);
  }
}

.perf-form {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);

  &__head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-xs);
  }

  &__record {
    @include tabular-nums;

    display: inline-flex;
    align-items: baseline;
    gap: var(--space-2xs);
    font-size: var(--text-sm);
    color: var(--color-text-primary);
  }

  &__wr {
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--color-text-muted);

    &--good {
      color: var(--color-good-text);
    }

    &--bad {
      color: var(--color-danger-text);
    }
  }

  &__strip {
    display: grid;
    grid-template-columns: repeat(var(--dot-count, 20), minmax(0, 1fr));
    gap: var(--space-3xs);
    padding: var(--space-2xs);
    background: var(--color-bg-inset);
    border: var(--border-ink-thin);
    border-radius: var(--radius-xs);
  }

  &__dot {
    height: 12px;
    border-radius: var(--radius-xs);
    border: 1px solid var(--color-ink-shadow);

    &--win {
      background: var(--color-vitality);
    }

    &--loss {
      background: var(--color-status-danger);
    }
  }
}

.perf-pillars {
  display: grid;
  grid-template-columns: 1fr;
  gap: var(--space-xs) var(--space-md);

  @include bp-sm {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.perf-pillar {
  display: flex;
  flex-direction: column;
  gap: var(--space-2xs);
  padding: var(--space-xs) var(--space-sm);
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-xs);

  &__head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-xs);
  }

  &__label {
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--color-text-secondary);
  }

  &__score {
    @include tabular-nums;

    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--color-text-primary);
  }
}

.perf-metrics {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-xs) var(--space-md);
  padding-top: var(--space-sm);
  border-top: 1px solid var(--color-border-subtle);

  @include bp-sm {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }

  &__item {
    display: flex;
    flex-direction: column;
    gap: var(--space-3xs);

    dt {
      @include eyebrow-label;
    }

    dd {
      @include tabular-nums;

      font-size: var(--text-sm);
      font-weight: 600;
      color: var(--color-text-primary);
    }
  }
}
</style>
