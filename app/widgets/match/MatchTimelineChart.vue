<script setup lang="ts">
import type { MatchOverviewSummary } from '~~/shared/types/deadlock'
import { LANE_PHASE_CUTOFF_MIN, MID_PHASE_CUTOFF_MIN } from '~~/shared/constants/analysis-thresholds'
import { formatDuration, formatSouls, formatSoulsExact, formatTeamName } from '~/utils/formatters'

const props = withDefaults(
  defineProps<{
    overview: MatchOverviewSummary
    focusedWindow?: { startTimeS: number, endTimeS: number, view?: 'timeline' | 'economy' } | null
  }>(),
  {
    focusedWindow: null,
  },
)

const viewMode = ref<string>('timeline')
const activeIdx = ref<number | null>(null)
const isHovering = ref(false)
const svgEl = ref<SVGSVGElement | null>(null)
const clipId = useId()

const viewOptions = computed(() => [
  { value: 'timeline', label: 'Ход матча (души)' },
  {
    value: 'economy',
    label: props.overview.lanes.length > 0
      ? 'Линии (0-9м) и экономика'
      : 'Экономика по источникам',
  },
])

watch(
  () => props.overview.timeline,
  () => {
    activeIdx.value = null
  },
)

watch(
  () => props.focusedWindow,
  (win) => {
    if (!win)
      return
    if (win.view)
      viewMode.value = win.view
    const pts = props.overview.timeline
    const matchIdx = pts.findIndex(p => p.timeS >= win.startTimeS)
    if (matchIdx >= 0)
      activeIdx.value = matchIdx
  },
)

