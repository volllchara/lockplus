<script setup lang="ts">
import type {
  MatchOverviewInteractions,
  MatchReplayEvent,
  MatchRosterPlayer,
} from '~~/shared/types/deadlock'
import { formatDuration } from '~/utils/formatters'

export interface ReplayHeroToken {
  accountId: number
  team: 0 | 1
  heroName: string
  image: string
  xPct: number
  yPct: number
  alive: boolean
}

const props = defineProps<{
  interactions: MatchOverviewInteractions
  currentTimeS: number
  focusedHeroId: number | null
  laneToneByIndex: Map<number, string>
  liveHeroTokens: ReplayHeroToken[]
  recentKills: Array<{
    event: MatchReplayEvent
    target: MatchRosterPlayer | null
  }>
}>()

const emit = defineEmits<{
  toggleFocusHero: [accountId: number]
  selectPlayer: [accountId: number]
}>()

function objectiveToneClass(obj: { kind: string, team: 0 | 1, lane: number | null }): string {
  if (obj.kind === 'core')
    return `map-obj--core map-obj--core-team${obj.team}`
  if (obj.kind === 'shrine')
    return 'map-obj--shrine'
  const kindMod = obj.kind === 'walker'
    ? 'map-obj--walker'
    : obj.kind === 'base_guardian'
      ? 'map-obj--base-guardian'
      : 'map-obj--guardian'
  if (obj.lane !== null) {
    const tone = props.laneToneByIndex.get(obj.lane)
    if (tone)
      return `${kindMod} map-obj--lane-${tone}`
  }
  return `${kindMod} map-obj--team${obj.team}`
}

function objectiveSize(kind: string): number {
  if (kind === 'walker')
    return 13
  if (kind === 'core')
    return 11
  if (kind === 'shrine')
    return 9
  if (kind === 'base_guardian')
    return 9
  return 11
}

const renderedZiplines = computed(() =>
  (props.interactions.ziplinePaths ?? []).map((zp, idx) => ({
    key: `zip-${idx}`,
    color: zp.color,
    points: zp.points.map(([x, y]) => `${(x * 440).toFixed(1)},${(y * 440).toFixed(1)}`).join(' '),
  })),
)

const baseArcPaths = computed(() => {
  const arcs: Array<{ key: string, d: string }> = []
  for (const obj of props.interactions.mapObjectives) {
    if (obj.kind !== 'core')
      continue
    const cx = obj.xNorm * 440
    const cy = obj.yNorm * 440
    const r = 20
    const d = obj.team === 1
      ? `M ${(cx - r).toFixed(1)} ${cy.toFixed(1)} A ${r} ${r} 0 0 0 ${(cx + r).toFixed(1)} ${cy.toFixed(1)}`
      : `M ${(cx - r).toFixed(1)} ${cy.toFixed(1)} A ${r} ${r} 0 0 1 ${(cx + r).toFixed(1)} ${cy.toFixed(1)}`
    arcs.push({ key: `arc-${obj.key}`, d })
  }
  return arcs
})

function baseGuardianOffsets(lane: number | null): Array<[number, number]> {
  if (lane === 1) {
    return [
      [-4, -4],
      [4, 4],
    ]
  }
  if (lane === 4) {
    return [
      [-4, 4],
      [4, -4],
    ]
  }
  return [
    [-5.5, 0],
    [5.5, 0],
  ]
}

interface RenderedObjectiveShape {
  key: string
  destroyedTimeS: number | null
  toneClass: string
  x: number
  y: number
  size: number
  transform: string
}

const renderedObjectives = computed<RenderedObjectiveShape[]>(() => {
  const shapes: RenderedObjectiveShape[] = []
  for (const obj of props.interactions.mapObjectives) {
    const toneClass = objectiveToneClass(obj)
    const cx = obj.xNorm * 440
    const cy = obj.yNorm * 440
    if (obj.kind === 'base_guardian') {
      baseGuardianOffsets(obj.lane).forEach(([ox, oy], pairIdx) => {
        const px = cx + ox
        const py = cy + oy
        shapes.push({
          key: `${obj.key}-${pairIdx}`,
          destroyedTimeS: obj.destroyedTimeS,
          toneClass,
          x: px - 4.5,
          y: py - 4.5,
          size: 9,
          transform: `rotate(45 ${px} ${py})`,
        })
      })
    }
    else {
      const size = objectiveSize(obj.kind)
      shapes.push({
        key: obj.key,
        destroyedTimeS: obj.destroyedTimeS,
        toneClass,
        x: cx - size / 2,
        y: cy - size / 2,
        size,
        transform: `rotate(45 ${cx} ${cy})`,
      })
    }
  }
  return shapes
})

