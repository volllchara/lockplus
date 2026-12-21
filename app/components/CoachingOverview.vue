<script setup lang="ts">
import type {
  CoachingDimensionKey,
  MatchCoachingReport,
  ThreatSeverity,
} from '~~/shared/types/deadlock'
import { Coins, Compass, Crosshair, Flame, Sparkles, Swords } from '@lucide/vue'
import { formatDuration, formatSoulsExact } from '~/utils/formatters'

const props = defineProps<{
  coaching: MatchCoachingReport
  heroName: string
}>()

const DIMENSION_LABELS: Record<CoachingDimensionKey, string> = {
  laning: 'Линия',
  economy: 'Экономика',
  abilities: 'Способности',
  positioning: 'Позиция',
  build: 'Билд',
}

const scoreCards = computed(() => [
  {
    key: 'overall',
    label: 'Общая оценка',
    value: props.coaching.scores.overall,
    primary: true,
  },
  {
    key: 'laning',
    label: 'Линия',
    value: props.coaching.scores.laning,
    primary: false,
  },
  {
    key: 'economy',
    label: 'Экономика',
    value: props.coaching.scores.economy,
    primary: false,
  },
  {
    key: 'abilities',
    label: 'Способности',
    value: props.coaching.scores.abilities,
    primary: false,
  },
  {
    key: 'positioning',
    label: 'Позиция',
    value: props.coaching.scores.positioning,
    primary: false,
  },
  {
    key: 'build',
    label: 'Билд',
    value: props.coaching.scores.build,
    primary: false,
  },
])

function scoreTone(score: number): 'good' | 'warn' | 'danger' {
  if (score >= 75)
    return 'good'
  if (score >= 55)
    return 'warn'
  return 'danger'
}

function priorityTone(priority: ThreatSeverity): 'danger' | 'warn' | 'good' {
  if (priority === 'high')
    return 'danger'
  if (priority === 'medium')
    return 'warn'
  return 'good'
}

const laningVerdictMeta = computed(() => {
  const v = props.coaching.laning.verdict
  if (v === 'won')
    return { label: 'Линия выиграна', tone: 'good' as const }
  if (v === 'lost')
    return { label: 'Линия проиграна', tone: 'danger' as const }
  return { label: 'Ровная линия', tone: 'warn' as const }
})

// Build inline SVG polyline coordinates for Economy Curve (Player NW vs Rank Benchmark)
const chartGeometry = computed(() => {
  const pts = props.coaching.economy.curveComparison
  if (pts.length < 2)
    return null

  const width = 340
  const height = 112
  const padX = 8
  const padY = 10
  const maxMin = Math.max(1, pts.at(-1)!.minute)
  const maxNw = Math.max(
    4000,
    ...pts.map(p => Math.max(p.playerNw, p.benchNw ?? 0)),
  )

  const mapX = (m: number) => padX + (m / maxMin) * (width - padX * 2)
  const mapY = (nw: number) => height - padY - (nw / maxNw) * (height - padY * 2)

  const playerPoints = pts
    .map(p => `${mapX(p.minute).toFixed(1)},${mapY(p.playerNw).toFixed(1)}`)
    .join(' ')

  const benchValid = pts.filter(p => p.benchNw !== null)
  const benchPoints = benchValid.length >= 2
    ? benchValid
        .map(p => `${mapX(p.minute).toFixed(1)},${mapY(p.benchNw!).toFixed(1)}`)
        .join(' ')
    : ''

  return {
    width,
    height,
    playerPoints,
    benchPoints,
    maxMin,
    maxNw,
  }
})

const goldSourceSegments = computed(() => {
  const gs = props.coaching.economy.goldSources
  const items = [
    { key: 'lane', label: 'Крипы', value: gs.laneCreeps },
    { key: 'neutrals', label: 'Нейтралы', value: gs.neutrals },
    { key: 'kills', label: 'Килы/Ассисты', value: gs.killsAndAssists },
    { key: 'boss', label: 'Объективы', value: gs.objectives },
    { key: 'breakables', label: 'Ящики/Урна', value: gs.breakablesAndUrn },
  ].filter(i => i.value > 0)

  const total = items.reduce((s, i) => s + i.value, 0)
  if (total <= 0)
    return []
  return items.map(i => ({
    ...i,
    pct: Math.round((i.value / total) * 100),
  }))
})