const chart = computed(() => {
  const pts = props.overview.timeline
  if (pts.length < 2)
    return null

  const width = 800
  const height = 200
  const padX = 6
  const padY = 8
  const innerW = width - padX * 2
  const innerH = height - padY * 2

  const maxTimeS = Math.max(60, pts.at(-1)!.timeS)
  const rawMaxAbs = Math.max(4000, ...pts.map(p => Math.abs(p.netWorthDiff)))
  const step = rawMaxAbs > 24000
    ? 10000
    : rawMaxAbs > 10000
      ? 4000
      : 2000
  const maxAbs = Math.ceil(rawMaxAbs / step) * step

  const mapX = (timeS: number) => padX + (timeS / maxTimeS) * innerW
  const zeroY = padY + innerH / 2
  const mapY = (diff: number) => zeroY - (diff / maxAbs) * (innerH / 2)

  const mapped = pts.map((p, idx) => ({
    idx,
    minute: p.minute,
    timeS: p.timeS,
    team0NetWorth: p.team0NetWorth,
    team1NetWorth: p.team1NetWorth,
    diff: p.netWorthDiff,
    x: mapX(p.timeS),
    y: mapY(p.netWorthDiff),
    xPct: (mapX(p.timeS) / width) * 100,
    yPct: (mapY(p.netWorthDiff) / height) * 100,
  }))

  const linePoints = mapped.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')
  const areaPoints = `${mapped[0]!.x.toFixed(1)},${zeroY.toFixed(1)} ${linePoints} ${mapped.at(-1)!.x.toFixed(1)},${zeroY.toFixed(1)}`

  const halfMax = Math.round(maxAbs / 2)
  const yTicks = [
    {
      y: padY,
      label: `+${formatSouls(maxAbs)}`,
      isZero: false,
      isMinor: false,
    },
    {
      y: padY + innerH * 0.25,
      label: `+${formatSouls(halfMax)}`,
      isZero: false,
      isMinor: true,
    },
    {
      y: zeroY,
      label: '0',
      isZero: true,
      isMinor: false,
    },
    {
      y: padY + innerH * 0.75,
      label: `-${formatSouls(halfMax)}`,
      isZero: false,
      isMinor: true,
    },
    {
      y: padY + innerH,
      label: `-${formatSouls(maxAbs)}`,
      isZero: false,
      isMinor: false,
    },
  ].map(tick => ({
    ...tick,
    yPct: (tick.y / height) * 100,
  }))

  const maxMin = Math.round(maxTimeS / 60)
  const xTicks: Array<{ minute: number, x: number, xPct: number, label: string }> = []
  for (let m = 0; m <= maxMin; m += 5) {
    const x = mapX(m * 60)
    xTicks.push({
      minute: m,
      x,
      xPct: (x / width) * 100,
      label: `${m}м`,
    })
  }
  const trailingGap = maxMin - (xTicks.at(-1)?.minute ?? 0)
  if (trailingGap >= 4) {
    const x = mapX(maxTimeS)
    xTicks.push({
      minute: maxMin,
      x,
      xPct: (x / width) * 100,
      label: `${maxMin}м`,
    })
  }
  else if (trailingGap >= 2 && xTicks.length > 1) {
    const x = mapX(maxTimeS)
    xTicks[xTicks.length - 1] = {
      minute: maxMin,
      x,
      xPct: (x / width) * 100,
      label: `${maxMin}м`,
    }
  }

  const phaseBands: Array<{ label: string, x: number, xPct: number }> = []
  if (!props.overview.isBrawlMode && maxMin >= 10) {
    const laneX = mapX(Math.min(maxTimeS, LANE_PHASE_CUTOFF_MIN * 60) / 2)
    phaseBands.push({
      label: 'Линия',
      x: laneX,
      xPct: (laneX / width) * 100,
    })
    const midEnd = Math.min(maxTimeS, MID_PHASE_CUTOFF_MIN * 60)
    if (midEnd > LANE_PHASE_CUTOFF_MIN * 60 + 120) {
      const midX = mapX((LANE_PHASE_CUTOFF_MIN * 60 + midEnd) / 2)
      phaseBands.push({
        label: 'Мид',
        x: midX,
        xPct: (midX / width) * 100,
      })
    }
    if (maxTimeS > MID_PHASE_CUTOFF_MIN * 60 + 180) {
      const lateX = mapX((MID_PHASE_CUTOFF_MIN * 60 + maxTimeS) / 2)
      phaseBands.push({
        label: 'Лейт',
        x: lateX,
        xPct: (lateX / width) * 100,
      })
    }
  }

  const phaseLines = !props.overview.isBrawlMode
    ? [LANE_PHASE_CUTOFF_MIN, MID_PHASE_CUTOFF_MIN]
        .filter(m => m < maxMin - 1)
        .map(m => ({
          minute: m,
          x: mapX(m * 60),
        }))
    : []

  const highlightBand = props.focusedWindow ?? props.overview.turningPoint
  const turningRect = highlightBand
    ? {
        x: mapX(Math.max(0, highlightBand.startTimeS)),
        width: Math.max(8, mapX(Math.min(maxTimeS, highlightBand.endTimeS)) - mapX(Math.max(0, highlightBand.startTimeS))),
      }
    : null

  const eventMarkers = props.overview.events.map((ev, idx) => ({
    ...ev,
    key: `${ev.kind}-${ev.timeS}-${idx}`,
    x: mapX(Math.min(maxTimeS, ev.timeS)),
    y: ev.team === 0
      ? padY + 10
      : padY + innerH - 10,
  }))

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
    phaseBands,
    phaseLines,
    turningRect,
    eventMarkers,
  }
})

const activePoint = computed(() => {
  if (!chart.value)
    return null
  if (activeIdx.value !== null && chart.value.mapped[activeIdx.value])
    return chart.value.mapped[activeIdx.value]
  return chart.value.mapped.at(-1) ?? null
})

