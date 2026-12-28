<script setup lang="ts">
import type { MatchCoachingReport } from '~~/shared/types/deadlock'
import { Coins, Compass, Crosshair, Flame, Info, Sparkles, Swords, Target } from '@lucide/vue'
import {
  BURST_DEATH_WARN_COUNT,
  FALLOFF_MAX_WARN_PCT,
  UNSPENT_AP_WARN,
} from '~~/shared/constants/analysis-thresholds'
import { formatDuration, formatSoulsExact } from '~/utils/formatters'

const props = defineProps<{
  coaching: MatchCoachingReport
  heroName: string
}>()

const scoreCards = computed(() => {
  const s = props.coaching.scores
  const all = [
    {
      key: 'overall',
      label: 'Общая',
      value: s.overall,
      primary: true,
    },
    {
      key: 'laning',
      label: 'Линия',
      value: s.laning,
      primary: false,
    },
    {
      key: 'economy',
      label: 'Экономика',
      value: s.economy,
      primary: false,
    },
    {
      key: 'combat',
      label: 'Бой',
      value: s.combat,
      primary: false,
    },
    {
      key: 'abilities',
      label: 'Способности',
      value: s.abilities,
      primary: false,
    },
    {
      key: 'positioning',
      label: 'Позиция',
      value: s.positioning,
      primary: false,
    },
    {
      key: 'build',
      label: 'Билд',
      value: s.build,
      primary: false,
    },
  ]
  if (props.coaching.isBrawlMode)
    return all.filter(c => c.key !== 'laning')
  return all
})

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

const guardianOutcomeText = computed(() => {
  const { guardianOutcome, guardianEventTimeS } = props.coaching.laning
  const timePart = guardianEventTimeS
    ? ` (${formatDuration(guardianEventTimeS)})`
    : ''
  if (guardianOutcome === 'destroyed_first')
    return `Снесён первым${timePart}`
  if (guardianOutcome === 'lost_first')
    return `Потерян первым${timePart}`
  if (guardianOutcome === 'intact')
    return 'Устоял до 12:00'
  return null
})

const topSourceDeficits = computed(() =>
  (props.coaching.economy.sourceDiagnoses ?? [])
    .filter(d => Math.abs(d.diff) >= 600)
    .slice(0, 3),
)

const accuracyMeta = computed(() => {
  const p = props.coaching.combat.accuracyPercentile
  if (p === null)
    return null
  if (p >= 75) {
    const topPct = Math.max(1, 100 - p)
    return {
      label: `Точность: топ-${topPct}%`,
      tone: 'good' as const,
      hint: `Твоя точность попаданий по героям выше, чем у ${p}% игроков на этом герое и ранге (перцентиль P${p}).`,
    }
  }
  if (p >= 40) {
    return {
      label: `Точность: лучше ${p}% ранга`,
      tone: 'neutral' as const,
      hint: `Твоя точность попаданий по героям выше, чем у ${p}% игроков на этом герое и ранге (перцентиль P${p}).`,
    }
  }
  const belowPct = Math.max(1, 100 - p)
  return {
    label: `Точность: ниже ${belowPct}% ранга`,
    tone: 'warn' as const,
    hint: `Твоя точность попаданий по героям уступает ${belowPct}% игроков на этом герое и ранге (перцентиль P${p} из 100).`,
  }
})

const economyPaceMeta = computed(() => {
  const z = props.coaching.economy.netWorthZScore
  if (z === null)
    return null
  const sign = z >= 0
    ? '+'
    : ''
  const signedZ = `${sign}${z}σ`
  const hint = `Сравнение итогового нетворса со средним по герою на этом ранге (отклонение ${signedZ}, где 0 - средний уровень ранга).`
  if (z >= 1)
    return { label: 'Фарм сильно выше нормы', tone: 'good' as const, hint }
  if (z >= 0.35)
    return { label: 'Фарм выше нормы', tone: 'good' as const, hint }
  if (z > -0.35)
    return { label: 'Фарм в норме ранга', tone: 'neutral' as const, hint }
  if (z > -1)
    return { label: 'Фарм ниже нормы', tone: 'warn' as const, hint }
  return { label: 'Сильное отставание по фарму', tone: 'danger' as const, hint }
})

const scoresListEl = ref<HTMLUListElement | null>(null)

function syncTruncatedLabels() {
  if (!scoresListEl.value)
    return
  const labels = scoresListEl.value.querySelectorAll<HTMLElement>('.coaching-score__label')
  for (const el of labels) {
    const text = el.textContent?.trim() ?? ''
    if (el.scrollWidth > el.clientWidth && text)
      el.title = text
    else
      el.removeAttribute('title')
  }
}

