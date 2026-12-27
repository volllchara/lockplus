<script setup lang="ts">
import type { MatchCoachingReport } from '~~/shared/types/deadlock'
import type { MeterSegment } from '~/components/ui/Meter.vue'
import {
  LANE_PHASE_CUTOFF_MIN,
  MID_PHASE_CUTOFF_MIN,
} from '~~/shared/constants/analysis-thresholds'
import { formatSouls, formatSoulsExact } from '~/utils/formatters'

const props = defineProps<{
  economy: MatchCoachingReport['economy']
  heroName: string
}>()

const activeIdx = ref<number | null>(null)
const hitEls = ref<SVGCircleElement[]>([])
const clipId = useId()

watch(
  () => props.economy.curveComparison,
  () => {
    activeIdx.value = null
  },
)

const chart = computed(() => {
  const pts = props.economy.curveComparison
  const deltaPts = pts.filter((p): p is typeof p & { benchNw: number } => p.benchNw !== null)
  if (deltaPts.length < 2)
    return null

  const width = 680
  const height = 168
  const padLeft = 46
  const padRight = 14
  const padTop = 14
  const padBottom = 24
  const innerW = width - padLeft - padRight
  const innerH = height - padTop - padBottom

  const maxMin = Math.max(1, deltaPts.at(-1)!.minute)
  const rawMaxAbs = Math.max(
    1500,
    ...deltaPts.map(p => Math.abs(p.playerNw - p.benchNw)),
  )
  const step = rawMaxAbs > 10000
    ? 5000
    : rawMaxAbs > 4000
      ? 2000
      : 1000
  const maxAbs = Math.ceil(rawMaxAbs / step) * step

  const mapX = (m: number) => padLeft + (m / maxMin) * innerW
  const zeroY = padTop + innerH / 2
  const mapY = (delta: number) => zeroY - (delta / maxAbs) * (innerH / 2)

  const mapped = deltaPts.map((p, idx) => {
    const delta = p.playerNw - p.benchNw
    return {
      idx,
      minute: p.minute,
      playerNw: p.playerNw,
      benchNw: p.benchNw,
      delta,
      x: mapX(p.minute),
      y: mapY(delta),
    }
  })

  const linePoints = mapped.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')
  const areaPoints = `${mapped[0]!.x.toFixed(1)},${zeroY.toFixed(1)} ${linePoints} ${mapped.at(-1)!.x.toFixed(1)},${zeroY.toFixed(1)}`

  const yTicks = [
    { y: padTop, label: `+${formatSouls(maxAbs)}` },
    { y: zeroY, label: '0' },
    { y: padTop + innerH, label: `-${formatSouls(maxAbs)}` },
  ]

  const milestones = [LANE_PHASE_CUTOFF_MIN, MID_PHASE_CUTOFF_MIN]
    .filter(m => m < maxMin - 2)
    .map(m => ({
      minute: m,
      x: mapX(m),
      label: `${m}м`,
    }))

  const xTicks = [
    {
      x: mapX(0),
      label: '0м',
    },
    ...milestones.map(m => ({ x: m.x, label: m.label })),
    {
      x: mapX(maxMin),
      label: `${maxMin}м`,
    },
  ]

  return {
    width,
    height,
    padLeft,
    padRight,
    padTop,
    innerH,
    zeroY,
    mapped,
    linePoints,
    areaPoints,
    yTicks,
    xTicks,
    milestones,
  }
})

const activePoint = computed(() => {
  if (!chart.value)
    return null
  if (activeIdx.value !== null && chart.value.mapped[activeIdx.value])
    return chart.value.mapped[activeIdx.value]
  return chart.value.mapped.at(-1) ?? null
})

function onPointKeydown(event: KeyboardEvent, idx: number) {
  const count = chart.value?.mapped.length ?? 0
  if (count < 2)
    return
  let nextIdx: number | null = null
  if (event.key === 'ArrowRight')
    nextIdx = Math.min(count - 1, idx + 1)
  else if (event.key === 'ArrowLeft')
    nextIdx = Math.max(0, idx - 1)
  else if (event.key === 'Home')
    nextIdx = 0
  else if (event.key === 'End')
    nextIdx = count - 1
  else if (event.key === 'Enter' || event.key === ' ')
    nextIdx = idx

  if (nextIdx === null)
    return
  event.preventDefault()
  activeIdx.value = nextIdx
  nextTick(() => {
    hitEls.value[nextIdx]?.focus()
  })
}

