<script setup lang="ts">
import type {
  CoachingDimensionKey,
  MatchCoachingReport,
  ThreatSeverity,
} from '~~/shared/types/deadlock'
import { Coins, Compass, Crosshair, Flame, Sparkles, Swords } from '@lucide/vue'
import { formatSoulsExact } from '~/utils/formatters'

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

function scoreMeterTone(score: number): 'vitality' | 'weapon' | 'danger' {
  if (score >= 75)
    return 'vitality'
  if (score >= 55)
    return 'weapon'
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
            <span class="action-card__num">0{{ idx + 1 }}</span>
            <div class="action-card__badges">
              <UiBadge :tone="priorityTone(action.priority)">
                {{ DIMENSION_LABELS[action.dimension] }}
              </UiBadge>
              <UiBadge tone="neutral">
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
    <ul class="score-strip" aria-label="Оценки по 5 измерениям матча">
      <li
        v-for="card in scoreCards"
        :key="card.key"
        class="score-tile"
        :class="{ 'score-tile--primary': card.primary }"
      >
        <span class="score-tile__label">{{ card.label }}</span>
        <span class="score-tile__value">
          {{ card.value }}<span>/100</span>
        </span>
        <UiMeter :value="card.value" :tone="scoreMeterTone(card.value)" height="xs" />
      </li>
    </ul>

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
          <UiStat label="Линия" :value="coaching.laning.laneName" boxed />
          <UiStat
            v-if="coaching.laning.netWorthAt9m !== null"
            label="Души к 9:00"
            boxed
          >
            {{ formatSoulsExact(coaching.laning.netWorthAt9m) }}
            <span
              v-if="coaching.laning.laneDiffAt9m !== null"
              class="dim-delta"
              :class="coaching.laning.laneDiffAt9m >= 0 ? 'dim-delta--pos' : 'dim-delta--neg'"
            >
              {{ coaching.laning.laneDiffAt9m >= 0 ? '+' : '' }}{{ coaching.laning.laneDiffAt9m.toLocaleString('ru-RU') }}
            </span>
          </UiStat>
          <UiStat
            v-if="coaching.laning.csEfficiencyPct !== null"
            label="Добивание крипов"
            :value="`${coaching.laning.csEfficiencyPct}%`"
            :sub="`(${coaching.laning.creepKillsAt9m}/${coaching.laning.possibleCreepsAt9m})`"
            boxed
          />
          <UiStat
            v-if="coaching.laning.deniesAt9m !== null"
            label="Денаи (0-9 мин)"
            :value="coaching.laning.deniesAt9m"
            boxed
          />
          <UiStat label="Ранние смерти" :value="coaching.laning.earlyDeaths" boxed />
          <UiStat
            v-if="coaching.laning.benchNetWorthAt9m !== null"
            label="Норма ранга (9:00)"
            :value="formatSoulsExact(coaching.laning.benchNetWorthAt9m)"
            boxed
          />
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

        <EconomyCurveChart :economy="coaching.economy" :hero-name="heroName" />

        <dl class="dim-kpis dim-kpis--economy">
          <UiStat
            label="Душ / мин"
            :value="coaching.economy.soulsPerMin.toLocaleString('ru-RU')"
            :sub="coaching.economy.benchSoulsPerMin ? `/ ${coaching.economy.benchSoulsPerMin.toLocaleString('ru-RU')}` : undefined"
            boxed
          />
          <UiStat
            v-if="coaching.economy.avgUnspentSouls !== null"
            label="В кармане (ср.)"
            :value="coaching.economy.avgUnspentSouls.toLocaleString('ru-RU')"
            :sub="coaching.economy.lobbyAvgUnspentSouls !== null ? `/ ${coaching.economy.lobbyAvgUnspentSouls.toLocaleString('ru-RU')}` : undefined"
            boxed
          />
          <UiStat
            label="Вечные баффы"
            :value="coaching.economy.permanentBuffsCount"
            :sub="coaching.economy.benchPermanentBuffs !== null ? `/ ${coaching.economy.benchPermanentBuffs} норма` : undefined"
            boxed
          />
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
          <span class="unlock-strip__label">Порядок открытия</span>
          <ol class="unlock-strip__list">
            <li v-for="(ab, i) in coaching.abilities.unlockOrder" :key="ab.abilityId" class="unlock-chip">
              <span class="unlock-chip__idx">{{ i + 1 }}</span>
              <img
                v-if="ab.image"
                :src="ab.image"
                alt=""
                aria-hidden="true"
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
                <UiBadge v-if="row.isPlayerChoice" tone="accent">Твой выбор</UiBadge>
              </span>
              <span class="ability-row__meta">
                <strong>{{ row.winRatePct }}% WR</strong> · {{ row.pickPct }}% пик
              </span>
            </div>
            <UiMeter
              :value="Math.min(100, Math.max(12, (row.winRatePct - 35) * 3.2))"
              tone="spirit"
              height="xs"
            />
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
          <DeathMapPlot
            v-if="coaching.positioning.deathPoints.length > 0"
            :death-points="coaching.positioning.deathPoints"
            :map-image="coaching.positioning.mapImage"
          />

          <dl class="pos-kpis">
            <UiStat
              label="Смерти"
              :value="coaching.positioning.totalDeaths"
              :sub="coaching.positioning.benchDeaths !== null ? `/ ${coaching.positioning.benchDeaths} норма` : undefined"
              layout="inline"
              size="sm"
              boxed
            />
            <UiStat
              v-if="coaching.positioning.avgTimeToKillS !== null"
              label="Средний TTK"
              :value="`${coaching.positioning.avgTimeToKillS} с`"
              layout="inline"
              size="sm"
              boxed
            />
            <UiStat
              label="Время в таверне"
              :value="`${coaching.positioning.deadTimeSharePct}% матча`"
              layout="inline"
              size="sm"
              boxed
            />
            <UiStat
              label="По фазам"
              :value="`${coaching.positioning.deathsByPhase.lane}Л / ${coaching.positioning.deathsByPhase.mid}М / ${coaching.positioning.deathsByPhase.late}Лт`"
              layout="inline"
              size="sm"
              boxed
            />
            <UiStat
              v-if="coaching.positioning.parrySuccess + coaching.positioning.parryMiss > 0"
              label="Парирования"
              layout="inline"
              size="sm"
              boxed
            >
              <span class="dim-inline-val">
                <Flame :size="12" aria-hidden="true" />
                <span>{{ coaching.positioning.parrySuccess }} усп. / {{ coaching.positioning.parryMiss }} пром.</span>
              </span>
            </UiStat>
            <UiStat
              v-if="coaching.positioning.heroHitRatePct !== null"
              label="Точность / Крит"
              layout="inline"
              size="sm"
              boxed
            >
              <span class="dim-inline-val">
                <Crosshair :size="12" aria-hidden="true" />
                <span>
                  {{ coaching.positioning.heroHitRatePct }}%<template v-if="coaching.positioning.headshotRatePct !== null"> / {{ coaching.positioning.headshotRatePct }}% HS</template>
                </span>
              </span>
            </UiStat>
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

  @container workspace-main (min-width: 720px) {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

.action-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  padding: var(--space-sm) var(--space-md);
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border-subtle);
  border-top-width: 2px;
  border-radius: var(--radius-xs);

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

    font-family: var(--font-display);
    font-size: var(--text-lg);
    line-height: 1;
    color: var(--color-weapon-light);
  }

  &__badges {
    display: inline-flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: var(--space-2xs);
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
    padding-top: var(--space-xs);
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

  @container workspace-main (min-width: 480px) {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  @container workspace-main (min-width: 780px) {
    grid-template-columns: repeat(6, minmax(0, 1fr));
  }
}

.score-tile {
  display: flex;
  flex-direction: column;
  gap: var(--space-2xs);
  min-width: 0;
  padding: var(--space-sm);
  background: var(--color-bg-surface);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-xs);

  &--primary {
    border-color: var(--color-border-brass);
    background: var(--color-bg-elevated);
  }

  &__label {
    @include eyebrow-label;
    @include truncate;
  }

  &__value {
    @include tabular-nums;

    font-family: var(--font-display);
    font-size: var(--text-xl);
    line-height: 1.05;
    color: var(--color-text-primary);

    span {
      font-family: var(--font-sans);
      font-size: var(--text-2xs);
      color: var(--color-text-muted);
      margin-left: var(--space-3xs);
    }
  }
}