let scoresResizeObserver: ResizeObserver | null = null

onMounted(() => {
  syncTruncatedLabels()
  if (!scoresListEl.value || typeof ResizeObserver === 'undefined')
    return
  scoresResizeObserver = new ResizeObserver(syncTruncatedLabels)
  scoresResizeObserver.observe(scoresListEl.value)
})

onBeforeUnmount(() => {
  scoresResizeObserver?.disconnect()
  scoresResizeObserver = null
})

watch(scoreCards, () => {
  nextTick(syncTruncatedLabels)
})
</script>

<template>
  <div class="coaching-overview">
    <!-- Top-3 Prioritized Action Plan -->
    <UiPanel
      title="Что сделать лучше в следующем матче"
      subtitle="Топ приоритетных точек роста по всем 6 осям игры"
      caption="ПЛАН РОСТА · 6 ОСЕЙ"
      heading-id="coaching-actions-heading"
      tone="accent"
    >
      <template #actions>
        <UiBadge v-if="coaching.isBrawlMode" variant="tag" tone="neutral">
          Street Brawl
        </UiBadge>
        <UiBadge v-if="coaching.playerBaseline" variant="tag" tone="neutral">
          Твой профиль: {{ coaching.playerBaseline.matchesPlayed }} игр · {{ coaching.playerBaseline.winRatePct }}% WR
        </UiBadge>
      </template>
      <CoachingActionList :actions="coaching.topActions" />
    </UiPanel>

    <!-- 6-Dimension Scorecard -->
    <ul
      ref="scoresListEl"
      class="coaching-scores"
      :class="{ 'coaching-scores--brawl': coaching.isBrawlMode }"
      aria-label="Оценки по 6 измерениям матча"
    >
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
        <UiMeter :value="card.value" :tone="scoreMeterTone(card.value)" height="xs" striped />
      </li>
    </ul>

    <!-- Deep-Dive Coaching Panels -->
    <div class="coaching-grid">
      <!-- 1. Laning (0-9m, hidden in Street Brawl) -->
      <UiPanel
        v-if="!coaching.isBrawlMode"
        title="Лайнинг (0-9 мин)"
        caption="ОСЬ I · ЛИНИЯ"
        heading-id="coaching-laning-heading"
      >
        <template #actions>
          <UiBadge v-if="coaching.laning.laneSwapped" variant="tag" tone="neutral">
            Свап линии
          </UiBadge>
          <UiBadge
            :variant="laningVerdictMeta.tone === 'danger' ? 'stamp' : 'tag'"
            :tone="laningVerdictMeta.tone"
          >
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
              ({{ coaching.laning.laneDiffAt9m >= 0 ? '+' : '' }}{{ coaching.laning.laneDiffAt9m.toLocaleString('ru-RU') }})
            </span>
          </UiStat>
          <UiStat
            v-if="coaching.laning.laneGoldAt9m !== null && coaching.laning.laneGoldAt9m !== undefined"
            label="Души с волн"
            :value="formatSoulsExact(coaching.laning.laneGoldAt9m)"
            :sub="coaching.laning.benchLaneGoldAt9m ? `/ ${formatSoulsExact(coaching.laning.benchLaneGoldAt9m)}` : undefined"
            boxed
          />
          <UiStat
            v-if="coaching.laning.creepKillsAt9m !== null"
            label="Крипы (0-9 мин)"
            :value="coaching.laning.creepKillsAt9m"
            :sub="coaching.laning.benchCreepKillsAt9m !== null && coaching.laning.benchCreepKillsAt9m !== undefined ? `/ ${coaching.laning.benchCreepKillsAt9m} норма` : undefined"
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
            v-if="guardianOutcomeText"
            label="Guardian линии"
            :value="guardianOutcomeText"
            boxed
          />
          <UiStat
            v-if="coaching.laning.benchNetWorthAt9m !== null"
            label="Норма ранга (9:00)"
            :value="formatSoulsExact(coaching.laning.benchNetWorthAt9m)"
            boxed
          />
        </dl>
      </UiPanel>

      <!-- 2. Ability Upgrade Order & Imbue -->
      <UiPanel
        :class="{ 'coaching-grid__wide': coaching.isBrawlMode }"
        title="Способности и Imbue"
        caption="ОСЬ II · СПОСОБНОСТИ"
        heading-id="coaching-abilities-heading"
      >
        <template #actions>
          <UiBadge
            v-if="coaching.abilities.avgUnspentAp !== null && coaching.abilities.avgUnspentAp >= UNSPENT_AP_WARN"
            variant="tag"
            tone="warn"
          >
            В запасе ~{{ coaching.abilities.avgUnspentAp }} AP
          </UiBadge>
          <UiBadge v-else-if="!coaching.usedAbilityStats" variant="tag" tone="neutral">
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
              <span v-if="ab.image" class="coaching-unlock-chip__well">
                <img
                  :src="ab.image"
                  alt=""
                  aria-hidden="true"
                  width="18"
                  height="18"
                  loading="lazy"
                >
              </span>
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
                <UiBadge v-if="row.isPlayerChoice" variant="tag" tone="accent">Твой выбор</UiBadge>
              </span>
              <span class="coaching-ability-row__meta">
                <strong>{{ row.winRatePct }}% WR</strong> · {{ row.pickPct }}% пик
              </span>
            </div>
            <UiMeter
              :value="Math.min(100, Math.max(12, (row.winRatePct - 35) * 3.2))"
              tone="spirit"
              height="xs"
              striped
            />
          </li>
        </ul>

        <div v-if="coaching.abilities.imbueAudits && coaching.abilities.imbueAudits.length > 0" class="coaching-imbue-list">
          <span class="coaching-unlock-strip__label">Аудит Imbue</span>
          <ul class="coaching-imbue-list__items">
            <li v-for="audit in coaching.abilities.imbueAudits" :key="audit.itemId" class="coaching-imbue-row">
              <strong>{{ audit.itemName }}</strong>
              <span>{{ audit.playerAbilityName }} -> {{ audit.bestAbilityName }}</span>
              <UiBadge v-if="audit.wrGapPct > 0" variant="tag" tone="warn">
                +{{ audit.wrGapPct }}% WR
              </UiBadge>
            </li>
          </ul>
        </div>
      </UiPanel>

      <!-- 3. Combat & Objectives -->
      <UiPanel
        class="coaching-grid__wide"
        title="Бой и объективы"
        caption="ОСЬ III · БОЙ"
        heading-id="coaching-combat-heading"
      >
        <template #actions>
          <span v-if="accuracyMeta" class="coaching-badge-hint">
            <UiBadge variant="tag" :tone="accuracyMeta.tone">
              {{ accuracyMeta.label }}
            </UiBadge>
            <UiPopover label="Пояснение: точность относительно ранга" size="sm">
              <template #trigger>
                <Info :size="13" :stroke-width="2" aria-hidden="true" />
              </template>
              <p class="coaching-badge-hint__text">
                {{ accuracyMeta.hint }}
              </p>
            </UiPopover>
          </span>
          <UiBadge v-if="coaching.combat.midBossStolenByEnemy > 0" variant="stamp" tone="danger">
            Mid Boss украден
          </UiBadge>
        </template>

        <p class="coaching-dim-summary">
          <Target :size="14" :stroke-width="2" aria-hidden="true" />
          {{ coaching.combat.summary }}
        </p>

        <dl class="coaching-dim-kpis coaching-dim-kpis--combat">
          <UiStat
            label="Урон по героям"
            :value="coaching.combat.playerDamage.toLocaleString('ru-RU')"
            :sub="coaching.combat.benchPlayerDamage ? `/ ${coaching.combat.benchPlayerDamage.toLocaleString('ru-RU')} · ${coaching.combat.damageSharePct}% ком.` : `${coaching.combat.damageSharePct}% команды`"
            boxed
          />
          <UiStat
            v-if="!coaching.isBrawlMode"
            label="Урон по объективам"
            :value="coaching.combat.bossDamage.toLocaleString('ru-RU')"
            :sub="coaching.combat.benchBossDamage ? `/ ${coaching.combat.benchBossDamage.toLocaleString('ru-RU')} норма` : `${coaching.combat.bossDamageSharePct}% команды`"
            boxed
          />
          <UiStat
            label="Участие в киллах"
            :value="`${coaching.combat.killParticipationPct}%`"
            :sub="`· ${coaching.combat.damagePerSoul} ур./душу`"
            boxed
          />
          <UiStat
            v-if="coaching.combat.heroHitRatePct !== null"
            label="Точность / Крит"
            boxed
          >
            <span class="coaching-dim-inline-val">
              <Crosshair :size="12" aria-hidden="true" />
              <span>
                {{ coaching.combat.heroHitRatePct }}%<template v-if="coaching.combat.headshotRatePct !== null"> / {{ coaching.combat.headshotRatePct }}% HS</template>
              </span>
            </span>
          </UiStat>
          <UiStat
            v-if="coaching.combat.falloffApplicable && coaching.combat.maxFalloffPct !== null"
            label="Max Falloff (Gun)"
            :value="`${coaching.combat.maxFalloffPct}%`"
            :sub="coaching.combat.maxFalloffPct >= FALLOFF_MAX_WARN_PCT ? 'слишком далеко' : 'в норме'"
            boxed
          />
          <UiStat
            v-if="coaching.combat.parrySuccess + coaching.combat.parryMiss > 0"
            label="Парирования"
            boxed
          >
            <span class="coaching-dim-inline-val">
              <Flame :size="12" aria-hidden="true" />
              <span>{{ coaching.combat.parrySuccess }} усп. / {{ coaching.combat.parryMiss }} пром.</span>
            </span>
          </UiStat>
          <UiStat
            v-if="!coaching.isBrawlMode && (coaching.combat.midBossKillsAlly + coaching.combat.midBossKillsEnemy > 0)"
            label="Mid Boss"
            :value="`${coaching.combat.midBossKillsAlly} : ${coaching.combat.midBossKillsEnemy}`"
            :sub="coaching.combat.midBossStolenByEnemy > 0 ? 'украден врагом' : 'союзн. / враг'"
            boxed
          />
        </dl>
      </UiPanel>

      <!-- 4. Economy & Tempo -->
      <UiPanel
        class="coaching-grid__wide"
        title="Экономика и темп"
        caption="ОСЬ IV · ЭКОНОМИКА"
        heading-id="coaching-economy-heading"
      >
        <template #actions>
          <span v-if="economyPaceMeta" class="coaching-badge-hint">
            <UiBadge
              :variant="economyPaceMeta.tone === 'danger' ? 'stamp' : 'tag'"
              :tone="economyPaceMeta.tone"
            >
              {{ economyPaceMeta.label }}
            </UiBadge>
            <UiPopover label="Пояснение: темп фарма относительно ранга" size="sm">
              <template #trigger>
                <Info :size="13" :stroke-width="2" aria-hidden="true" />
              </template>
              <p class="coaching-badge-hint__text">
                {{ economyPaceMeta.hint }}
              </p>
            </UiPopover>
          </span>
          <UiBadge v-else-if="!coaching.usedPerformanceCurve" variant="tag" tone="neutral">
            Без нормы ранга
          </UiBadge>
        </template>

        <p class="coaching-dim-summary">
          <Coins :size="14" :stroke-width="2" aria-hidden="true" />
          {{ coaching.economy.summary }}
        </p>

        <CoachingEconomyChart :economy="coaching.economy" :hero-name="heroName" />

        <ul v-if="topSourceDeficits.length > 0" class="coaching-source-diffs" aria-label="Сравнение источников душ с нормой">
          <li v-for="src in topSourceDeficits" :key="src.source" class="coaching-source-diff">
            <span>{{ src.label }}</span>
            <strong
              class="coaching-dim-delta"
              :class="src.diff >= 0 ? 'coaching-dim-delta--pos' : 'coaching-dim-delta--neg'"
            >
              {{ src.diff >= 0 ? '+' : '' }}{{ src.diff.toLocaleString('ru-RU') }}
            </strong>
          </li>
        </ul>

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
            v-if="!coaching.isBrawlMode"
            label="Вечные баффы"
            :value="coaching.economy.permanentBuffsCount"
            :sub="coaching.economy.benchPermanentBuffs !== null ? `/ ${coaching.economy.benchPermanentBuffs} норма` : undefined"
            boxed
          />
          <UiStat
            v-if="(coaching.economy.itemChurnLostSouls ?? 0) > 0"
            label="Потери на продажах"
            :value="`-${coaching.economy.itemChurnLostSouls!.toLocaleString('ru-RU')}`"
            :sub="`${coaching.economy.itemChurnSoldCount} сл.`"
            boxed
          />
        </dl>
      </UiPanel>

      <!-- 5. Positioning & Deaths Map -->
      <UiPanel
        class="coaching-grid__wide"
        title="Позиционирование и смерти"
        caption="ОСЬ V · ПОЗИЦИЯ"
        heading-id="coaching-pos-heading"
      >
        <template #actions>
          <UiBadge v-if="(coaching.positioning.deathsBeforeEnemyMidBoss ?? 0) > 0" variant="stamp" tone="danger">
            Перед Mid Boss: {{ coaching.positioning.deathsBeforeEnemyMidBoss }}
          </UiBadge>
          <UiBadge
            :variant="coaching.positioning.burstDeaths >= BURST_DEATH_WARN_COUNT ? 'stamp' : 'tag'"
            :tone="coaching.positioning.burstDeaths >= BURST_DEATH_WARN_COUNT ? 'danger' : 'neutral'"
          >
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
            :objectives="coaching.positioning.mapObjectives"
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
              v-if="coaching.positioning.deathsOnEnemyHalf !== undefined && coaching.positioning.deathPoints.length > 0"
              label="На враж. половине"
              :value="coaching.positioning.deathsOnEnemyHalf"
              :sub="`из ${coaching.positioning.deathPoints.length}`"
              boxed
            />
            <UiStat
              v-if="!coaching.isBrawlMode && (coaching.positioning.deathsBeforeEnemyMidBoss ?? 0) > 0"
              label="Перед враж. Mid Boss"
              :value="coaching.positioning.deathsBeforeEnemyMidBoss!"
              boxed
            />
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
  grid-template-columns: repeat(auto-fit, minmax(110px, 1fr));
  gap: var(--space-xs);

  @container (min-width: 820px) {
    grid-template-columns: repeat(7, minmax(0, 1fr));
  }

  &--brawl {
    @container (min-width: 820px) {
      grid-template-columns: repeat(6, minmax(0, 1fr));
    }
  }
}

