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
const isHovering = ref(false)
const svgEl = ref<SVGSVGElement | null>(null)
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

  const width = 760
  const height = 220
  const padLeft = 56
  const padRight = 20
  const padTop = 26
  const padBottom = 30
  const innerW = width - padLeft - padRight
  const innerH = height - padTop - padBottom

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

  const mapX = (m: number) => padLeft + (m / maxMin) * innerW
  const zeroY = padTop + innerH / 2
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
    }
  })

  const linePoints = mapped.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')
  const areaPoints = `${mapped[0]!.x.toFixed(1)},${zeroY.toFixed(1)} ${linePoints} ${mapped.at(-1)!.x.toFixed(1)},${zeroY.toFixed(1)}`

  const halfMax = Math.round(maxAbs / 2)
  const yTicks = [
    { y: padTop, label: `+${formatSouls(maxAbs)}`, isZero: false },
    { y: padTop + innerH * 0.25, label: `+${formatSouls(halfMax)}`, isZero: false },
    { y: zeroY, label: '0', isZero: true },
    { y: padTop + innerH * 0.75, label: `-${formatSouls(halfMax)}`, isZero: false },
    { y: padTop + innerH, label: `-${formatSouls(maxAbs)}`, isZero: false },
  ]

  const xTicks: Array<{ minute: number, x: number, label: string }> = []
  for (let m = 0; m <= maxMin; m += 5) {
    xTicks.push({
      minute: m,
      x: mapX(m),
      label: `${m}м`,
    })
  }
  if (maxMin - (xTicks.at(-1)?.minute ?? 0) >= 2) {
    xTicks.push({
      minute: maxMin,
      x: mapX(maxMin),
      label: `${maxMin}м`,
    })
  }

  const phaseLines = [LANE_PHASE_CUTOFF_MIN, MID_PHASE_CUTOFF_MIN]
    .filter(m => m < maxMin - 1)
    .map(m => ({
      minute: m,
      x: mapX(m),
    }))

  const phaseBands: Array<{ label: string, x: number }> = []
  if (maxMin >= 10) {
    phaseBands.push({
      label: 'Линия',
      x: mapX(Math.min(maxMin, LANE_PHASE_CUTOFF_MIN) / 2),
    })
    const midEnd = Math.min(maxMin, MID_PHASE_CUTOFF_MIN)
    if (midEnd > LANE_PHASE_CUTOFF_MIN + 2) {
      phaseBands.push({
        label: 'Мид',
        x: mapX((LANE_PHASE_CUTOFF_MIN + midEnd) / 2),
      })
    }
    if (maxMin > MID_PHASE_CUTOFF_MIN + 3) {
      phaseBands.push({
        label: 'Лейт',
        x: mapX((MID_PHASE_CUTOFF_MIN + maxMin) / 2),
      })
    }
  }

  return {
    width,
    height,
    padLeft,
    padRight,
    padTop,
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

const activePoint = computed(() => {
  if (!chart.value)
    return null
  if (activeIdx.value !== null && chart.value.mapped[activeIdx.value])
    return chart.value.mapped[activeIdx.value]
  return chart.value.mapped.at(-1) ?? null
})

function onSvgPointerMove(event: PointerEvent) {
  if (!chart.value || !svgEl.value)
    return
  const rect = svgEl.value.getBoundingClientRect()
  if (rect.width <= 0)
    return
  const svgX = ((event.clientX - rect.left) / rect.width) * chart.value.width
  let bestIdx = 0
  let bestDist = Infinity
  for (const pt of chart.value.mapped) {
    const dist = Math.abs(pt.x - svgX)
    if (dist < bestDist) {
      bestDist = dist
      bestIdx = pt.idx
    }
  }
  activeIdx.value = bestIdx
  isHovering.value = true
}

function onSvgPointerLeave() {
  isHovering.value = false
}

function onChartKeydown(event: KeyboardEvent) {
  const count = chart.value?.mapped.length ?? 0
  if (count < 2)
    return
  const cur = activeIdx.value ?? count - 1
  let nextIdx: number | null = null
  if (event.key === 'ArrowRight')
    nextIdx = Math.min(count - 1, cur + 1)
  else if (event.key === 'ArrowLeft')
    nextIdx = Math.max(0, cur - 1)
  else if (event.key === 'Home')
    nextIdx = 0
  else if (event.key === 'End')
    nextIdx = count - 1

  if (nextIdx === null)
    return
  event.preventDefault()
  activeIdx.value = nextIdx
  isHovering.value = true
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
            ({{ formatSouls(activePoint.playerNw) }} vs {{ formatSouls(activePoint.benchNw) }})
          </span>
        </p>
      </div>

      <div class="coaching-delta-chart__canvas">
        <svg
          ref="svgEl"
          class="coaching-delta-chart__svg"
          :viewBox="`0 0 ${chart.width} ${chart.height}`"
          role="group"
          :aria-label="`График экономики: отрыв от нормы ранга для ${heroName}`"
        >
          <defs>
            <clipPath :id="`${clipId}-pos`">
              <rect
                :x="chart.padLeft"
                :y="chart.padTop"
                :width="chart.innerW"
                :height="chart.zeroY - chart.padTop"
              />
            </clipPath>
            <clipPath :id="`${clipId}-neg`">
              <rect
                :x="chart.padLeft"
                :y="chart.zeroY"
                :width="chart.innerW"
                :height="chart.padTop + chart.innerH - chart.zeroY"
              />
            </clipPath>
            <pattern
              :id="`${clipId}-hatch-pos`"
              width="8"
              height="8"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(45)"
            >
              <rect width="8" height="8" class="coaching-delta-chart__hatch-bg-pos" />
              <line x1="0" y1="0" x2="0" y2="8" class="coaching-delta-chart__hatch-line-pos" />
            </pattern>
            <pattern
              :id="`${clipId}-hatch-neg`"
              width="8"
              height="8"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(-45)"
            >
              <rect width="8" height="8" class="coaching-delta-chart__hatch-bg-neg" />
              <line x1="0" y1="0" x2="0" y2="8" class="coaching-delta-chart__hatch-line-neg" />
            </pattern>
          </defs>

          <!-- Phase headers -->
          <text
            v-for="band in chart.phaseBands"
            :key="band.label"
            class="coaching-delta-chart__phase-label"
            :x="band.x"
            :y="14"
            text-anchor="middle"
            aria-hidden="true"
          >
            {{ band.label }}
          </text>

          <!-- Vertical 5m gridlines & X-axis labels -->
          <g v-for="tick in chart.xTicks" :key="`vx-${tick.minute}`" aria-hidden="true">
            <line
              class="coaching-delta-chart__vgrid"
              :x1="tick.x"
              :x2="tick.x"
              :y1="chart.padTop"
              :y2="chart.padTop + chart.innerH"
            />
            <text
              class="coaching-delta-chart__axis"
              :x="tick.x"
              :y="chart.height - 8"
              text-anchor="middle"
            >
              {{ tick.label }}
            </text>
          </g>

          <!-- 5 Horizontal Y-axis reference lines -->
          <g v-for="tick in chart.yTicks" :key="`hy-${tick.label}`" aria-hidden="true">
            <line
              class="coaching-delta-chart__grid"
              :class="{ 'coaching-delta-chart__grid--zero': tick.isZero }"
              :x1="chart.padLeft"
              :x2="chart.width - chart.padRight"
              :y1="tick.y"
              :y2="tick.y"
            />
            <text
              class="coaching-delta-chart__axis"
              :x="chart.padLeft - 8"
              :y="tick.y + 3"
              text-anchor="end"
            >
              {{ tick.label }}
            </text>
          </g>

          <!-- Vertical phase boundaries (9m, 20m) -->
          <line
            v-for="pl in chart.phaseLines"
            :key="`pl-${pl.minute}`"
            class="coaching-delta-chart__phase-line"
            :x1="pl.x"
            :x2="pl.x"
            :y1="chart.padTop"
            :y2="chart.padTop + chart.innerH"
          />

          <!-- Hatched positive & negative engraving zones -->
          <polygon
            :points="chart.areaPoints"
            :fill="`url(#${clipId}-hatch-pos)`"
            :clip-path="`url(#${clipId}-pos)`"
          />
          <polygon
            :points="chart.areaPoints"
            :fill="`url(#${clipId}-hatch-neg)`"
            :clip-path="`url(#${clipId}-neg)`"
          />

          <!-- Double ink curve -->
          <polyline
            class="coaching-delta-chart__line-ink"
            fill="none"
            :points="chart.linePoints"
          />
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

          <!-- Crosshair & active dot -->
          <line
            v-if="activePoint"
            class="coaching-delta-chart__cursor"
            :x1="activePoint.x"
            :x2="activePoint.x"
            :y1="chart.padTop"
            :y2="chart.padTop + chart.innerH"
          />
          <line
            v-if="activePoint && isHovering"
            class="coaching-delta-chart__hcursor"
            :x1="chart.padLeft"
            :x2="chart.width - chart.padRight"
            :y1="activePoint.y"
            :y2="activePoint.y"
          />
          <circle
            v-if="activePoint"
            class="coaching-delta-chart__dot"
            :class="activePoint.delta >= 0 ? 'coaching-delta-chart__dot--pos' : 'coaching-delta-chart__dot--neg'"
            :cx="activePoint.x"
            :cy="activePoint.y"
            r="5"
          />

          <!-- Full-plot accessible hover, touch & keyboard scrubber surface -->
          <rect
            class="coaching-delta-chart__scrubber"
            role="slider"
            tabindex="0"
            aria-label="Выбор минуты на графике экономики"
            :aria-valuemin="0"
            :aria-valuemax="chart.mapped.length - 1"
            :aria-valuenow="activePoint?.idx ?? 0"
            :aria-valuetext="activePoint ? `${activePoint.minute} мин: ${activePoint.delta >= 0 ? '+' : ''}${formatSoulsExact(activePoint.delta)} от нормы` : undefined"
            :x="chart.padLeft"
            :y="chart.padTop"
            :width="chart.innerW"
            :height="chart.innerH"
            @pointerdown="onSvgPointerMove"
            @pointermove="onSvgPointerMove"
            @pointerleave="onSvgPointerLeave"
            @focus="isHovering = true"
            @blur="onSvgPointerLeave"
            @keydown="onChartKeydown"
          />
        </svg>

        <!-- Floating Comic Callout Tooltip -->
        <div
          v-if="activePoint && isHovering"
          class="coaching-tooltip"
          :class="{ 'coaching-tooltip--left': activePoint.xPct > 62 }"
          :style="{ left: `${activePoint.xPct}%` }"
          aria-hidden="true"
        >
          <p class="coaching-tooltip__head">
            <strong>{{ activePoint.minute }} мин</strong>
            <span :class="activePoint.delta >= 0 ? 'coaching-tooltip__pos' : 'coaching-tooltip__neg'">
              {{ activePoint.delta >= 0 ? '+' : '' }}{{ formatSoulsExact(activePoint.delta) }}
            </span>
          </p>
          <p class="coaching-tooltip__row">
            <span>Игрок: <strong>{{ formatSoulsExact(activePoint.playerNw) }}</strong></span>
            <span>Норма: {{ formatSoulsExact(activePoint.benchNw) }}</span>
          </p>
        </div>
      </div>
    </div>

    <div v-if="goldSources.length > 0" class="coaching-gold-breakdown">
      <UiMeter :segments="goldMeterSegments" height="sm" striped aria-label="Источники душ" />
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

    display: inline-flex;
    align-items: baseline;
    gap: var(--space-2xs);
    min-height: 22px;
    line-height: 22px;
    font-size: var(--text-xs);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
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

  &__canvas {
    position: relative;
  }

  &__svg {
    width: 100%;
    aspect-ratio: 760 / 220;
    height: auto;
    display: block;
    background: var(--color-bg-inset);
    border: var(--border-ink);
    border-radius: var(--radius-xs);
  }

  &__hatch-bg-pos {
    fill: var(--color-soul-soft);
  }

  &__hatch-line-pos {
    stroke: var(--color-soul);
    stroke-width: 1.4;
    stroke-opacity: 0.45;
  }

  &__hatch-bg-neg {
    fill: var(--color-status-danger-soft);
  }

  &__hatch-line-neg {
    stroke: var(--color-status-danger);
    stroke-width: 1.4;
    stroke-opacity: 0.45;
  }

  &__phase-label {
    fill: var(--color-text-muted);
    font-family: var(--font-mono);
    font-size: var(--text-2xs);
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  &__vgrid {
    stroke: var(--color-border-subtle);
    stroke-width: 1;
    stroke-dasharray: 2 4;
  }

  &__grid {
    stroke: var(--color-border-subtle);
    stroke-width: 1;

    &--zero {
      stroke: var(--color-border-strong);
      stroke-width: 1.5;
      stroke-dasharray: 4 3;
    }
  }

  &__phase-line {
    stroke: var(--color-border-default);
    stroke-width: 1;
    stroke-dasharray: 3 3;
  }

  &__axis {
    fill: var(--color-text-muted);
    font-family: var(--font-mono);
    font-size: var(--text-sm);

    @include bp-sm {
      font-size: var(--text-2xs);
    }
  }

  &__line-ink {
    stroke: var(--color-border-ink);
    stroke-width: 4.5;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  &__line {
    stroke-linecap: round;
    stroke-linejoin: round;
    stroke-width: 2.4;

    &--pos {
      stroke: var(--color-soul);
    }

    &--neg {
      stroke: var(--color-status-danger);
    }
  }

  &__cursor {
    stroke: var(--color-text-primary);
    stroke-width: 1.4;
    pointer-events: none;
  }

  &__hcursor {
    stroke: var(--color-border-default);
    stroke-width: 1;
    stroke-dasharray: 3 3;
    pointer-events: none;
  }

  &__dot {
    stroke: var(--color-border-ink);
    stroke-width: 2;
    pointer-events: none;

    &--pos {
      fill: var(--color-soul);
    }

    &--neg {
      fill: var(--color-status-danger);
    }
  }

  &__scrubber {
    fill: transparent;
    cursor: crosshair;
    touch-action: pan-y;
    outline: none;

    &:focus-visible {
      stroke: var(--color-border-brass);
      stroke-width: 2;
      stroke-dasharray: 4 3;
    }
  }
}

.coaching-tooltip {
  @include tabular-nums;

  position: absolute;
  top: var(--space-sm);
  z-index: var(--z-sticky);
  transform: translateX(var(--space-sm));
  min-width: 184px;
  padding: var(--space-xs) var(--space-sm);
  background: var(--color-bg-surface);
  border: var(--border-ink);
  border-top: 3px solid var(--color-border-brass);
  border-radius: var(--radius-xs);
  box-shadow: var(--shadow-popover);
  pointer-events: none;
  display: flex;
  flex-direction: column;
  gap: var(--space-3xs);
  font-size: var(--text-2xs);

  &--left {
    transform: translateX(calc(-100% - var(--space-sm)));
  }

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
    border-radius: 1px;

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
  }
}
</style>