const goldSources = computed(() => {
  const gs = props.economy.goldSources
  const rawItems: Array<{ key: string, label: string, value: number, tone: MeterSegment['tone'] }> = [
    {
      key: 'lane',
      label: 'Крипы',
      value: gs.laneCreeps,
      tone: 'soul',
    },
    {
      key: 'neutrals',
      label: 'Нейтралы',
      value: gs.neutrals,
      tone: 'vitality',
    },
    {
      key: 'kills',
      label: 'Килы/Ассисты',
      value: gs.killsAndAssists,
      tone: 'weapon',
    },
    {
      key: 'boss',
      label: 'Объективы',
      value: gs.objectives,
      tone: 'spirit',
    },
    {
      key: 'breakables',
      label: 'Ящики/Урна',
      value: gs.breakablesAndUrn,
      tone: 'sapphire',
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
        <span class="coaching-delta-chart__title">Отрыв от нормы ранга ({{ heroName }})</span>

        <p v-if="activePoint" class="coaching-delta-chart__readout" aria-live="polite">
          <span class="coaching-delta-chart__min">{{ activePoint.minute }} мин</span>
          <strong
            class="coaching-delta-chart__delta"
            :class="activePoint.delta >= 0 ? 'coaching-delta-chart__delta--pos' : 'coaching-delta-chart__delta--neg'"
          >
            {{ activePoint.delta >= 0 ? '+' : '' }}{{ formatSoulsExact(activePoint.delta) }}
          </strong>
          <span class="coaching-delta-chart__abs">
            ({{ formatSoulsExact(activePoint.playerNw) }} vs {{ formatSoulsExact(activePoint.benchNw) }})
          </span>
        </p>
      </div>

      <svg
        class="coaching-delta-chart__svg"
        :viewBox="`0 0 ${chart.width} ${chart.height}`"
        role="group"
        aria-label="График отрыва душ от нормы ранга по минутам"
      >
        <defs>
          <clipPath :id="`${clipId}-pos`">
            <rect
              :x="chart.padLeft"
              :y="chart.padTop"
              :width="chart.width - chart.padLeft - chart.padRight"
              :height="chart.zeroY - chart.padTop"
            />
          </clipPath>
          <clipPath :id="`${clipId}-neg`">
            <rect
              :x="chart.padLeft"
              :y="chart.zeroY"
              :width="chart.width - chart.padLeft - chart.padRight"
              :height="chart.padTop + chart.innerH - chart.zeroY"
            />
          </clipPath>
        </defs>

        <!-- Horizontal grid & zero baseline -->
        <g v-for="tick in chart.yTicks" :key="tick.label">
          <line
            class="coaching-delta-chart__grid"
            :class="{ 'coaching-delta-chart__grid--zero': tick.label === '0' }"
            :x1="chart.padLeft"
            :x2="chart.width - chart.padRight"
            :y1="tick.y"
            :y2="tick.y"
          />
          <text class="coaching-delta-chart__axis" :x="chart.padLeft - 6" :y="tick.y + 3" text-anchor="end">
            {{ tick.label }}
          </text>
        </g>

        <!-- Vertical phase markers (9m lane, 20m late) -->
        <line
          v-for="ms in chart.milestones"
          :key="ms.minute"
          class="coaching-delta-chart__milestone"
          :x1="ms.x"
          :x2="ms.x"
          :y1="chart.padTop"
          :y2="chart.padTop + chart.innerH"
        />

        <!-- X-axis labels -->
        <text
          v-for="tick in chart.xTicks"
          :key="tick.label"
          class="coaching-delta-chart__axis"
          :x="tick.x"
          :y="chart.height - 4"
          text-anchor="middle"
        >
          {{ tick.label }}
        </text>

        <!-- Positive & negative shaded delta zones -->
        <polygon
          class="coaching-delta-chart__area coaching-delta-chart__area--pos"
          :points="chart.areaPoints"
          :clip-path="`url(#${clipId}-pos)`"
        />
        <polygon
          class="coaching-delta-chart__area coaching-delta-chart__area--neg"
          :points="chart.areaPoints"
          :clip-path="`url(#${clipId}-neg)`"
        />

        <!-- Positive & negative line strokes -->
        <polyline
          class="coaching-delta-chart__line coaching-delta-chart__line--pos"
          fill="none"
          :points="chart.linePoints"
          :clip-path="`url(#${clipId}-pos)`"
        />
        <polyline
          class="coaching-delta-chart__line coaching-delta-chart__line--neg"
          fill="none"
          :points="chart.linePoints"
          :clip-path="`url(#${clipId}-neg)`"
        />

        <!-- Active crosshair -->
        <line
          v-if="activePoint"
          class="coaching-delta-chart__cursor"
          :x1="activePoint.x"
          :x2="activePoint.x"
          :y1="chart.padTop"
          :y2="chart.padTop + chart.innerH"
        />

        <!-- Interactive hit points -->
        <g v-for="pt in chart.mapped" :key="pt.idx">
          <circle
            ref="hitEls"
            class="coaching-delta-chart__hit"
            role="button"
            :tabindex="activePoint?.idx === pt.idx ? 0 : -1"
            :aria-label="`${pt.minute} мин: ${pt.delta >= 0 ? '+' : ''}${formatSoulsExact(pt.delta)} от нормы`"
            :cx="pt.x"
            :cy="pt.y"
            r="12"
            @mouseenter="activeIdx = pt.idx"
            @focus="activeIdx = pt.idx"
            @click="activeIdx = pt.idx"
            @keydown="onPointKeydown($event, pt.idx)"
          />
          <circle
            v-if="activePoint?.idx === pt.idx"
            class="coaching-delta-chart__dot"
            :class="pt.delta >= 0 ? 'coaching-delta-chart__dot--pos' : 'coaching-delta-chart__dot--neg'"
            :cx="pt.x"
            :cy="pt.y"
            r="4"
          />
        </g>
      </svg>
    </div>

    <div v-if="goldSources.length > 0" class="coaching-gold-breakdown">
      <UiMeter :segments="goldMeterSegments" height="sm" aria-label="Источники душ" />
      <ul class="coaching-gold-breakdown__legend">
        <li v-for="seg in goldSources" :key="seg.key" class="coaching-gold-breakdown__item">
          <span class="coaching-gold-breakdown__dot" :class="`coaching-gold-breakdown__dot--${seg.tone}`" aria-hidden="true" />
          <span>{{ seg.label }} {{ seg.pct }}%</span>
        </li>
        <li v-if="economy.goldSources.deathLoss > 0" class="coaching-gold-breakdown__item coaching-gold-breakdown__item--loss">
          <span>Потери на смертях: -{{ formatSoulsExact(economy.goldSources.deathLoss) }}</span>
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
  padding: var(--space-xs) var(--space-sm);
  background: var(--color-bg-inset);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-xs);

  &__head {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: var(--space-3xs);
    font-size: var(--text-2xs);

    @container (min-width: 560px) {
      flex-direction: row;
      align-items: baseline;
      justify-content: space-between;
      gap: var(--space-sm);
    }
  }

  &__title {
    color: var(--color-text-muted);
    font-weight: 500;
  }

  &__readout {
    @include tabular-nums;

    display: inline-flex;
    align-items: baseline;
    gap: var(--space-2xs);
    min-height: 1.4em;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  &__min {
    color: var(--color-text-secondary);
    font-weight: 600;
  }

  &__delta {
    font-weight: 700;

    &--pos {
      color: var(--color-soul);
    }

    &--neg {
      color: var(--color-status-danger-light);
    }
  }

  &__abs {
    color: var(--color-text-muted);
  }

  &__svg {
    width: 100%;
    height: auto;
    display: block;
  }

  &__grid {
    stroke: var(--color-border-subtle);
    stroke-width: 1;

    &--zero {
      stroke: var(--color-border-strong);
      stroke-dasharray: 3 3;
    }
  }

  &__milestone {
    stroke: var(--color-border-subtle);
    stroke-width: 1;
    stroke-dasharray: 2 3;
  }

  &__cursor {
    stroke: var(--color-border-default);
    stroke-width: 1;
    pointer-events: none;
  }

  &__axis {
    fill: var(--color-text-muted);
    font-family: var(--font-sans);
    font-size: 10px;
  }

  &__area {
    &--pos {
      fill: var(--color-soul-soft);
    }

    &--neg {
      fill: var(--color-status-danger-soft);
    }
  }

  &__line {
    stroke-linecap: round;
    stroke-linejoin: round;
    stroke-width: 2;

    &--pos {
      stroke: var(--color-soul);
    }

    &--neg {
      stroke: var(--color-status-danger);
    }
  }

  &__hit {
    fill: transparent;
    cursor: pointer;
    outline: none;

    &:focus-visible {
      stroke: var(--color-text-primary);
      stroke-width: 1.5;
      stroke-dasharray: 2 2;
    }

    &:focus-visible + .coaching-delta-chart__dot {
      stroke: var(--color-text-primary);
      stroke-width: 2.2;
    }
  }

  &__dot {
    stroke: var(--color-bg-canvas);
    stroke-width: 1.5;
    pointer-events: none;

    &--pos {
      fill: var(--color-soul);
    }

    &--neg {
      fill: var(--color-status-danger);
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
      color: var(--color-status-danger-light);
    }
  }

  &__dot {
    width: 7px;
    height: 7px;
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
      background: var(--color-team-sapphire-bright);
    }
  }
}
</style>