.coaching-score {
  display: flex;
  flex-direction: column;
  gap: var(--space-2xs);
  min-width: 0;
  padding: var(--space-sm);
  background: var(--color-bg-surface);
  border: 1px solid var(--color-border-default);
  border-radius: var(--radius-xs);

  &--primary {
    border-top: 3px solid var(--color-border-brass);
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
    font-weight: 700;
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
    color: var(--color-brass-text);
  }
}

.coaching-dim-kpis {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-xs);

  &--economy,
  &--combat {
    grid-template-columns: 1fr;

    @container (min-width: 440px) {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    @container (min-width: 720px) {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
  }
}

.coaching-dim-delta {
  font-size: var(--text-2xs);
  font-weight: 700;

  &--pos {
    color: var(--color-good-text);
  }

  &--neg {
    color: var(--color-danger-text);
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

.coaching-source-diffs {
  @include tabular-nums;

  display: flex;
  flex-wrap: wrap;
  gap: var(--space-xs);
}

.coaching-source-diff {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2xs);
  padding: var(--space-3xs) var(--space-xs);
  font-size: var(--text-2xs);
  color: var(--color-text-secondary);
  background: var(--color-bg-inset);
  border: var(--border-ink-thin);
  border-radius: var(--radius-xs);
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
  padding: var(--space-2xs) var(--space-xs) var(--space-2xs) var(--space-3xs);
  font-size: var(--text-xs);
  color: var(--color-text-primary);
  background: var(--color-bg-elevated);
  border: var(--border-ink-thin);
  border-radius: var(--radius-xs);
  box-shadow: var(--shadow-ink-xs);

  &__idx {
    @include tabular-nums;

    display: inline-grid;
    place-items: center;
    width: 18px;
    height: 18px;
    font-size: var(--text-2xs);
    font-weight: 700;
    color: var(--color-caption-fg);
    background: var(--color-caption-bg);
    border-radius: var(--radius-xs);
  }

  &__well {
    display: inline-flex;
    width: 18px;
    height: 18px;
    background: var(--color-art-well);
    border: 1px solid var(--color-border-ink);
    border-radius: var(--radius-xs);
    overflow: hidden;
  }

  img {
    width: 100%;
    height: 100%;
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
  border: var(--border-ink-thin);
  border-radius: var(--radius-xs);

  &--picked {
    border-left: 3px solid var(--color-border-brass);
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

.coaching-imbue-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-2xs);

  &__items {
    display: flex;
    flex-direction: column;
    gap: var(--space-2xs);
  }
}

.coaching-imbue-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-xs);
  padding: var(--space-2xs) var(--space-xs);
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
  background: var(--color-bg-inset);
  border: var(--border-ink-thin);
  border-radius: var(--radius-xs);

  strong {
    color: var(--color-text-primary);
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

.coaching-badge-hint {
  display: inline-flex;
  align-items: center;
  gap: var(--space-3xs);

  &__text {
    margin: 0;
  }
}
</style>