.coaching-grid {
  display: grid;
  grid-template-columns: 1fr;
  align-items: start;
  gap: var(--space-md);

  @container workspace-main (min-width: 820px) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.dim-summary {
  display: flex;
  align-items: flex-start;
  gap: var(--space-xs);
  font-size: var(--text-xs);
  line-height: 1.5;
  color: var(--color-text-secondary);

  svg {
    flex-shrink: 0;
    margin-top: var(--space-3xs);
    color: var(--color-weapon);
  }
}

.dim-kpis {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-xs);

  &--economy {
    grid-template-columns: 1fr;

    @container workspace-main (min-width: 440px) {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }
}

.dim-delta {
  font-size: var(--text-2xs);
  font-weight: 700;

  &--pos {
    color: var(--color-vitality-light);
  }

  &--neg {
    color: var(--color-status-danger-light);
  }
}

.dim-inline-val {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: var(--space-2xs);
  min-width: 0;
  text-align: right;

  svg {
    flex-shrink: 0;
  }
}

.unlock-strip {
  display: flex;
  flex-direction: column;
  gap: var(--space-2xs);

  &__label {
    @include eyebrow-label;
  }

  &__list {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2xs);
  }
}

.unlock-chip {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2xs);
  padding: var(--space-2xs) var(--space-xs) var(--space-2xs) var(--space-2xs);
  font-size: var(--text-xs);
  color: var(--color-text-primary);
  background: var(--color-bg-inset);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-xs);

  &__idx {
    @include tabular-nums;

    display: inline-grid;
    place-items: center;
    width: 18px;
    height: 18px;
    font-size: var(--text-2xs);
    font-weight: 700;
    color: var(--color-weapon-light);
    background: var(--color-bg-elevated);
    border-radius: var(--radius-xs);
  }

  img {
    border-radius: var(--radius-xs);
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
  gap: var(--space-2xs);
  padding: var(--space-xs) var(--space-sm);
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
    gap: var(--space-2xs);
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
}

.pos-layout {
  display: grid;
  grid-template-columns: 1fr;
  gap: var(--space-sm);

  @container workspace-main (min-width: 480px) {
    grid-template-columns: 160px minmax(0, 1fr);
    align-items: start;
  }
}

.pos-kpis {
  display: flex;
  flex-direction: column;
  gap: var(--space-2xs);
}
</style>