const positionedRecentKills = computed(() => {
  const placed: Array<{ x: number, y: number }> = []
  const minDist = 0.085

  return props.recentKills.map((item) => {
    let x = item.event.xNorm ?? 0.5
    let y = item.event.yNorm ?? 0.5

    for (let attempt = 1; attempt <= 12; attempt += 1) {
      const collides = placed.some(p => Math.hypot(p.x - x, p.y - y) < minDist)
      if (!collides)
        break
      const angle = (attempt - 1) * (Math.PI / 3)
      const ring = Math.ceil(attempt / 6) * minDist
      x = Math.max(0.08, Math.min(0.92, (item.event.xNorm ?? 0.5) + Math.cos(angle) * ring))
      y = Math.max(0.08, Math.min(0.92, (item.event.yNorm ?? 0.5) + Math.sin(angle) * ring))
    }

    placed.push({ x, y })
    return { item, xNorm: x, yNorm: y }
  })
})
</script>

<template>
  <div class="replay-map-col">
    <div class="replay-map-stage">
      <img
        v-if="interactions.mapImage"
        class="replay-map-stage__bg"
        :src="interactions.mapImage"
        alt=""
        aria-hidden="true"
        width="440"
        height="440"
        loading="lazy"
      >

      <svg
        class="replay-map-stage__svg"
        viewBox="0 0 440 440"
        role="img"
        aria-label="Карта матча с разметкой линий, позициями героев и состоянием объектов"
      >
        <circle
          class="map-rim"
          cx="220"
          cy="220"
          r="217"
          aria-hidden="true"
        />

        <g v-if="renderedZiplines.length > 0" aria-hidden="true">
          <polyline
            v-for="zp in renderedZiplines"
            :key="zp.key"
            class="map-zipline"
            :stroke="zp.color || undefined"
            fill="none"
            :points="zp.points"
          />
        </g>

        <g v-if="baseArcPaths.length > 0" aria-hidden="true">
          <path
            v-for="arc in baseArcPaths"
            :key="arc.key"
            class="map-base-arc"
            :d="arc.d"
            fill="none"
          />
        </g>

        <g aria-hidden="true">
          <rect
            v-for="shape in renderedObjectives"
            :key="shape.key"
            :x="shape.x"
            :y="shape.y"
            :width="shape.size"
            :height="shape.size"
            :transform="shape.transform"
            class="map-obj"
            :class="[
              shape.toneClass,
              { 'map-obj--fallen': shape.destroyedTimeS !== null && shape.destroyedTimeS <= currentTimeS },
            ]"
          />
        </g>

        <g v-for="item in recentKills" :key="`kp-${item.event.id}`" aria-hidden="true">
          <circle
            class="map-kill-ping"
            :cx="(item.event.xNorm ?? 0.5) * 440"
            :cy="(item.event.yNorm ?? 0.5) * 440"
            r="14"
          />
        </g>
      </svg>

      <div v-if="interactions.hasMovementPaths" class="replay-map-tokens">
        <div
          v-for="tok in liveHeroTokens"
          :key="tok.accountId"
          class="map-token-anchor"
          :class="{ 'map-token-anchor--focused': focusedHeroId === tok.accountId }"
          :style="{ transform: `translate3d(${tok.xPct}%, ${tok.yPct}%, 0)` }"
        >
          <button
            type="button"
            class="map-token"
            :class="[
              tok.team === 0 ? 'map-token--amber' : 'map-token--sapphire',
              {
                'map-token--dead': !tok.alive,
                'map-token--focused': focusedHeroId === tok.accountId,
                'map-token--dimmed': focusedHeroId !== null && focusedHeroId !== tok.accountId,
              },
            ]"
            :aria-pressed="focusedHeroId === tok.accountId"
            :title="`${tok.heroName}${tok.alive ? '' : ' (в таверне)'}`"
            :aria-label="`${tok.heroName}${tok.alive ? '' : ' (в таверне)'}`"
            @click="emit('toggleFocusHero', tok.accountId)"
          >
            <img
              v-if="tok.image"
              :src="tok.image"
              alt=""
              aria-hidden="true"
              width="26"
              height="26"
            >
          </button>
        </div>
      </div>

      <div v-else class="replay-map-tokens">
        <div
          v-for="pin in positionedRecentKills"
          :key="`fb-${pin.item.event.id}`"
          class="map-token-anchor"
          :style="{ transform: `translate3d(${pin.xNorm * 100}%, ${pin.yNorm * 100}%, 0)` }"
        >
          <button
            type="button"
            class="map-token map-token--dead"
            :class="pin.item.event.team === 0 ? 'map-token--sapphire' : 'map-token--amber'"
            :title="`${formatDuration(pin.item.event.timeS)}: ${pin.item.event.label}`"
            :aria-label="pin.item.event.label"
            @click="pin.item.event.targetAccountId && emit('selectPlayer', pin.item.event.targetAccountId)"
          >
            <img
              v-if="pin.item.target?.hero.smallImage || pin.item.target?.hero.cardImage"
              :src="pin.item.target?.hero.smallImage || pin.item.target?.hero.cardImage"
              alt=""
              aria-hidden="true"
              width="24"
              height="24"
            >
          </button>
        </div>
      </div>
    </div>

    <p v-if="!interactions.hasMovementPaths" class="replay-map-note">
      Для этого матча API не вернул траектории движения - на карте показаны точки убийств и падение башен.
    </p>
  </div>
