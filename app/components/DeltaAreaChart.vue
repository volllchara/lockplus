<script setup lang="ts">
import type { ChartPhaseBand, ChartXTick, ChartYTick } from '~/utils/chart-axes'
import { findNearestChartIndex, resolveChartKeydownIndex } from '~/utils/chart-axes'

export interface DeltaAreaChartPoint {
  idx: number
  x: number
  y: number
  xPct: number
  isPositive: boolean
}

const props = withDefaults(
  defineProps<{
    width: number
    height: number
    padX: number
    padY: number
    innerW: number
    innerH: number
    zeroY: number
    points: readonly DeltaAreaChartPoint[]
    linePoints: string
    areaPoints: string
    yTicks: readonly ChartYTick[]
    xTicks: readonly ChartXTick[]
    phaseLines: ReadonlyArray<{ minute: number, x: number }>
    phaseBands: readonly ChartPhaseBand[]
    tone: 'teams' | 'performance'
    chartAriaLabel: string
    scrubberAriaLabel: string
    scrubberValueText?: string
    dotRadius?: number
  }>(),
  {
    scrubberValueText: undefined,
    dotRadius: 4.5,
  },
)

const activeIdx = defineModel<number | null>('activeIdx', { default: null })
const isHovering = defineModel<boolean>('hovering', { default: false })

const svgEl = ref<SVGSVGElement | null>(null)
const clipId = useId()

const activePoint = computed<DeltaAreaChartPoint | null>(() => {
  if (props.points.length === 0)
    return null
  if (activeIdx.value !== null && props.points[activeIdx.value])
    return props.points[activeIdx.value]!
  return props.points.at(-1) ?? null
})

function onSvgPointerMove(event: PointerEvent) {
  if (props.points.length === 0 || !svgEl.value)
    return
  const rect = svgEl.value.getBoundingClientRect()
  if (rect.width <= 0)
    return
  const svgX = ((event.clientX - rect.left) / rect.width) * props.width
  activeIdx.value = findNearestChartIndex(props.points, svgX)
  isHovering.value = true
}

function onSvgPointerLeave() {
  isHovering.value = false
}

function onChartKeydown(event: KeyboardEvent) {
  const nextIdx = resolveChartKeydownIndex(event.key, activeIdx.value, props.points.length)
  if (nextIdx === null)
    return
  event.preventDefault()
  activeIdx.value = nextIdx
  isHovering.value = true
}
</script>

