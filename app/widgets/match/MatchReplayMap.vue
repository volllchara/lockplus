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

export interface ReplayLaneLine {
  lane: number
  tone: string
  points: string
}

const props = defineProps<{
  interactions: MatchOverviewInteractions
  currentTimeS: number
  focusedHeroId: number | null
  laneLines: ReplayLaneLine[]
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
          r="214"
          aria-hidden="true"
        />

        <g v-if="renderedZiplines.length > 0" aria-hidden="true">
          <polyline
            v-for="zp in renderedZiplines"
            :key="zp.key"
            class="map-zipline"
            :stroke="zp.color"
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
          <template v-for="obj in interactions.mapObjectives" :key="obj.key">
            <template v-if="obj.kind === 'base_guardian'">
              <rect
                v-for="([ox, oy], pairIdx) in baseGuardianOffsets(obj.lane)"
                :key="`${obj.key}-${pairIdx}`"
                :x="obj.xNorm * 440 + ox - 4.5"
                :y="obj.yNorm * 440 + oy - 4.5"
                width="9"
                height="9"
                :transform="`rotate(45 ${obj.xNorm * 440 + ox} ${obj.yNorm * 440 + oy})`"
                class="map-obj"
                :class="[
                  objectiveToneClass(obj),
                  { 'map-obj--fallen': obj.destroyedTimeS !== null && obj.destroyedTimeS <= currentTimeS },
                ]"
              />
            </template>
            <rect
              v-else
              :x="obj.xNorm * 440 - objectiveSize(obj.kind) / 2"
              :y="obj.yNorm * 440 - objectiveSize(obj.kind) / 2"
              :width="objectiveSize(obj.kind)"
              :height="objectiveSize(obj.kind)"
              :transform="`rotate(45 ${obj.xNorm * 440} ${obj.yNorm * 440})`"
              class="map-obj"
              :class="[
                objectiveToneClass(obj),
                { 'map-obj--fallen': obj.destroyedTimeS !== null && obj.destroyedTimeS <= currentTimeS },
              ]"
            />
          </template>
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
        <button
          v-for="tok in liveHeroTokens"
          :key="tok.accountId"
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
          :style="{ left: `${tok.xPct}%`, top: `${tok.yPct}%` }"
          :title="`${tok.heroName}${tok.alive ? '' : ' (в таверне)'}`"
          :aria-label="tok.heroName"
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

      <div v-else class="replay-map-tokens">
        <button
          v-for="item in recentKills"
          :key="`fb-${item.event.id}`"
          type="button"
          class="map-token map-token--dead"
          :class="item.event.team === 0 ? 'map-token--sapphire' : 'map-token--amber'"
          :style="{ left: `${(item.event.xNorm ?? 0.5) * 100}%`, top: `${(item.event.yNorm ?? 0.5) * 100}%` }"
          :title="`${formatDuration(item.event.timeS)}: ${item.event.label}`"
          :aria-label="item.event.label"
          @click="item.event.targetAccountId && emit('selectPlayer', item.event.targetAccountId)"
        >
          <img
            v-if="item.target?.hero.smallImage || item.target?.hero.cardImage"
            :src="item.target?.hero.smallImage || item.target?.hero.cardImage"
            alt=""
            aria-hidden="true"
            width="24"
            height="24"
          >
        </button>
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
  background: var(--color-bg-inset);
  border: 1px solid var(--color-border-default);
  border-radius: var(--radius-sm);
  overflow: hidden;

  &__bg {
    position: absolute;
    inset: 6px;
    width: calc(100% - 12px);
    height: calc(100% - 12px);
    border-radius: 50%;
    object-fit: contain;
    opacity: 0.9;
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
  stroke-width: 3.5;
  stroke-linecap: round;
  stroke-linejoin: round;
  opacity: 0.78;
}

.map-base-arc {
  stroke: var(--color-text-primary);
  stroke-width: 6.5;
  stroke-linecap: butt;
  opacity: 0.85;
}

.map-obj {
  stroke: var(--color-bg-canvas);
  stroke-width: 1.6;
  transition: opacity var(--transition-base);

  &--team0,
  &--lane-yellow {
    fill: var(--color-weapon);
    stroke: var(--color-weapon);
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
    stroke: var(--color-bg-canvas);
    stroke-width: 1.4;
  }

  &--walker {
    fill: var(--color-bg-canvas);
    stroke-width: 2.8;
  }

  &--shrine {
    fill: var(--color-bg-canvas);
    stroke: var(--color-text-primary);
    stroke-width: 2;
  }

  &--core {
    fill: var(--color-text-primary);
    stroke: var(--color-bg-canvas);
    stroke-width: 1.8;
  }

  &--core-team0 {
    stroke: var(--color-team-amber);
  }

  &--core-team1 {
    stroke: var(--color-team-sapphire);
  }

  &--fallen {
    fill: var(--color-bg-canvas);
    stroke: var(--color-border-strong);
    opacity: 0.32;
  }
}

.map-kill-ping {
  fill: var(--color-status-danger-soft);
  stroke: var(--color-status-danger);
  stroke-width: 1.8;
}

.replay-map-tokens {
  position: absolute;
  inset: 0;
}

.map-token {
  position: absolute;
  width: 28px;
  height: 28px;
  padding: 0;
  border-radius: 50%;
  overflow: hidden;
  border: 2px solid var(--color-border-strong);
  background: var(--color-bg-canvas);
  transform: translate(-50%, -50%);
  transition:
    left 180ms linear,
    top 180ms linear,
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
    transform: translate(-50%, -50%) scale(1.22);
  }
}

.replay-map-note {
  font-size: var(--text-2xs);
  color: var(--color-text-muted);
}
</style>