const nearbyEvents = computed(() => {
  if (!activePoint.value)
    return []
  const t = activePoint.value.timeS
  return props.overview.events.filter(e => Math.abs(e.timeS - t) <= 60).slice(0, 3)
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
  if (event.key === 'ArrowRight' || event.key === 'ArrowUp')
    nextIdx = Math.min(count - 1, cur + 1)
  else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown')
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

function focusEventTime(timeS: number) {
  if (!chart.value || chart.value.mapped.length === 0)
    return
  let bestIdx = 0
  let bestDist = Infinity
  for (const pt of chart.value.mapped) {
    const dist = Math.abs(pt.timeS - timeS)
    if (dist < bestDist) {
      bestDist = dist
      bestIdx = pt.idx
    }
  }
  activeIdx.value = bestIdx
  isHovering.value = false
}

function formatDiffLeader(diff: number): string {
  if (diff === 0)
    return 'Равенство'
  const leader = diff > 0
    ? formatTeamName(0)
    : formatTeamName(1)
  return `${leader} +${formatSoulsExact(Math.abs(diff))}`
}
</script>

<template>
  <UiPanel
    title="Перевес по душам"
    caption="ТАЙМЛАЙН"
    heading-id="match-timeline-heading"
  >
    <template #actions>
      <UiSegmented
        v-model="viewMode"
        :options="viewOptions"
        legend="Режим графика обзора матча"
        size="sm"
      />
    </template>

    <!-- View 1: Engraved ΔNW(t) SVG Timeline with diagonal comic hatching & double ink stroke -->
    <div v-if="viewMode === 'timeline'" class="timeline-chart">
      <p v-if="!chart" class="timeline-chart__empty">
        Недостаточно временных точек для построения графика преимущества по душам.
      </p>
      <template v-else>
        <div class="timeline-chart__head">
          <div class="timeline-chart__legend">
            <span class="timeline-chart__side timeline-chart__side--amber">
              <TeamLogo :team="0" size="xs" /> (вверх)
            </span>
            <span class="timeline-chart__side timeline-chart__side--sapphire">
              <TeamLogo :team="1" size="xs" /> (вниз)
            </span>
          </div>

          <p v-if="activePoint" class="timeline-chart__readout" aria-live="polite">
            <span class="timeline-chart__min">{{ activePoint.minute }} мин</span>
            <strong
              class="timeline-chart__delta"
              :class="activePoint.diff >= 0 ? 'timeline-chart__delta--amber' : 'timeline-chart__delta--sapphire'"
            >
              {{ formatDiffLeader(activePoint.diff) }}
            </strong>
            <span class="timeline-chart__totals">
              ({{ formatSouls(activePoint.team0NetWorth) }} vs {{ formatSouls(activePoint.team1NetWorth) }})
            </span>
          </p>
        </div>

        <div class="timeline-chart__canvas">
          <!-- HTML Phase band headers (crisp unscaled typography) -->
          <div v-if="chart.phaseBands.length > 0" class="timeline-chart__phases" aria-hidden="true">
            <span
              v-for="band in chart.phaseBands"
              :key="band.label"
              class="timeline-chart__phase-label"
              :style="{ left: `${band.xPct}%` }"
            >
              {{ band.label }}
            </span>
          </div>

          <!-- HTML Y-axis labels aligned to SVG gridlines -->
          <div class="timeline-chart__yaxis" aria-hidden="true">
            <span
              v-for="tick in chart.yTicks"
              :key="`hy-label-${tick.label}`"
              class="timeline-chart__yaxis-label"
              :class="{ 'timeline-chart__yaxis-label--minor': tick.isMinor }"
              :style="{ top: `${tick.yPct}%` }"
            >
              {{ tick.label }}
            </span>
          </div>

          <div class="timeline-chart__plot">
            <svg
              ref="svgEl"
              class="timeline-chart__svg"
              :viewBox="`0 0 ${chart.width} ${chart.height}`"
              role="group"
              aria-label="График преимущества по душам по ходу матча"
            >
              <defs>
                <clipPath :id="`${clipId}-amber`">
                  <rect
                    :x="chart.padX"
                    :y="chart.padY"
                    :width="chart.innerW"
                    :height="chart.zeroY - chart.padY"
                  />
                </clipPath>
                <clipPath :id="`${clipId}-sapphire`">
                  <rect
                    :x="chart.padX"
                    :y="chart.zeroY"
                    :width="chart.innerW"
                    :height="chart.padY + chart.innerH - chart.zeroY"
                  />
                </clipPath>
                <pattern
                  :id="`${clipId}-hatch-amber`"
                  width="8"
                  height="8"
                  patternUnits="userSpaceOnUse"
                  patternTransform="rotate(45)"
                >
                  <rect width="8" height="8" class="timeline-chart__hatch-bg-amber" />
                  <line x1="0" y1="0" x2="0" y2="8" class="timeline-chart__hatch-line-amber" />
                </pattern>
                <pattern
                  :id="`${clipId}-hatch-sapphire`"
                  width="8"
                  height="8"
                  patternUnits="userSpaceOnUse"
                  patternTransform="rotate(-45)"
                >
                  <rect width="8" height="8" class="timeline-chart__hatch-bg-sapphire" />
                  <line x1="0" y1="0" x2="0" y2="8" class="timeline-chart__hatch-line-sapphire" />
                </pattern>
              </defs>

              <!-- Turning point / focused window highlight -->
              <rect
                v-if="chart.turningRect"
                class="timeline-chart__turning"
                :x="chart.turningRect.x"
                :y="chart.padY"
                :width="chart.turningRect.width"
                :height="chart.innerH"
                aria-hidden="true"
              />

              <!-- Vertical 5m gridlines -->
              <line
                v-for="tick in chart.xTicks"
                :key="`vx-${tick.minute}`"
                class="timeline-chart__vgrid"
                :x1="tick.x"
                :x2="tick.x"
                :y1="chart.padY"
                :y2="chart.padY + chart.innerH"
                aria-hidden="true"
              />

              <!-- 5 Horizontal Y-axis reference lines -->
              <line
                v-for="tick in chart.yTicks"
                :key="`hy-${tick.label}`"
                class="timeline-chart__grid"
                :class="{ 'timeline-chart__grid--zero': tick.isZero }"
                :x1="chart.padX"
                :x2="chart.width - chart.padX"
                :y1="tick.y"
                :y2="tick.y"
                aria-hidden="true"
              />

              <!-- Phase boundary lines (9m / 20m) -->
              <line
                v-for="pl in chart.phaseLines"
                :key="`pl-${pl.minute}`"
                class="timeline-chart__phase-line"
                :x1="pl.x"
                :x2="pl.x"
                :y1="chart.padY"
                :y2="chart.padY + chart.innerH"
                aria-hidden="true"
              />

              <!-- Hatched engraving lead areas -->
              <polygon
                :points="chart.areaPoints"
                :fill="`url(#${clipId}-hatch-amber)`"
                :clip-path="`url(#${clipId}-amber)`"
              />
              <polygon
                :points="chart.areaPoints"
                :fill="`url(#${clipId}-hatch-sapphire)`"
                :clip-path="`url(#${clipId}-sapphire)`"
              />

              <!-- Double-ink curve: thick ink under-stroke + colored core -->
              <polyline
                class="timeline-chart__line-ink"
                fill="none"
                :points="chart.linePoints"
              />
              <polyline
                class="timeline-chart__line timeline-chart__line--amber"
                fill="none"
                :points="chart.linePoints"
                :clip-path="`url(#${clipId}-amber)`"
              />
              <polyline
                class="timeline-chart__line timeline-chart__line--sapphire"
                fill="none"
                :points="chart.linePoints"
                :clip-path="`url(#${clipId}-sapphire)`"
              />

              <!-- Crosshair & active anchor dot -->
              <line
                v-if="activePoint"
                class="timeline-chart__cursor"
                :x1="activePoint.x"
                :x2="activePoint.x"
                :y1="chart.padY"
                :y2="chart.padY + chart.innerH"
                aria-hidden="true"
              />
              <line
                v-if="activePoint && isHovering"
                class="timeline-chart__hcursor"
                :x1="chart.padX"
                :x2="chart.width - chart.padX"
                :y1="activePoint.y"
                :y2="activePoint.y"
                aria-hidden="true"
              />
              <circle
                v-if="activePoint"
                class="timeline-chart__dot"
                :class="activePoint.diff >= 0 ? 'timeline-chart__dot--amber' : 'timeline-chart__dot--sapphire'"
                :cx="activePoint.x"
                :cy="activePoint.y"
                r="5"
                aria-hidden="true"
              />

              <!-- Full-plot accessible hover, touch & keyboard scrubber surface -->
              <rect
                class="timeline-chart__scrubber"
                role="slider"
                tabindex="0"
                aria-label="Выбор минуты на графике преимущества по душам"
                :aria-valuemin="0"
                :aria-valuemax="chart.mapped.length - 1"
                :aria-valuenow="activePoint?.idx ?? 0"
                :aria-valuetext="activePoint ? `${activePoint.minute} мин: ${formatDiffLeader(activePoint.diff)}` : undefined"
                :x="chart.padX"
                :y="chart.padY"
                :width="chart.innerW"
                :height="chart.innerH"
                @pointerdown="onSvgPointerMove"
                @pointermove="onSvgPointerMove"
                @pointerleave="onSvgPointerLeave"
                @focus="isHovering = true"
                @blur="onSvgPointerLeave"
                @keydown="onChartKeydown"
              />

              <!-- Objective & Mid-Boss markers (pointer-events: none -> zero scrubber dead zones) -->
              <g v-for="ev in chart.eventMarkers" :key="ev.key" aria-hidden="true">
                <circle
                  class="timeline-chart__event"
                  :class="[
                    ev.team === 0 ? 'timeline-chart__event--amber' : 'timeline-chart__event--sapphire',
                    { 'timeline-chart__event--major': ev.kind === 'mid_boss' || ev.kind === 'rejuvenator_steal' },
                  ]"
                  :cx="ev.x"
                  :cy="ev.y"
                  :r="ev.kind === 'mid_boss' || ev.kind === 'rejuvenator_steal' ? 5 : 3.5"
                />
              </g>
            </svg>

            <!-- Floating Comic Callout Tooltip -->
            <div
              v-if="activePoint && isHovering"
              class="timeline-tooltip"
              :class="{ 'timeline-tooltip--left': activePoint.xPct > 62 }"
              :style="{ left: `${activePoint.xPct}%` }"
              aria-hidden="true"
            >
              <p class="timeline-tooltip__head">
                <strong>{{ activePoint.minute }} мин</strong>
                <span :class="activePoint.diff >= 0 ? 'timeline-tooltip__amber' : 'timeline-tooltip__sapphire'">
                  {{ formatDiffLeader(activePoint.diff) }}
                </span>
              </p>
              <p class="timeline-tooltip__row">
                <span class="timeline-tooltip__amber">{{ formatTeamName(0) }}: {{ formatSouls(activePoint.team0NetWorth) }}</span>
                <span class="timeline-tooltip__sapphire">{{ formatTeamName(1) }}: {{ formatSouls(activePoint.team1NetWorth) }}</span>
              </p>
              <ul v-if="nearbyEvents.length > 0" class="timeline-tooltip__events">
                <li v-for="ev in nearbyEvents" :key="`${ev.kind}-${ev.timeS}-${ev.label}`">
                  {{ formatDuration(ev.timeS) }} · {{ ev.label }}
                </li>
              </ul>
            </div>
          </div>

          <!-- HTML X-axis labels aligned to SVG gridlines -->
          <div class="timeline-chart__xaxis" aria-hidden="true">
            <span
              v-for="(tick, idx) in chart.xTicks"
              :key="`vx-label-${tick.minute}`"
              class="timeline-chart__xaxis-label"
              :class="{
                'timeline-chart__xaxis-label--start': idx === 0,
                'timeline-chart__xaxis-label--end': idx === chart.xTicks.length - 1,
                'timeline-chart__xaxis-label--minor': idx > 0 && idx < chart.xTicks.length - 1 && idx % 2 === 1 && chart.xTicks.length > 6,
              }"
              :style="{ left: `${tick.xPct}%` }"
            >
              {{ tick.label }}
            </span>
          </div>
        </div>

        <ul v-if="overview.events.length > 0" class="timeline-events" aria-label="Ключевые события матча">
          <li
            v-for="(ev, idx) in overview.events"
            :key="`${ev.kind}-${ev.timeS}-${idx}`"
            class="timeline-events__item"
          >
            <button
              type="button"
              class="timeline-events__chip"
              :class="[
                ev.team === 0 ? 'timeline-events__chip--amber' : ev.team === 1 ? 'timeline-events__chip--sapphire' : '',
                {
                  'timeline-events__chip--danger': ev.kind === 'rejuvenator_steal',
                  'timeline-events__chip--accent': ev.kind === 'mid_boss',
                },
              ]"
              @click="focusEventTime(ev.timeS)"
            >
              <span class="timeline-events__dot" aria-hidden="true" />
              <span class="timeline-events__time">{{ formatDuration(ev.timeS) }}</span>
              <span class="timeline-events__label">{{ ev.label }}</span>
            </button>
          </li>
        </ul>
      </template>
    </div>

    <!-- View 2: 3-Lane Breakdown + Gold Source Ledger -->
    <div v-else class="economy-view">
      <div v-if="overview.lanes.length > 0" class="lanes-grid">
        <article
          v-for="lane in overview.lanes"
          :key="lane.laneIndex"
          class="lane-card"
        >
          <header class="lane-card__head">
            <h3 class="lane-card__title">
              {{ lane.laneName }}
            </h3>
            <UiBadge
              variant="tag"
              :tone="lane.winner === null ? 'neutral' : lane.winner === 0 ? 'accent' : 'soul'"
              size="sm"
            >
              {{ lane.winner === null ? 'Ровная линия' : `${formatTeamName(lane.winner)} +${formatSoulsExact(Math.abs(lane.netWorthDiffAt9m))}` }}
            </UiBadge>
          </header>

          <div class="lane-card__sides">
            <div class="lane-card__side">
              <span class="lane-card__heroes">
                {{ lane.team0Heroes.map(h => h.heroName).join(' + ') || '-' }}
              </span>
              <span class="lane-card__nw lane-card__nw--amber">
                {{ formatSouls(lane.team0NetWorthAt9m) }} · {{ lane.team0EarlyDeaths }} см.
              </span>
            </div>
            <div class="lane-card__side">
              <span class="lane-card__heroes">
                {{ lane.team1Heroes.map(h => h.heroName).join(' + ') || '-' }}
              </span>
              <span class="lane-card__nw lane-card__nw--sapphire">
                {{ formatSouls(lane.team1NetWorthAt9m) }} · {{ lane.team1EarlyDeaths }} см.
              </span>
            </div>
          </div>

          <p v-if="lane.guardianWinner !== null && lane.guardianTimeS" class="lane-card__guardian">
            Первый Guardian: {{ formatTeamName(lane.guardianWinner) }} ({{ formatDuration(lane.guardianTimeS) }})
          </p>
        </article>
      </div>

      <div class="gold-sources">
        <div class="gold-sources__head">
          <span class="gold-sources__col gold-sources__col--amber">{{ formatTeamName(0) }}</span>
          <span class="gold-sources__col">Источник экономики</span>
          <span class="gold-sources__col gold-sources__col--sapphire">{{ formatTeamName(1) }}</span>
          <span class="gold-sources__col gold-sources__col--diff">Разница</span>
        </div>

        <ul class="gold-sources__list">
          <li
            v-for="row in overview.goldSources"
            :key="row.key"
            class="gold-sources__row"
          >
            <span class="gold-sources__val gold-sources__val--amber">
              {{ row.unit === 'souls' ? formatSouls(row.team0Value) : row.team0Value }}
            </span>
            <span class="gold-sources__label">{{ row.label }}</span>
            <span class="gold-sources__val gold-sources__val--sapphire">
              {{ row.unit === 'souls' ? formatSouls(row.team1Value) : row.team1Value }}
            </span>
            <span
              class="gold-sources__diff"
              :class="row.diff > 0 ? 'gold-sources__diff--amber' : row.diff < 0 ? 'gold-sources__diff--sapphire' : ''"
            >
              {{ row.diff > 0 ? '+' : '' }}{{ row.unit === 'souls' ? formatSoulsExact(row.diff) : row.diff }}
            </span>
          </li>
        </ul>
      </div>
    </div>
  </UiPanel>