function phaseLabel(phase: 'lane' | 'mid' | 'late'): string {
  if (phase === 'lane')
    return 'Линия'
  if (phase === 'mid')
    return 'Мид'
  return 'Лейт'
}
</script>

<template>
  <div class="coaching-stack">
    <!-- Top-3 Prioritized Action Plan -->
    <UiPanel
      title="Что сделать лучше в следующем матче"
      subtitle="Топ приоритетных точек роста по всем аспектам игры"
      heading-id="coaching-actions-heading"
      tone="accent"
    >
      <ol class="action-list">
        <li
          v-for="(action, idx) in coaching.topActions"
          :key="action.id"
          class="action-card"
          :class="`action-card--${action.priority}`"
        >
          <div class="action-card__head">
            <span class="action-card__num">{{ idx + 1 }}</span>
            <div class="action-card__badges">
              <UiBadge :tone="priorityTone(action.priority)" size="sm">
                {{ DIMENSION_LABELS[action.dimension] }}
              </UiBadge>
              <UiBadge tone="neutral" size="sm">
                {{ action.impactLabel }}
              </UiBadge>
            </div>
          </div>
          <h3 class="action-card__title">
            {{ action.title }}
          </h3>
          <p class="action-card__evidence">
            {{ action.evidence }}
          </p>
          <p class="action-card__rec">
            {{ action.recommendation }}
          </p>
        </li>
      </ol>
    </UiPanel>

    <!-- 5-Dimension Scorecard -->
    <dl class="score-strip" aria-label="Оценки по 5 измерениям матча">
      <div
        v-for="card in scoreCards"
        :key="card.key"
        class="score-tile"
        :class="[`score-tile--${scoreTone(card.value)}`, { 'score-tile--primary': card.primary }]"
      >
        <dt class="score-tile__label">
          {{ card.label }}
        </dt>
        <dd class="score-tile__value">
          {{ card.value }}<span>/100</span>
        </dd>
        <div class="score-tile__bar" aria-hidden="true">
          <span class="score-tile__fill" :style="{ width: `${card.value}%` }" />
        </div>
      </div>
    </dl>

    <!-- 2x2 Deep-Dive Coaching Panels -->
    <div class="coaching-grid">
      <!-- 1. Laning (0-9m) -->
      <UiPanel title="Лайнинг (0-9 мин)" heading-id="coaching-laning-heading">
        <template #actions>
          <UiBadge :tone="laningVerdictMeta.tone">
            {{ laningVerdictMeta.label }}
          </UiBadge>
        </template>

        <p class="dim-summary">
          <Swords :size="14" :stroke-width="2" aria-hidden="true" />
          {{ coaching.laning.summary }}
        </p>

        <dl class="dim-kpis">
          <div class="dim-kpi">
            <dt>Линия</dt>
            <dd>{{ coaching.laning.laneName }}</dd>
          </div>
          <div v-if="coaching.laning.netWorthAt9m !== null" class="dim-kpi">
            <dt>Души к 9:00</dt>
            <dd>
              {{ formatSoulsExact(coaching.laning.netWorthAt9m) }}
              <span
                v-if="coaching.laning.laneDiffAt9m !== null"
                class="dim-kpi__delta"
                :class="coaching.laning.laneDiffAt9m >= 0 ? 'dim-kpi__delta--pos' : 'dim-kpi__delta--neg'"
              >
                {{ coaching.laning.laneDiffAt9m >= 0 ? '+' : '' }}{{ coaching.laning.laneDiffAt9m.toLocaleString('ru-RU') }}
              </span>
            </dd>
          </div>
          <div v-if="coaching.laning.csEfficiencyPct !== null" class="dim-kpi">
            <dt>Добивание крипов</dt>
            <dd>
              {{ coaching.laning.csEfficiencyPct }}%
              <span>({{ coaching.laning.creepKillsAt9m }}/{{ coaching.laning.possibleCreepsAt9m }})</span>
            </dd>
          </div>
          <div v-if="coaching.laning.deniesAt9m !== null" class="dim-kpi">
            <dt>Денаи (0-9м)</dt>
            <dd>{{ coaching.laning.deniesAt9m }}</dd>
          </div>
          <div class="dim-kpi">
            <dt>Ранние смерти</dt>
            <dd>{{ coaching.laning.earlyDeaths }}</dd>
          </div>
          <div v-if="coaching.laning.benchNetWorthAt9m !== null" class="dim-kpi">
            <dt>Норма ранга (9:00)</dt>
            <dd>{{ formatSoulsExact(coaching.laning.benchNetWorthAt9m) }}</dd>
          </div>
        </dl>
      </UiPanel>

      <!-- 2. Economy & Tempo -->
      <UiPanel title="Экономика и темп" heading-id="coaching-economy-heading">
        <template #actions>
          <UiBadge v-if="coaching.economy.netWorthZScore !== null" tone="neutral">
            {{ coaching.economy.netWorthZScore >= 0 ? '+' : '' }}{{ coaching.economy.netWorthZScore }}σ к рангу
          </UiBadge>
        </template>

        <p class="dim-summary">
          <Coins :size="14" :stroke-width="2" aria-hidden="true" />
          {{ coaching.economy.summary }}
        </p>

        <!-- Soul curve SVG -->
        <div v-if="chartGeometry" class="curve-box">
          <div class="curve-box__legend">
            <span class="curve-box__key curve-box__key--player">{{ heroName }}</span>
            <span v-if="chartGeometry.benchPoints" class="curve-box__key curve-box__key--bench">
              Среднее по рангу
            </span>
          </div>
          <svg
            class="curve-box__svg"
            :viewBox="`0 0 ${chartGeometry.width} ${chartGeometry.height}`"
            role="img"
            aria-label="Кривая душ по минутам в сравнении со средним по рангу"
          >
            <polyline
              v-if="chartGeometry.benchPoints"
              class="curve-box__line curve-box__line--bench"
              fill="none"
              :points="chartGeometry.benchPoints"
            />
            <polyline
              class="curve-box__line curve-box__line--player"
              fill="none"
              :points="chartGeometry.playerPoints"
            />
          </svg>
        </div>

        <!-- Gold sources breakdown -->
        <div v-if="goldSourceSegments.length > 0" class="gold-bar-wrap">
          <div class="gold-bar" role="img" aria-label="Источники душ">
            <span
              v-for="seg in goldSourceSegments"
              :key="seg.key"
              class="gold-bar__seg"
              :class="`gold-bar__seg--${seg.key}`"
              :style="{ width: `${seg.pct}%` }"
            />
          </div>
          <ul class="gold-bar-legend">
            <li v-for="seg in goldSourceSegments" :key="seg.key">
              <span class="gold-bar-dot" :class="`gold-bar-dot--${seg.key}`" aria-hidden="true" />
              {{ seg.label }} {{ seg.pct }}%
            </li>
          </ul>
        </div>

        <dl class="dim-kpis">
          <div class="dim-kpi">
            <dt>Душ / мин</dt>
            <dd>
              {{ coaching.economy.soulsPerMin.toLocaleString('ru-RU') }}
              <span v-if="coaching.economy.benchSoulsPerMin">
                / {{ coaching.economy.benchSoulsPerMin.toLocaleString('ru-RU') }}
              </span>
            </dd>
          </div>
          <div v-if="coaching.economy.avgUnspentSouls !== null" class="dim-kpi">
            <dt>В среднем в кармане</dt>
            <dd>
              {{ coaching.economy.avgUnspentSouls.toLocaleString('ru-RU') }}
              <span v-if="coaching.economy.lobbyAvgUnspentSouls !== null">
                / {{ coaching.economy.lobbyAvgUnspentSouls.toLocaleString('ru-RU') }} лобби
              </span>
            </dd>
          </div>
          <div class="dim-kpi">
            <dt>Вечные баффы</dt>
            <dd>
              {{ coaching.economy.permanentBuffsCount }}
              <span v-if="coaching.economy.benchPermanentBuffs !== null">
                / {{ coaching.economy.benchPermanentBuffs }} норма
              </span>
            </dd>
          </div>
        </dl>
      </UiPanel>

      <!-- 3. Ability Upgrade Order -->
      <UiPanel title="Прокачка способностей" heading-id="coaching-abilities-heading">
        <template #actions>
          <UiBadge
            v-if="coaching.abilities.avgUnspentAp !== null && coaching.abilities.avgUnspentAp >= 2.5"
            tone="warn"
          >
            В запасе ~{{ coaching.abilities.avgUnspentAp }} AP
          </UiBadge>
        </template>

        <p class="dim-summary">
          <Sparkles :size="14" :stroke-width="2" aria-hidden="true" />
          {{ coaching.abilities.summary }}
        </p>

        <div v-if="coaching.abilities.unlockOrder.length > 0" class="unlock-strip">
          <span class="unlock-strip__label">Порядок открытия:</span>
          <ol class="unlock-strip__list">
            <li v-for="(ab, i) in coaching.abilities.unlockOrder" :key="ab.abilityId" class="unlock-chip">
              <span class="unlock-chip__idx">{{ i + 1 }}</span>
              <img
                v-if="ab.image"
                :src="ab.image"
                :alt="ab.name"
                width="18"
                height="18"
                loading="lazy"
              >
              <span>{{ ab.name }}</span>
            </li>
          </ol>
        </div>

        <ul v-if="coaching.abilities.maxFirstRankings.length > 0" class="ability-bars">
          <li
            v-for="row in coaching.abilities.maxFirstRankings"
            :key="row.abilityId"
            class="ability-row"
            :class="{ 'ability-row--picked': row.isPlayerChoice }"
          >
            <div class="ability-row__head">
              <span class="ability-row__name">
                {{ row.name }}
                <UiBadge v-if="row.isPlayerChoice" tone="accent" size="sm">Твой выбор</UiBadge>
              </span>
              <span class="ability-row__meta">
                <strong>{{ row.winRatePct }}% WR</strong> · {{ row.pickPct }}% пик
              </span>
            </div>
            <div class="ability-row__track" aria-hidden="true">
              <span
                class="ability-row__fill"
                :style="{ width: `${Math.min(100, Math.max(12, (row.winRatePct - 35) * 3.2))}%` }"
              />
            </div>
          </li>
        </ul>
      </UiPanel>

      <!-- 4. Positioning & Deaths Map -->
      <UiPanel title="Позиционирование и смерти" heading-id="coaching-pos-heading">
        <template #actions>
          <UiBadge :tone="coaching.positioning.burstDeaths >= 3 ? 'danger' : 'neutral'">
            Берст-смерти: {{ coaching.positioning.burstDeaths }}
          </UiBadge>
        </template>

        <p class="dim-summary">
          <Compass :size="14" :stroke-width="2" aria-hidden="true" />
          {{ coaching.positioning.summary }}
        </p>

        <div class="pos-layout">
          <!-- Minimap Death Plot -->
          <div v-if="coaching.positioning.deathPoints.length > 0" class="death-map">
            <img
              v-if="coaching.positioning.mapImage"
              class="death-map__img"
              :src="coaching.positioning.mapImage"
              alt=""
              aria-hidden="true"
            >
            <svg
              class="death-map__svg"
              viewBox="0 0 240 240"
              role="img"
              :aria-label="`Карта смертей: ${coaching.positioning.deathPoints.length} точек`"
            >
              <g v-for="pt in coaching.positioning.deathPoints" :key="pt.index">
                <circle
                  v-if="pt.isBurst"
                  :cx="pt.xNorm * 240"
                  :cy="pt.yNorm * 240"
                  r="9"
                  class="death-map__burst"
                />
                <circle
                  :cx="pt.xNorm * 240"
                  :cy="pt.yNorm * 240"
                  r="5.5"
                  class="death-map__dot"
                  :class="`death-map__dot--${pt.phase}`"
                >
                  <title>#{{ pt.index }} ({{ formatDuration(pt.gameTimeS) }}, {{ phaseLabel(pt.phase) }}) · {{ pt.killerName }} · TTK {{ pt.timeToKillS }}с</title>
                </circle>
              </g>
            </svg>
            <div class="death-map__legend">
              <span><i class="death-dot death-dot--lane" /> Линия</span>
              <span><i class="death-dot death-dot--mid" /> Мид</span>
              <span><i class="death-dot death-dot--late" /> Лейт</span>
            </div>
          </div>

          <dl class="dim-kpis dim-kpis--vertical">
            <div class="dim-kpi">
              <dt>Смерти</dt>
              <dd>
                {{ coaching.positioning.totalDeaths }}
                <span v-if="coaching.positioning.benchDeaths !== null">
                  / {{ coaching.positioning.benchDeaths }} норма
                </span>
              </dd>
            </div>
            <div v-if="coaching.positioning.avgTimeToKillS !== null" class="dim-kpi">
              <dt>Средний TTK</dt>
              <dd>{{ coaching.positioning.avgTimeToKillS }} с</dd>
            </div>
            <div class="dim-kpi">
              <dt>Время в таверне</dt>
              <dd>{{ coaching.positioning.deadTimeSharePct }}% матча</dd>
            </div>
            <div class="dim-kpi">
              <dt>По фазам</dt>
              <dd>
                {{ coaching.positioning.deathsByPhase.lane }}Л /
                {{ coaching.positioning.deathsByPhase.mid }}М /
                {{ coaching.positioning.deathsByPhase.late }}Лт
              </dd>
            </div>
            <div v-if="coaching.positioning.parrySuccess + coaching.positioning.parryMiss > 0" class="dim-kpi">
              <dt>Парирования</dt>
              <dd>
                <Flame :size="12" aria-hidden="true" />
                {{ coaching.positioning.parrySuccess }} усп. / {{ coaching.positioning.parryMiss }} пром.
              </dd>
            </div>
            <div v-if="coaching.positioning.heroHitRatePct !== null" class="dim-kpi">
              <dt>Точность / Крит</dt>
              <dd>
                <Crosshair :size="12" aria-hidden="true" />
                {{ coaching.positioning.heroHitRatePct }}%
                <span v-if="coaching.positioning.headshotRatePct !== null">
                  / {{ coaching.positioning.headshotRatePct }}% HS
                </span>
              </dd>
            </div>
          </dl>
        </div>
      </UiPanel>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.coaching-stack {
  display: flex;
  flex-direction: column;
  gap: var(--space-md);
}

