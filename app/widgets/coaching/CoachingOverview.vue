<script setup lang="ts">
import type { MatchCoachingReport } from '~~/shared/types/deadlock'
import { Coins, Compass, Crosshair, Flame, Sparkles, Swords } from '@lucide/vue'
import {
  BURST_DEATH_WARN_COUNT,
  UNSPENT_AP_WARN,
} from '~~/shared/constants/analysis-thresholds'
import { formatSoulsExact } from '~/utils/formatters'

const props = defineProps<{
  coaching: MatchCoachingReport
  heroName: string
}>()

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
  <div class="coaching-overview">
    <!-- Top-3 Prioritized Action Plan -->
    <UiPanel
      title="Что сделать лучше в следующем матче"
      subtitle="Топ приоритетных точек роста по всем аспектам игры"
      heading-id="coaching-actions-heading"
      tone="accent"
    >
      <CoachingActionList :actions="coaching.topActions" />
    </UiPanel>

    <!-- 5-Dimension Scorecard -->
    <ul class="coaching-scores" aria-label="Оценки по 5 измерениям матча">
      <li
        v-for="card in scoreCards"
        :key="card.key"
        class="coaching-score"
        :class="{ 'coaching-score--primary': card.primary }"
      >
        <span class="coaching-score__label">{{ card.label }}</span>
        <span class="coaching-score__value">
          {{ card.value }}<span>/100</span>
        </span>
        <UiMeter :value="card.value" :tone="scoreMeterTone(card.value)" height="xs" />
      </li>
    </ul>

    <!-- Deep-Dive Coaching Panels (2-col top row + full-width Economy & Positioning) -->
    <div class="coaching-grid">
      <!-- 1. Laning (0-9m) -->
      <UiPanel title="Лайнинг (0-9 мин)" heading-id="coaching-laning-heading">
        <template #actions>
          <UiBadge :tone="laningVerdictMeta.tone">
            {{ laningVerdictMeta.label }}
          </UiBadge>
        </template>

        <p class="coaching-dim-summary">
          <Swords :size="14" :stroke-width="2" aria-hidden="true" />
          {{ coaching.laning.summary }}
        </p>

        <dl class="coaching-dim-kpis">
          <UiStat label="Линия" :value="coaching.laning.laneName" boxed />
          <UiStat
            v-if="coaching.laning.netWorthAt9m !== null"
            label="Души к 9:00"
            boxed
          >
            {{ formatSoulsExact(coaching.laning.netWorthAt9m) }}
            <span
              v-if="coaching.laning.laneDiffAt9m !== null"
              class="coaching-dim-delta"
              :class="coaching.laning.laneDiffAt9m >= 0 ? 'coaching-dim-delta--pos' : 'coaching-dim-delta--neg'"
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

      <!-- 2. Ability Upgrade Order -->
      <UiPanel title="Прокачка способностей" heading-id="coaching-abilities-heading">
        <template #actions>
          <UiBadge
            v-if="coaching.abilities.avgUnspentAp !== null && coaching.abilities.avgUnspentAp >= UNSPENT_AP_WARN"
            tone="warn"
          >
            В запасе ~{{ coaching.abilities.avgUnspentAp }} AP
          </UiBadge>
          <UiBadge v-else-if="!coaching.usedAbilityStats" tone="neutral">
            Без мета-статистики
          </UiBadge>
        </template>

        <p class="coaching-dim-summary">
          <Sparkles :size="14" :stroke-width="2" aria-hidden="true" />
          {{ coaching.abilities.summary }}
        </p>

        <div v-if="coaching.abilities.unlockOrder.length > 0" class="coaching-unlock-strip">
          <span class="coaching-unlock-strip__label">Порядок открытия</span>
          <ol class="coaching-unlock-strip__list">
            <li v-for="(ab, i) in coaching.abilities.unlockOrder" :key="ab.abilityId" class="coaching-unlock-chip">
              <span class="coaching-unlock-chip__idx">{{ i + 1 }}</span>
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

        <ul v-if="coaching.abilities.maxFirstRankings.length > 0" class="coaching-ability-bars">
          <li
            v-for="row in coaching.abilities.maxFirstRankings"
            :key="row.abilityId"
            class="coaching-ability-row"
            :class="{ 'coaching-ability-row--picked': row.isPlayerChoice }"
          >
            <div class="coaching-ability-row__head">
              <span class="coaching-ability-row__name">
                {{ row.name }}
                <UiBadge v-if="row.isPlayerChoice" tone="accent">Твой выбор</UiBadge>
              </span>
              <span class="coaching-ability-row__meta">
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

      <!-- 3. Economy & Tempo (Full Width) -->
      <UiPanel
        class="coaching-grid__wide"
        title="Экономика и темп"
        heading-id="coaching-economy-heading"
      >
        <template #actions>
          <UiBadge v-if="coaching.economy.netWorthZScore !== null" tone="neutral">
            {{ coaching.economy.netWorthZScore >= 0 ? '+' : '' }}{{ coaching.economy.netWorthZScore }}σ к рангу
          </UiBadge>
          <UiBadge v-else-if="!coaching.usedPerformanceCurve" tone="neutral">
            Без нормы ранга
          </UiBadge>
        </template>

        <p class="coaching-dim-summary">
          <Coins :size="14" :stroke-width="2" aria-hidden="true" />
          {{ coaching.economy.summary }}
        </p>

        <CoachingEconomyChart :economy="coaching.economy" :hero-name="heroName" />

        <dl class="coaching-dim-kpis coaching-dim-kpis--economy">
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

      <!-- 4. Positioning & Deaths Map (Full Width) -->
      <UiPanel
        class="coaching-grid__wide"
        title="Позиционирование и смерти"
        heading-id="coaching-pos-heading"
      >
        <template #actions>
          <UiBadge :tone="coaching.positioning.burstDeaths >= BURST_DEATH_WARN_COUNT ? 'danger' : 'neutral'">
            Берст-смерти: {{ coaching.positioning.burstDeaths }}
          </UiBadge>
        </template>

        <p class="coaching-dim-summary">
          <Compass :size="14" :stroke-width="2" aria-hidden="true" />
          {{ coaching.positioning.summary }}
        </p>

        <div
          class="coaching-pos-layout"
          :class="{ 'coaching-pos-layout--with-map': coaching.positioning.deathPoints.length > 0 }"
        >
          <CoachingDeathMap
            v-if="coaching.positioning.deathPoints.length > 0"
            :points="coaching.positioning.deathPoints"
            :map-image="coaching.positioning.mapImage"
          />

          <dl class="coaching-pos-kpis">
            <UiStat
              label="Смерти"
              :value="coaching.positioning.totalDeaths"
              :sub="coaching.positioning.benchDeaths !== null ? `/ ${coaching.positioning.benchDeaths} норма` : undefined"
              boxed
            />
            <UiStat
              v-if="coaching.positioning.avgTimeToKillS !== null"
              label="Средний TTK"
              :value="`${coaching.positioning.avgTimeToKillS} с`"
              boxed
            />
            <UiStat
              label="Время в таверне"
              :value="`${coaching.positioning.deadTimeSharePct}% матча`"
              boxed
            />
            <UiStat
              label="По фазам"
              :value="`${coaching.positioning.deathsByPhase.lane}Л / ${coaching.positioning.deathsByPhase.mid}М / ${coaching.positioning.deathsByPhase.late}Лт`"
              boxed
            />
            <UiStat
              v-if="coaching.positioning.parrySuccess + coaching.positioning.parryMiss > 0"
              label="Парирования"
              boxed
            >
              <span class="coaching-dim-inline-val">
                <Flame :size="12" aria-hidden="true" />
                <span>{{ coaching.positioning.parrySuccess }} усп. / {{ coaching.positioning.parryMiss }} пром.</span>
              </span>
            </UiStat>
            <UiStat
              v-if="coaching.positioning.heroHitRatePct !== null"
              label="Точность / Крит"
              boxed
            >
              <span class="coaching-dim-inline-val">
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
.coaching-overview {
  display: flex;
  flex-direction: column;
  gap: var(--space-md);
}