</template>

<style lang="scss" scoped>
.timeline-chart {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);

  &__empty {
    padding: var(--space-md);
    font-size: var(--text-xs);
    color: var(--color-text-muted);
    background: var(--color-bg-inset);
    border: var(--border-ink-thin);
    border-radius: var(--radius-xs);
    text-align: center;
  }

  &__head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-xs) var(--space-md);
    min-height: 44px;
    padding: var(--space-xs) var(--space-sm);
    background: var(--color-bg-inset);
    border: var(--border-ink-thin);
    border-radius: var(--radius-xs);
  }

  &__legend {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-sm);
    font-size: var(--text-2xs);
  }

  &__side {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2xs);
    font-weight: 600;

    &--amber {
      color: var(--color-team-amber-text);
    }

    &--sapphire {
      color: var(--color-team-sapphire-text);
    }
  }

  &__readout {
    @include tabular-nums;

    display: inline-flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--space-3xs) var(--space-2xs);
    min-height: 26px;
    line-height: 1.4;
    max-width: 100%;
    font-size: var(--text-xs);
  }

  &__min {
    color: var(--color-text-secondary);
    font-weight: 600;
  }

  &__delta {
    font-weight: 600;

    &--amber {
      color: var(--color-team-amber-text);
    }

    &--sapphire {
      color: var(--color-team-sapphire-text);
    }
  }

  &__totals {
    color: var(--color-text-muted);
    font-size: var(--text-2xs);
  }

  &__canvas {
    display: grid;
    grid-template-columns: 3.75rem minmax(0, 1fr);
    gap: var(--space-2xs) var(--space-xs);
    padding: var(--space-xs) var(--space-sm) var(--space-xs) var(--space-xs);
    background: var(--color-bg-inset);
    border: var(--border-ink);
    border-radius: var(--radius-xs);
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
    aspect-ratio: 800 / 200;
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

  &__hatch-bg-amber {
    fill: var(--color-team-amber-soft);
  }

  &__hatch-line-amber {
    stroke: var(--color-team-amber);
    stroke-width: 1.4;
    stroke-opacity: 0.42;
  }

  &__hatch-bg-sapphire {
    fill: var(--color-team-sapphire-soft);
  }

  &__hatch-line-sapphire {
    stroke: var(--color-team-sapphire);
    stroke-width: 1.4;
    stroke-opacity: 0.42;
  }

  &__turning {
    fill: var(--color-weapon-soft);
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
    stroke-width: 2.4;
    stroke-linecap: round;
    stroke-linejoin: round;

    &--amber {
      stroke: var(--color-team-amber);
    }

    &--sapphire {
      stroke: var(--color-team-sapphire);
    }
  }

  &__event {
    pointer-events: none;
    stroke: var(--color-border-ink);
    stroke-width: 1.5;

    &--amber {
      fill: var(--color-team-amber);
    }

    &--sapphire {
      fill: var(--color-team-sapphire);
    }

    &--major {
      stroke: var(--color-border-brass);
      stroke-width: 2;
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

    &--amber {
      fill: var(--color-team-amber);
    }

    &--sapphire {
      fill: var(--color-team-sapphire);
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
}

.timeline-tooltip {
  @include tabular-nums;

  position: absolute;
  top: var(--space-sm);
  z-index: var(--z-sticky);
  transform: translateX(var(--space-sm));
  min-width: 196px;
  max-width: 256px;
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

  &__head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-xs);
    color: var(--color-text-primary);
  }

  &__row {
    display: flex;
    justify-content: space-between;
    gap: var(--space-xs);
  }

  &__amber {
    color: var(--color-team-amber-text);
    font-weight: 600;
  }

  &__sapphire {
    color: var(--color-team-sapphire-text);
    font-weight: 600;
  }

  &__events {
    padding-top: var(--space-3xs);
    border-top: 1px dashed var(--color-border-default);
    color: var(--color-text-secondary);
    display: flex;
    flex-direction: column;
    gap: var(--space-3xs);
  }
}

.timeline-events {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2xs);

  &__chip {
    @include tabular-nums;

    display: inline-flex;
    align-items: center;
    gap: var(--space-2xs);
    padding: 4px var(--space-xs);
    background: var(--color-bg-elevated);
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-xs);
    font-size: var(--text-2xs);
    color: var(--color-text-secondary);
    transition:
      background-color var(--transition-fast),
      border-color var(--transition-fast),
      color var(--transition-fast);

    @include focus-ring;

    &:hover {
      background: var(--color-bg-hover);
      border-color: var(--color-border-default);
      color: var(--color-text-primary);
    }

    &--accent {
      border-color: var(--color-weapon-border);
    }

    &--danger {
      border-color: var(--color-status-danger-border);
      color: var(--color-danger-text);
    }
  }

  &__dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--color-text-muted);
    flex-shrink: 0;
  }

  &__chip--amber &__dot {
    background: var(--color-team-amber);
  }

  &__chip--sapphire &__dot {
    background: var(--color-team-sapphire);
  }

  &__time {
    font-weight: 600;
    color: var(--color-text-primary);
  }
}