.action-list {
  display: grid;
  grid-template-columns: 1fr;
  gap: var(--space-sm);

  @include bp-md {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

.action-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: var(--space-sm) var(--space-md);
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border-subtle);
  border-top-width: 2px;
  border-radius: var(--radius-sm);

  &--high {
    border-top-color: var(--color-status-danger);
  }

  &--medium {
    border-top-color: var(--color-weapon);
  }

  &--low {
    border-top-color: var(--color-vitality);
  }

  &__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-xs);
  }

  &__num {
    @include tabular-nums;

    display: inline-grid;
    place-items: center;
    width: 22px;
    height: 22px;
    font-size: var(--text-xs);
    font-weight: 700;
    color: var(--color-text-primary);
    background: var(--color-bg-inset);
    border: 1px solid var(--color-border-default);
    border-radius: var(--radius-pill);
  }

  &__badges {
    display: inline-flex;
    flex-wrap: wrap;
    gap: 4px;
  }

  &__title {
    font-size: var(--text-sm);
    font-weight: 600;
    color: var(--color-text-primary);
  }

  &__evidence {
    font-size: var(--text-xs);
    color: var(--color-text-muted);
    line-height: 1.45;
  }

  &__rec {
    margin-top: auto;
    padding-top: 6px;
    border-top: 1px solid var(--color-border-subtle);
    font-size: var(--text-xs);
    color: var(--color-text-secondary);
    line-height: 1.45;
  }
}

