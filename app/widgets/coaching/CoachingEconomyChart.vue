<script setup lang="ts">
import type { MatchCoachingReport } from '~~/shared/types/deadlock'
import type { MeterSegment } from '~/components/ui/Meter.vue'
import {
  LANE_PHASE_CUTOFF_MIN,
  MID_PHASE_CUTOFF_MIN,
} from '~~/shared/constants/analysis-thresholds'
import {
  buildMinuteXTicks,
  buildPhaseBands,
  buildSymmetricYTicks,
} from '~/utils/chart-axes'
import { formatSouls, formatSoulsExact } from '~/utils/formatters'

const props = defineProps<{
  economy: MatchCoachingReport['economy']
  heroName: string
}>()

const { t } = useI18n()

const chart = computed(() => {
  const pts = props.economy.curveComparison
  const deltaPts = pts.filter((p): p is typeof p & { benchNw: number } => p.benchNw !== null)
  if (deltaPts.length < 2)
    return null

  const width = 760
  const height = 180
  const padX = 6
  const padY = 8
  const innerW = width - padX * 2
  const innerH = height - padY * 2

  const maxMin = Math.max(1, deltaPts.at(-1)!.minute)
  const rawMaxAbs = Math.max(
    1500,
    ...deltaPts.map(p => Math.abs(p.playerNw - p.benchNw)),
  )
  const step = rawMaxAbs > 10000
    ? 4000
    : rawMaxAbs > 4000
      ? 2000
      : 1000
  const maxAbs = Math.ceil(rawMaxAbs / step) * step

  const mapX = (m: number) => padX + (m / maxMin) * innerW
  const zeroY = padY + innerH / 2
  const mapY = (delta: number) => zeroY - (delta / maxAbs) * (innerH / 2)

  const mapped = deltaPts.map((p, idx) => {
    const delta = p.playerNw - p.benchNw
    const x = mapX(p.minute)
    const y = mapY(delta)
    return {
      idx,
      minute: p.minute,
      playerNw: p.playerNw,
      benchNw: p.benchNw,
      delta,
      x,
      y,
      xPct: (x / width) * 100,
      isPositive: delta >= 0,
    }
  })

  const linePoints = mapped.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')
  const areaPoints = `${mapped[0]!.x.toFixed(1)},${zeroY.toFixed(1)} ${linePoints} ${mapped.at(-1)!.x.toFixed(1)},${zeroY.toFixed(1)}`

  const yTicks = buildSymmetricYTicks({
    padY,
    innerH,
    height,
    maxAbs,
    formatValue: formatSouls,
  })

  const xTicks = buildMinuteXTicks({
    maxMin,
    width,
    mapMinuteToX: mapX,
  })

  const phaseLines = [LANE_PHASE_CUTOFF_MIN, MID_PHASE_CUTOFF_MIN]
    .filter(m => m < maxMin - 1)
    .map(m => ({
      minute: m,
      x: mapX(m),
    }))

  const phaseBands = buildPhaseBands({
    maxMinExact: maxMin,
    maxMinRounded: maxMin,
    width,
    laneCutoffMin: LANE_PHASE_CUTOFF_MIN,
    midCutoffMin: MID_PHASE_CUTOFF_MIN,
    mapMinuteToX: mapX,
  })

  return {
    width,
    height,
    padX,
    padY,
    innerW,
    innerH,
    zeroY,
    mapped,
    linePoints,
    areaPoints,
    yTicks,
    xTicks,
    phaseLines,
    phaseBands,
  }
})

const activeIdx = ref<number | null>(null)
const isHovering = ref(false)

watch(
  () => props.economy.curveComparison,
  () => {
    activeIdx.value = null
  },
)

const activePoint = computed(() => {
  if (!chart.value)
    return null
  if (activeIdx.value !== null && chart.value.mapped[activeIdx.value])
    return chart.value.mapped[activeIdx.value]!
  return chart.value.mapped.at(-1) ?? null
})