.economy-view {
  display: flex;
  flex-direction: column;
  gap: var(--space-md);
}

.lanes-grid {
  display: grid;
  grid-template-columns: 1fr;
  gap: var(--space-sm);

  @include bp-md {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

.lane-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  padding: var(--space-sm);
  background: var(--color-bg-elevated);
  border: var(--border-ink-thin);
  border-radius: var(--radius-xs);
  box-shadow: var(--shadow-ink-xs);

  &__head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2xs);
  }

  &__title {
    @include type-card-title;
  }

  &__sides {
    display: flex;
    flex-direction: column;
    gap: var(--space-2xs);
  }

  &__side {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-xs);
    font-size: var(--text-xs);
  }

  &__heroes {
    color: var(--color-text-secondary);

    @include truncate;
  }

  &__nw {
    @include tabular-nums;

    font-size: var(--text-2xs);
    font-weight: 600;
    white-space: nowrap;

    &--amber {
      color: var(--color-team-amber-text);
    }

    &--sapphire {
      color: var(--color-team-sapphire-text);
    }
  }

  &__guardian {
    @include tabular-nums;

    font-size: var(--text-2xs);
    color: var(--color-text-muted);
    padding-top: var(--space-2xs);
    border-top: 1px dashed var(--color-border-default);
  }
}