.score-strip {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-xs);

  @include bp-sm {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  @include bp-md {
    grid-template-columns: repeat(6, minmax(0, 1fr));
  }
}

.score-tile {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: var(--space-sm);
  background: var(--color-bg-surface);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-sm);

  &--primary {
    border-color: var(--color-border-accent);
    background: var(--color-bg-elevated);
  }

  &__label {
    @include eyebrow-label;
  }

  &__value {
    @include tabular-nums;

    font-family: var(--font-poster);
    font-size: var(--text-xl);
    line-height: 1.1;
    color: var(--color-text-primary);

    span {
      font-family: var(--font-sans);
      font-size: var(--text-2xs);
      color: var(--color-text-muted);
      margin-left: 2px;
    }
  }

  &__bar {
    height: 4px;
    border-radius: var(--radius-pill);
    background: var(--color-bg-inset);
    overflow: hidden;
  }

  &__fill {
    display: block;
    height: 100%;
    border-radius: var(--radius-pill);
    background: var(--color-vitality);
  }

  &--warn .score-tile__fill {
    background: var(--color-weapon);
  }

  &--danger .score-tile__fill {
    background: var(--color-status-danger);
  }
}

.coaching-grid {
  display: grid;
  grid-template-columns: 1fr;
  gap: var(--space-md);

  @include bp-lg {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.dim-summary {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  font-size: var(--text-xs);
  line-height: 1.5;
  color: var(--color-text-secondary);

  svg {
    flex-shrink: 0;
    margin-top: 2px;
    color: var(--color-weapon);
  }
}

.dim-kpis {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-xs);

  @include bp-sm {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  &--vertical {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    align-content: start;
  }
}

.dim-kpi {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: var(--space-xs) var(--space-sm);
  background: var(--color-bg-inset);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-xs);

  dt {
    font-size: var(--text-2xs);
    color: var(--color-text-muted);
  }

  dd {
    @include tabular-nums;

    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px;
    font-size: var(--text-sm);
    font-weight: 600;
    color: var(--color-text-primary);

    span {
      font-size: var(--text-2xs);
      font-weight: 400;
      color: var(--color-text-muted);
    }
  }

  &__delta {
    font-weight: 700;

    &--pos {
      color: var(--color-vitality-light);
    }

    &--neg {
      color: var(--color-status-danger-light);
    }
  }
}

.curve-box {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: var(--space-xs) var(--space-sm);
  background: var(--color-bg-inset);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-sm);

  &__legend {
    display: flex;
    gap: var(--space-md);
    font-size: var(--text-2xs);
    color: var(--color-text-muted);
  }

  &__key {
    display: inline-flex;
    align-items: center;
    gap: 5px;

    &::before {
      content: '';
      width: 10px;
      height: 2px;
      background: var(--color-soul);
    }

    &--bench::before {
      background: var(--color-text-muted);
    }
  }

  &__svg {
    width: 100%;
    height: 92px;
    display: block;
  }

  &__line {
    stroke-linecap: round;
    stroke-linejoin: round;

    &--player {
      stroke: var(--color-soul);
      stroke-width: 2.2;
    }

    &--bench {
      stroke: var(--color-text-muted);
      stroke-width: 1.4;
      stroke-dasharray: 4 3;
    }
  }
}