const goldSources = computed(() => {
  const gs = props.economy.goldSources
  const rawItems: Array<{ key: string, label: string, value: number, tone: MeterSegment['tone'] }> = [
    {
      key: 'lane',
      label: t('coaching.economyChart.sourceLane'),
      value: gs.laneCreeps,
      tone: 'soul',
    },
    {
      key: 'neutrals',
      label: t('coaching.economyChart.sourceNeutrals'),
      value: gs.neutrals,
      tone: 'vitality',
    },
    {
      key: 'kills',
      label: t('coaching.economyChart.sourceKills'),
      value: gs.killsAndAssists,
      tone: 'weapon',
    },
    {
      key: 'boss',
      label: t('coaching.economyChart.sourceObjectives'),
      value: gs.objectives,
      tone: 'spirit',
    },
    {
      key: 'breakables',
      label: t('coaching.economyChart.sourceBreakables'),
      value: gs.breakablesAndUrn,
      tone: 'sapphire',
    },
    {
      key: 'items',
      label: t('coaching.economyChart.sourceItems'),
      value: gs.itemsAndAbilities ?? 0,
      tone: 'muted',
    },
  ]
  const items = rawItems.filter(i => i.value > 0)

  const total = items.reduce((s, i) => s + i.value, 0)
  if (total <= 0)
    return []
  return items.map(i => ({
    ...i,
    pct: Math.round((i.value / total) * 100),
  }))
})

const goldMeterSegments = computed<MeterSegment[]>(() =>
  goldSources.value.map(s => ({ key: s.key, pct: s.pct, tone: s.tone })),
)
</script>

<template>
  <div class="coaching-economy-chart">
    <div v-if="chart" class="coaching-delta-chart">
      <div class="coaching-delta-chart__head">
        <span class="coaching-delta-chart__title">{{ t('coaching.economyChart.title', { hero: heroName }) }}</span>

        <p
          v-if="activePoint"
          class="coaching-delta-chart__readout"
          :title="`${t('coaching.economyChart.min', { minute: activePoint.minute })} ${activePoint.delta >= 0 ? '+' : ''}${formatSoulsExact(activePoint.delta)} (${formatSouls(activePoint.playerNw)} vs ${formatSouls(activePoint.benchNw)})`"
          aria-live="polite"
        >
          <span class="coaching-delta-chart__min">{{ t('coaching.economyChart.min', { minute: activePoint.minute }) }}</span>
          <strong
            class="coaching-delta-chart__delta"
            :class="activePoint.delta >= 0 ? 'coaching-delta-chart__delta--pos' : 'coaching-delta-chart__delta--neg'"
          >
            {{ activePoint.delta >= 0 ? '+' : '' }}{{ formatSoulsExact(activePoint.delta) }}
          </strong>
          <span class="coaching-delta-chart__abs">
            ({{ formatSouls(activePoint.playerNw) }} vs {{ formatSouls(activePoint.benchNw) }})
          </span>
        </p>
      </div>

      <DeltaAreaChart
        v-model:active-idx="activeIdx"
        v-model:hovering="isHovering"
        :width="chart.width"
        :height="chart.height"
        :pad-x="chart.padX"
        :pad-y="chart.padY"
        :inner-w="chart.innerW"
        :inner-h="chart.innerH"
        :zero-y="chart.zeroY"
        :points="chart.mapped"
        :line-points="chart.linePoints"
        :area-points="chart.areaPoints"
        :y-ticks="chart.yTicks"
        :x-ticks="chart.xTicks"
        :phase-lines="chart.phaseLines"
        :phase-bands="chart.phaseBands"
        tone="performance"
        :dot-radius="5"
        :chart-aria-label="t('coaching.economyChart.chartAria', { hero: heroName })"
        :scrubber-aria-label="t('coaching.economyChart.scrubberAria')"
        :scrubber-value-text="activePoint ? t('coaching.economyChart.scrubberValue', { minute: activePoint.minute, delta: `${activePoint.delta >= 0 ? '+' : ''}${formatSoulsExact(activePoint.delta)}` }) : undefined"
      >
        <template v-if="activePoint" #tooltip>
          <p class="coaching-tooltip__head">
            <strong>{{ t('coaching.economyChart.min', { minute: activePoint.minute }) }}</strong>
            <span :class="activePoint.delta >= 0 ? 'coaching-tooltip__pos' : 'coaching-tooltip__neg'">
              {{ activePoint.delta >= 0 ? '+' : '' }}{{ formatSoulsExact(activePoint.delta) }}
            </span>
          </p>
          <p class="coaching-tooltip__row">
            <span>{{ t('coaching.economyChart.player') }} <strong>{{ formatSoulsExact(activePoint.playerNw) }}</strong></span>
            <span>{{ t('coaching.economyChart.norm', { value: formatSoulsExact(activePoint.benchNw) }) }}</span>
          </p>
        </template>
      </DeltaAreaChart>
    </div>

    <div v-if="goldSources.length > 0" class="coaching-gold-breakdown">
      <UiMeter :segments="goldMeterSegments" height="sm" striped :aria-label="t('coaching.economyChart.goldSourcesAria')" />
      <ul class="coaching-gold-breakdown__legend">
        <li v-for="seg in goldSources" :key="seg.key" class="coaching-gold-breakdown__item">
          <span class="coaching-gold-breakdown__dot" :class="`coaching-gold-breakdown__dot--${seg.tone}`" aria-hidden="true" />
          <span>{{ seg.label }} {{ seg.pct }}%</span>
        </li>
        <li v-if="economy.goldSources.deathLoss > 0" class="coaching-gold-breakdown__item coaching-gold-breakdown__item--loss">
          <span>{{ t('coaching.economyChart.deathLoss', { souls: formatSoulsExact(economy.goldSources.deathLoss) }) }}</span>
        </li>
      </ul>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.coaching-economy-chart {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
}