.gold-sources {
  display: flex;
  flex-direction: column;
  gap: var(--space-2xs);
  padding: var(--space-sm);
  background: var(--color-bg-inset);
  border: var(--border-ink-thin);
  border-radius: var(--radius-xs);
  overflow-x: auto;

  &__head,
  &__row {
    @include tabular-nums;

    display: grid;
    grid-template-columns: 76px minmax(140px, 1fr) 76px 86px;
    align-items: center;
    gap: var(--space-xs);
    min-width: 400px;
  }

  &__head {
    @include eyebrow-label;

    padding-bottom: var(--space-2xs);
    border-bottom: 1px solid var(--color-border-subtle);
  }

  &__col--sapphire,
  &__col--diff {
    text-align: right;
  }

  &__list {
    display: flex;
    flex-direction: column;
    gap: var(--space-3xs);
  }

  &__row {
    font-size: var(--text-xs);
    padding: var(--space-3xs) 0;
    border-bottom: 1px dashed var(--color-border-subtle);

    &:last-child {
      border-bottom: 0;
    }
  }

  &__label {
    color: var(--color-text-secondary);
  }

  &__val {
    font-weight: 600;

    &--amber {
      color: var(--color-team-amber-text);
    }

    &--sapphire {
      color: var(--color-team-sapphire-text);
      text-align: right;
    }
  }

  &__diff {
    text-align: right;
    font-weight: 600;
    color: var(--color-text-muted);

    &--amber {
      color: var(--color-team-amber-text);
    }

    &--sapphire {
      color: var(--color-team-sapphire-text);
    }
  }
}
</style>
