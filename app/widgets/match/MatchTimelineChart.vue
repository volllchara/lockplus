<script setup lang="ts">
import type { MatchOverviewSummary } from '~~/shared/types/deadlock'
import { LANE_PHASE_CUTOFF_MIN, MID_PHASE_CUTOFF_MIN } from '~~/shared/constants/analysis-thresholds'
import {
  buildMinuteXTicks,
  buildPhaseBands,
  buildSymmetricYTicks,
} from '~/utils/chart-axes'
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

const { t } = useI18n()

const viewMode = ref<'timeline' | 'economy'>('timeline')

const viewOptions = computed<Array<{ value: 'timeline' | 'economy', label: string }>>(() => [
  {
    value: 'timeline',
    label: t('match.timeline.viewTimeline'),
  },
  {
    value: 'economy',
    label: props.overview.lanes.length > 0
      ? t('match.timeline.viewEconomyWithLanes')
      : t('match.timeline.viewEconomySources'),
  },
])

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
    isPositive: p.netWorthDiff >= 0,
  }))

  const linePoints = mapped.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')
  const areaPoints = `${mapped[0]!.x.toFixed(1)},${zeroY.toFixed(1)} ${linePoints} ${mapped.at(-1)!.x.toFixed(1)},${zeroY.toFixed(1)}`

  const yTicks = buildSymmetricYTicks({
    padY,
    innerH,
    height,
    maxAbs,
    formatValue: formatSouls,
  })

  const maxMin = Math.round(maxTimeS / 60)
  const xTicks = buildMinuteXTicks({
    maxMin,
    width,
    mapMinuteToX: m => mapX(m * 60),
    endX: mapX(maxTimeS),
  })

  const phaseBands = !props.overview.isBrawlMode
    ? buildPhaseBands({
        maxMinExact: maxTimeS / 60,
        maxMinRounded: maxMin,
        width,
        laneCutoffMin: LANE_PHASE_CUTOFF_MIN,
        midCutoffMin: MID_PHASE_CUTOFF_MIN,
        mapMinuteToX: m => mapX(m * 60),
      })
    : []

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

const activeIdx = ref<number | null>(null)
const isHovering = ref(false)

watch(
  () => props.overview.timeline,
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

const nearbyEvents = computed(() => {
  if (!activePoint.value)
    return []
  const t = activePoint.value.timeS
  return props.overview.events.filter(e => Math.abs(e.timeS - t) <= 60).slice(0, 3)
})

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
    return t('match.timeline.even')
  const leader = diff > 0
    ? formatTeamName(0)
    : formatTeamName(1)
  return `${leader} +${formatSoulsExact(Math.abs(diff))}`
}
</script>

<template>
  <UiPanel
    :title="t('match.timeline.title')"
    :caption="t('match.timeline.caption')"
    heading-id="match-timeline-heading"
  >
    <template #actions>
      <UiSegmented
        v-model="viewMode"
        :options="viewOptions"
        :legend="t('match.timeline.viewLegend')"
        size="sm"
      />
    </template>

    <!-- View 1: Engraved ΔNW(t) SVG Timeline with diagonal comic hatching & double ink stroke -->
    <div v-if="viewMode === 'timeline'" class="timeline-chart">
      <p v-if="!chart" class="timeline-chart__empty">
        {{ t('match.timeline.empty') }}
      </p>
      <template v-else>
        <div class="timeline-chart__head">
          <div class="timeline-chart__legend">
            <span class="timeline-chart__side timeline-chart__side--amber">
              <TeamLogo :team="0" size="xs" /> {{ t('match.timeline.up') }}
            </span>
            <span class="timeline-chart__side timeline-chart__side--sapphire">
              <TeamLogo :team="1" size="xs" /> {{ t('match.timeline.down') }}
            </span>
          </div>

          <p v-if="activePoint" class="timeline-chart__readout" aria-live="polite">
            <span class="timeline-chart__min">{{ t('match.timeline.min', { minute: activePoint.minute }) }}</span>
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
          tone="teams"
          :dot-radius="5"
          :chart-aria-label="t('match.timeline.chartAria')"
          :scrubber-aria-label="t('match.timeline.scrubberAria')"
          :scrubber-value-text="activePoint ? `${t('match.timeline.min', { minute: activePoint.minute })}: ${formatDiffLeader(activePoint.diff)}` : undefined"
        >
          <template #overlay-below>
            <rect
              v-if="chart.turningRect"
              class="timeline-chart__turning"
              :x="chart.turningRect.x"
              :y="chart.padY"
              :width="chart.turningRect.width"
              :height="chart.innerH"
              aria-hidden="true"
            />
          </template>

          <template #overlay-above>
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
          </template>

          <template v-if="activePoint" #tooltip>
            <p class="timeline-tooltip__head">
              <strong>{{ t('match.timeline.min', { minute: activePoint.minute }) }}</strong>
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
          </template>
        </DeltaAreaChart>

        <ul v-if="overview.events.length > 0" class="timeline-events" :aria-label="t('match.timeline.eventsAria')">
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
              {{ lane.winner === null ? t('match.timeline.evenLane') : `${formatTeamName(lane.winner)} +${formatSoulsExact(Math.abs(lane.netWorthDiffAt9m))}` }}
            </UiBadge>
          </header>

          <div class="lane-card__sides">
            <div class="lane-card__side">
              <span class="lane-card__heroes" :title="lane.team0Heroes.map(h => h.heroName).join(' + ') || undefined">
                {{ lane.team0Heroes.map(h => h.heroName).join(' + ') || '-' }}
              </span>
              <span class="lane-card__nw lane-card__nw--amber">
                {{ formatSouls(lane.team0NetWorthAt9m) }} · {{ t('match.timeline.deathsShort', { count: lane.team0EarlyDeaths }) }}
              </span>
            </div>
            <div class="lane-card__side">
              <span class="lane-card__heroes" :title="lane.team1Heroes.map(h => h.heroName).join(' + ') || undefined">
                {{ lane.team1Heroes.map(h => h.heroName).join(' + ') || '-' }}
              </span>
              <span class="lane-card__nw lane-card__nw--sapphire">
                {{ formatSouls(lane.team1NetWorthAt9m) }} · {{ t('match.timeline.deathsShort', { count: lane.team1EarlyDeaths }) }}
              </span>
            </div>
          </div>

          <p v-if="lane.guardianWinner !== null && lane.guardianTimeS" class="lane-card__guardian">
            {{ t('match.timeline.firstGuardian', { team: formatTeamName(lane.guardianWinner), time: formatDuration(lane.guardianTimeS) }) }}
          </p>
        </article>
      </div>

      <div class="gold-sources">
        <div class="gold-sources__head">
          <span class="gold-sources__col gold-sources__col--amber">{{ formatTeamName(0) }}</span>
          <span class="gold-sources__col">{{ t('match.timeline.economySourceCol') }}</span>
          <span class="gold-sources__col gold-sources__col--sapphire">{{ formatTeamName(1) }}</span>
          <span class="gold-sources__col gold-sources__col--diff">{{ t('match.timeline.diffCol') }}</span>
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

  &__turning {
    fill: var(--color-weapon-soft);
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
}

.timeline-tooltip {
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
    padding: var(--space-2xs) var(--space-xs);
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