.coaching-scores {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-xs);

  @container (min-width: 480px) {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  @container (min-width: 780px) {
    grid-template-columns: repeat(6, minmax(0, 1fr));
  }
}

.coaching-score {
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
  align-items: stretch;
  gap: var(--space-md);

  @container (min-width: 820px) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  &__wide {
    grid-column: 1 / -1;
  }
}

.coaching-dim-summary {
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

.coaching-dim-kpis {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-xs);

  &--economy {
    grid-template-columns: 1fr;

    @container (min-width: 440px) {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }
}

.coaching-dim-delta {
  font-size: var(--text-2xs);
  font-weight: 700;

  &--pos {
    color: var(--color-vitality-light);
  }

  &--neg {
    color: var(--color-status-danger-light);
  }
}

.coaching-dim-inline-val {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2xs);
  min-width: 0;

  svg {
    flex-shrink: 0;
  }
}

.coaching-unlock-strip {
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

.coaching-unlock-chip {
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

.coaching-ability-bars {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
}

.coaching-ability-row {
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

.coaching-pos-layout {
  display: grid;
  grid-template-columns: 1fr;
  gap: var(--space-md);

  &--with-map {
    @container (min-width: 480px) {
      grid-template-columns: 180px minmax(0, 1fr);
      align-items: start;
    }

    @container (min-width: 720px) {
      grid-template-columns: 240px minmax(0, 1fr);
    }
  }
}

.coaching-pos-kpis {
  display: grid;
  grid-template-columns: 1fr;
  gap: var(--space-xs);

  @container (min-width: 680px) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