.gold-bar-wrap {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.gold-bar {
  display: flex;
  height: 8px;
  overflow: hidden;
  border-radius: var(--radius-pill);
  background: var(--color-bg-inset);

  &__seg {
    height: 100%;

    &--lane {
      background: var(--color-soul);
    }

    &--neutrals {
      background: var(--color-vitality);
    }

    &--kills {
      background: var(--color-weapon);
    }

    &--boss {
      background: var(--color-spirit);
    }

    &--breakables {
      background: var(--color-team-sapphire-bright);
    }
  }
}

.gold-bar-legend {
  @include tabular-nums;

  display: flex;
  flex-wrap: wrap;
  gap: 4px var(--space-sm);
  font-size: var(--text-2xs);
  color: var(--color-text-muted);

  li {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }
}

.gold-bar-dot {
  width: 7px;
  height: 7px;
  border-radius: var(--radius-pill);

  &--lane {
    background: var(--color-soul);
  }

  &--neutrals {
    background: var(--color-vitality);
  }

  &--kills {
    background: var(--color-weapon);
  }

  &--boss {
    background: var(--color-spirit);
  }

  &--breakables {
    background: var(--color-team-sapphire-bright);
  }
}

.unlock-strip {
  display: flex;
  flex-direction: column;
  gap: 6px;

  &__label {
    font-size: var(--text-2xs);
    color: var(--color-text-muted);
  }

  &__list {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
}

.unlock-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 8px 3px 4px;
  font-size: var(--text-xs);
  color: var(--color-text-primary);
  background: var(--color-bg-inset);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-xs);

  &__idx {
    @include tabular-nums;

    display: inline-grid;
    place-items: center;
    width: 16px;
    height: 16px;
    font-size: var(--text-2xs);
    font-weight: 700;
    color: var(--color-text-muted);
    background: var(--color-bg-elevated);
    border-radius: 3px;
  }

  img {
    border-radius: 3px;
    object-fit: cover;
  }
}