<template>
  <div class="delta-chart" :class="`delta-chart--${tone}`">
    <div v-if="phaseBands.length > 0" class="delta-chart__phases" aria-hidden="true">
      <span
        v-for="band in phaseBands"
        :key="band.label"
        class="delta-chart__phase-label"
        :style="{ left: `${band.xPct}%` }"
      >
        {{ band.label }}
      </span>
    </div>

    <div class="delta-chart__yaxis" aria-hidden="true">
      <span
        v-for="tick in yTicks"
        :key="`hy-label-${tick.label}`"
        class="delta-chart__yaxis-label"
        :class="{ 'delta-chart__yaxis-label--minor': tick.isMinor }"
        :style="{ top: `${tick.yPct}%` }"
      >
        {{ tick.label }}
      </span>
    </div>

    <div class="delta-chart__plot">
      <svg
        ref="svgEl"
        class="delta-chart__svg"
        :style="{ aspectRatio: `${width} / ${height}` }"
        :viewBox="`0 0 ${width} ${height}`"
        role="group"
        :aria-label="chartAriaLabel"
      >
        <defs>
          <clipPath :id="`${clipId}-pos`">
            <rect
              :x="padX"
              :y="padY"
              :width="innerW"
              :height="zeroY - padY"
            />
          </clipPath>
          <clipPath :id="`${clipId}-neg`">
            <rect
              :x="padX"
              :y="zeroY"
              :width="innerW"
              :height="padY + innerH - zeroY"
            />
          </clipPath>
          <pattern
            :id="`${clipId}-hatch-pos`"
            width="8"
            height="8"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <rect width="8" height="8" class="delta-chart__hatch-bg-pos" />
            <line x1="0" y1="0" x2="0" y2="8" class="delta-chart__hatch-line-pos" />
          </pattern>
          <pattern
            :id="`${clipId}-hatch-neg`"
            width="8"
            height="8"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(-45)"
          >
            <rect width="8" height="8" class="delta-chart__hatch-bg-neg" />
            <line x1="0" y1="0" x2="0" y2="8" class="delta-chart__hatch-line-neg" />
          </pattern>
        </defs>

        <slot name="overlay-below" />

        <line
          v-for="tick in xTicks"
          :key="`vx-${tick.minute}`"
          class="delta-chart__vgrid"
          :x1="tick.x"
          :x2="tick.x"
          :y1="padY"
          :y2="padY + innerH"
          aria-hidden="true"
        />

        <line
          v-for="tick in yTicks"
          :key="`hy-${tick.label}`"
          class="delta-chart__grid"
          :class="{ 'delta-chart__grid--zero': tick.isZero }"
          :x1="padX"
          :x2="width - padX"
          :y1="tick.y"
          :y2="tick.y"
          aria-hidden="true"
        />

        <line
          v-for="pl in phaseLines"
          :key="`pl-${pl.minute}`"
          class="delta-chart__phase-line"
          :x1="pl.x"
          :x2="pl.x"
          :y1="padY"
          :y2="padY + innerH"
          aria-hidden="true"
        />

        <polygon
          :points="areaPoints"
          :fill="`url(#${clipId}-hatch-pos)`"
          :clip-path="`url(#${clipId}-pos)`"
        />
        <polygon
          :points="areaPoints"
          :fill="`url(#${clipId}-hatch-neg)`"
          :clip-path="`url(#${clipId}-neg)`"
        />

        <polyline
          class="delta-chart__line-ink"
          fill="none"
          :points="linePoints"
        />
        <polyline
          class="delta-chart__line delta-chart__line--pos"
          fill="none"
          :points="linePoints"
          :clip-path="`url(#${clipId}-pos)`"
        />
        <polyline
          class="delta-chart__line delta-chart__line--neg"
          fill="none"
          :points="linePoints"
          :clip-path="`url(#${clipId}-neg)`"
        />

        <line
          v-if="activePoint"
          class="delta-chart__cursor"
          :x1="activePoint.x"
          :x2="activePoint.x"
          :y1="padY"
          :y2="padY + innerH"
          aria-hidden="true"
        />
        <line
          v-if="activePoint && isHovering"
          class="delta-chart__hcursor"
          :x1="padX"
          :x2="width - padX"
          :y1="activePoint.y"
          :y2="activePoint.y"
          aria-hidden="true"
        />
        <circle
          v-if="activePoint"
          class="delta-chart__dot"
          :class="activePoint.isPositive ? 'delta-chart__dot--pos' : 'delta-chart__dot--neg'"
          :cx="activePoint.x"
          :cy="activePoint.y"
          :r="dotRadius"
          aria-hidden="true"
        />

        <rect
          class="delta-chart__scrubber"
          role="slider"
          tabindex="0"
          :aria-label="scrubberAriaLabel"
          :aria-valuemin="0"
          :aria-valuemax="Math.max(0, points.length - 1)"
          :aria-valuenow="activePoint?.idx ?? 0"
          :aria-valuetext="scrubberValueText"
          :x="padX"
          :y="padY"
          :width="innerW"
          :height="innerH"
          @pointerdown="onSvgPointerMove"
          @pointermove="onSvgPointerMove"
          @pointerleave="onSvgPointerLeave"
          @focus="isHovering = true"
          @blur="onSvgPointerLeave"
          @keydown="onChartKeydown"
        />

        <slot name="overlay-above" />
      </svg>

      <div
        v-if="activePoint && isHovering && $slots.tooltip"
        class="delta-chart__tooltip"
        :class="{ 'delta-chart__tooltip--left': activePoint.xPct > 62 }"
        :style="{ left: `${activePoint.xPct}%` }"
        aria-hidden="true"
      >
        <slot name="tooltip" />
      </div>
    </div>

    <div class="delta-chart__xaxis" aria-hidden="true">
      <span
        v-for="(tick, idx) in xTicks"
        :key="`vx-label-${tick.minute}`"
        class="delta-chart__xaxis-label"
        :class="{
          'delta-chart__xaxis-label--start': idx === 0,
          'delta-chart__xaxis-label--end': idx === xTicks.length - 1,
          'delta-chart__xaxis-label--minor': idx > 0 && idx < xTicks.length - 1 && idx % 2 === 1 && xTicks.length > 6,
        }"
        :style="{ left: `${tick.xPct}%` }"
      >
        {{ tick.label }}
      </span>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.delta-chart {
  display: grid;
  grid-template-columns: 3.75rem minmax(0, 1fr);
  gap: var(--space-2xs) var(--space-xs);
  padding: var(--space-xs) var(--space-sm) var(--space-xs) var(--space-xs);
  background: var(--color-bg-inset);
  border: var(--border-ink);
  border-radius: var(--radius-xs);

  &--teams {
    --delta-pos: var(--color-team-amber);
    --delta-pos-soft: var(--color-team-amber-soft);
    --delta-neg: var(--color-team-sapphire);
    --delta-neg-soft: var(--color-team-sapphire-soft);
  }

  &--performance {
    --delta-pos: var(--color-soul);
    --delta-pos-soft: var(--color-soul-soft);
    --delta-neg: var(--color-status-danger);
    --delta-neg-soft: var(--color-status-danger-soft);
  }

  &__phases {
    grid-column: 2;
    position: relative;
    min-height: 1.25rem;
  }

  &__phase-label {
    position: absolute;
    top: 50%;
    transform: translate(-50%, -50%);
    color: var(--color-text-muted);
    font-family: var(--font-mono);
    font-size: var(--text-2xs);
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    white-space: nowrap;
    line-height: 1;
  }

  &__yaxis {
    grid-column: 1;
    position: relative;
  }

  &__yaxis-label {
    @include tabular-nums;

    position: absolute;
    right: 0;
    transform: translateY(-50%);
    color: var(--color-text-muted);
    font-family: var(--font-mono);
    font-size: var(--text-2xs);
    white-space: nowrap;
    line-height: 1;

    &--minor {
      display: none;

      @include bp-sm {
        display: block;
      }
    }
  }

  &__plot {
    grid-column: 2;
    position: relative;
  }

  &__svg {
    width: 100%;
    height: auto;
    display: block;
    cursor: crosshair;
  }

  &__xaxis {
    grid-column: 2;
    position: relative;
    min-height: 1.25rem;
  }

  &__xaxis-label {
    @include tabular-nums;

    position: absolute;
    top: 50%;
    transform: translate(-50%, -50%);
    color: var(--color-text-muted);
    font-family: var(--font-mono);
    font-size: var(--text-2xs);
    white-space: nowrap;
    line-height: 1;

    &--start {
      transform: translate(0, -50%);
    }

    &--end {
      transform: translate(-100%, -50%);
    }

    &--minor {
      display: none;

      @include bp-sm {
        display: block;
      }
    }
  }

  &__hatch-bg-pos {
    fill: var(--delta-pos-soft);
  }

  &__hatch-line-pos {
    stroke: var(--delta-pos);
    stroke-width: 1.4;
    stroke-opacity: 0.45;
  }

  &__hatch-bg-neg {
    fill: var(--delta-neg-soft);
  }

  &__hatch-line-neg {
    stroke: var(--delta-neg);
    stroke-width: 1.4;
    stroke-opacity: 0.45;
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
      stroke: var(--delta-pos);
    }

    &--neg {
      stroke: var(--delta-neg);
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
      fill: var(--delta-pos);
    }

    &--neg {
      fill: var(--delta-neg);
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
      vector-effect: non-scaling-stroke;
    }
  }

  &__tooltip {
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
    display: none;
    flex-direction: column;
    gap: var(--space-3xs);
    font-size: var(--text-2xs);

    @include bp-sm {
      display: flex;
    }

    &--left {
      transform: translateX(calc(-100% - var(--space-sm)));
    }
  }
}
</style>