</template>

<style lang="scss" scoped>
.replay-map-col {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
}

.replay-map-stage {
  position: relative;
  width: 100%;
  aspect-ratio: 1 / 1;
  background: var(--color-art-well);
  border: var(--border-ink);
  border-radius: var(--radius-sm);
  box-shadow: var(--shadow-ink-xs);
  overflow: hidden;

  &__bg {
    position: absolute;
    inset: 6px;
    width: calc(100% - 12px);
    height: calc(100% - 12px);
    border-radius: 50%;
    object-fit: contain;
    opacity: 0.92;
  }

  &__svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }
}

.map-rim {
  fill: none;
  stroke: var(--color-border-default);
  stroke-width: 1.5;
}

.map-zipline {
  stroke: var(--color-team-sapphire-bright);
  stroke-width: 3.5;
  stroke-linecap: round;
  stroke-linejoin: round;
  opacity: 0.82;
}

.map-base-arc {
  stroke: var(--color-text-primary);
  stroke-width: 6.5;
  stroke-linecap: butt;
  opacity: 0.88;
}

.map-obj {
  stroke: var(--color-art-well);
  stroke-width: 1.6;
  transition: opacity var(--transition-base);

  &--team0,
  &--lane-yellow {
    fill: var(--color-team-amber);
    stroke: var(--color-team-amber);
  }

  &--team1,
  &--lane-blue {
    fill: var(--color-team-sapphire-bright);
    stroke: var(--color-team-sapphire-bright);
  }

  &--lane-green {
    fill: var(--color-vitality);
    stroke: var(--color-vitality);
  }

  &--guardian,
  &--base-guardian {
    stroke: var(--color-art-well);
    stroke-width: 1.4;
  }

  &--walker {
    fill: var(--color-art-well);
    stroke-width: 2.8;
  }

  &--shrine {
    fill: var(--color-art-well);
    stroke: var(--color-text-primary);
    stroke-width: 2;
  }

  &--core {
    fill: var(--color-text-primary);
    stroke: var(--color-art-well);
    stroke-width: 1.8;
  }

  &--core-team0 {
    stroke: var(--color-team-amber);
  }

  &--core-team1 {
    stroke: var(--color-team-sapphire-bright);
  }

  &--fallen {
    fill: var(--color-art-well);
    stroke: var(--color-border-strong);
    opacity: 0.35;
  }
}

.map-kill-ping {
  fill: var(--color-status-danger-soft);
  stroke: var(--color-status-danger);
  stroke-width: 2;
}

.replay-map-tokens {
  position: absolute;
  inset: 0;
  pointer-events: none;
}

.map-token-anchor {
  position: absolute;
  inset: 0;
  pointer-events: none;
  transition: transform 180ms linear;
  will-change: transform;

  &--focused {
    z-index: var(--z-sticky);
  }
}

.map-token {
  position: absolute;
  top: 0;
  left: 0;
  pointer-events: auto;
  width: 28px;
  height: 28px;
  padding: 0;
  border-radius: 50%;
  overflow: hidden;
  border: 2px solid var(--color-text-primary);
  box-shadow: 0 0 0 1.5px var(--color-ink-shadow), var(--shadow-ink-xs);
  background: var(--color-art-well);
  transform: translate(-50%, -50%);
  transition:
    opacity var(--transition-fast),
    transform var(--transition-fast);

  @include focus-ring;

  img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: center top;
  }

  &--amber {
    border-color: var(--color-team-amber);
  }

  &--sapphire {
    border-color: var(--color-team-sapphire-bright);
  }

  &--dead {
    opacity: 0.35;
    filter: grayscale(0.85);
  }

  &--dimmed {
    opacity: 0.25;
  }

  &--focused {
    z-index: var(--z-sticky);
    border-color: var(--color-soul);
    transform: translate(-50%, -50%) scale(1.24);
  }
}

.replay-map-note {
  font-size: var(--text-2xs);
  color: var(--color-text-muted);
}
</style>