.ability-bars {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
}

.ability-row {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 6px var(--space-sm);
  background: var(--color-bg-inset);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-xs);

  &--picked {
    border-color: var(--color-weapon-border);
  }

  &__head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-xs);
    font-size: var(--text-xs);
  }

  &__name {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-weight: 600;
    color: var(--color-text-primary);
  }

  &__meta {
    @include tabular-nums;

    color: var(--color-text-muted);

    strong {
      color: var(--color-text-primary);
    }
  }

  &__track {
    height: 5px;
    border-radius: var(--radius-pill);
    background: var(--color-bg-elevated);
    overflow: hidden;
  }

  &__fill {
    display: block;
    height: 100%;
    background: var(--color-spirit);
  }
}

.pos-layout {
  display: grid;
  grid-template-columns: 1fr;
  gap: var(--space-sm);

  @include bp-sm {
    grid-template-columns: 180px minmax(0, 1fr);
    align-items: start;
  }
}

.death-map {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 6px;
  background: var(--color-bg-inset);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-sm);

  &__img {
    position: absolute;
    inset: 6px 6px 24px;
    width: calc(100% - 12px);
    height: calc(100% - 30px);
    object-fit: contain;
    opacity: 0.28;
    filter: invert(0.85);
    pointer-events: none;
  }

  &__svg {
    position: relative;
    width: 100%;
    aspect-ratio: 1 / 1;
    display: block;
  }

  &__burst {
    fill: none;
    stroke: var(--color-status-danger);
    stroke-width: 1.6;
    stroke-dasharray: 2 2;
  }

  &__dot {
    stroke: var(--color-bg-canvas);
    stroke-width: 1.5;

    &--lane {
      fill: var(--color-weapon);
    }

    &--mid {
      fill: var(--color-spirit);
    }

    &--late {
      fill: var(--color-status-danger);
    }
  }

  &__legend {
    display: flex;
    justify-content: space-between;
    font-size: var(--text-2xs);
    color: var(--color-text-muted);

    span {
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }
  }
}

.death-dot {
  width: 7px;
  height: 7px;
  border-radius: var(--radius-pill);
  display: inline-block;

  &--lane {
    background: var(--color-weapon);
  }

  &--mid {
    background: var(--color-spirit);
  }

  &--late {
    background: var(--color-status-danger);
  }
}
</style>