.coaching-delta-chart {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);

  &__head {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: var(--space-3xs);
    min-height: 36px;
    padding: var(--space-xs) var(--space-sm);
    background: var(--color-bg-inset);
    border: var(--border-ink-thin);
    border-radius: var(--radius-xs);
    font-size: var(--text-2xs);

    @container (min-width: 560px) {
      flex-direction: row;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-sm);
    }
  }

  &__title {
    @include eyebrow-label;
  }

  &__readout {
    @include tabular-nums;
    @include truncate;

    display: block;
    min-height: 22px;
    line-height: 22px;
    font-size: var(--text-xs);

    > span + strong,
    > strong + span {
      margin-left: var(--space-2xs);
    }
  }

  &__min {
    color: var(--color-text-secondary);
    font-weight: 600;
  }

  &__delta {
    font-weight: 600;

    &--pos {
      color: var(--color-soul-text);
    }

    &--neg {
      color: var(--color-danger-text);
    }
  }

  &__abs {
    color: var(--color-text-muted);
    font-size: var(--text-2xs);
  }
}

.coaching-tooltip {
  &__head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-xs);
    color: var(--color-text-primary);
  }

  &__pos {
    color: var(--color-soul-text);
    font-weight: 700;
  }

  &__neg {
    color: var(--color-danger-text);
    font-weight: 700;
  }

  &__row {
    display: flex;
    justify-content: space-between;
    gap: var(--space-xs);
    color: var(--color-text-muted);

    strong {
      color: var(--color-text-primary);
    }
  }
}

.coaching-gold-breakdown {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);

  &__legend {
    @include tabular-nums;

    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2xs) var(--space-sm);
    font-size: var(--text-2xs);
    color: var(--color-text-muted);
  }

  &__item {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2xs);

    &--loss {
      color: var(--color-danger-text);
      font-weight: 600;
    }
  }

  &__dot {
    width: 8px;
    height: 8px;
    border: 1px solid var(--color-border-ink);
    border-radius: var(--radius-xs);

    &--soul {
      background: var(--color-soul);
    }

    &--vitality {
      background: var(--color-vitality);
    }

    &--weapon {
      background: var(--color-weapon);
    }

    &--spirit {
      background: var(--color-spirit);
    }

    &--sapphire {
      background: var(--color-team-sapphire);
    }

    &--muted {
      background: var(--color-text-muted);
    }
  }
}
</style>
