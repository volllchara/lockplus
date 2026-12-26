<script setup lang="ts">
import type { DeathMapPoint } from '~~/shared/types/deadlock'
import { formatDuration } from '~/utils/formatters'

const props = defineProps<{
  deathPoints: DeathMapPoint[]
  mapImage?: string | null
}>()

const selectedIndex = ref<number | null>(props.deathPoints[0]?.index ?? null)

watch(
  () => props.deathPoints,
  (pts) => {
    selectedIndex.value = pts[0]?.index ?? null
  },
)

const selectedDeath = computed(() =>
  props.deathPoints.find(p => p.index === selectedIndex.value) ?? props.deathPoints[0] ?? null,
)

function phaseLabel(phase: 'lane' | 'mid' | 'late'): string {
  if (phase === 'lane')
    return 'Линия'
  if (phase === 'mid')
    return 'Мид'
  return 'Лейт'
}
</script>

<template>
  <div class="death-map">
    <div class="death-map__stage">
      <img
        v-if="mapImage"
        class="death-map__img"
        :src="mapImage"
        alt=""
        aria-hidden="true"
      >
      <svg
        class="death-map__svg"
        viewBox="0 0 240 240"
        role="group"
        :aria-label="`Карта смертей: ${deathPoints.length} точек`"
      >
        <g
          v-for="pt in deathPoints"
          :key="pt.index"
          class="death-map__point"
          tabindex="0"
          role="button"
          :aria-label="`Смерть #${pt.index}: ${formatDuration(pt.gameTimeS)}, ${pt.killerName}, TTK ${pt.timeToKillS}с`"
          :aria-pressed="selectedDeath?.index === pt.index"
          @click="selectedIndex = pt.index"
          @keydown.enter.prevent="selectedIndex = pt.index"
          @keydown.space.prevent="selectedIndex = pt.index"
        >
          <circle
            v-if="pt.isBurst"
            :cx="pt.xNorm * 240"
            :cy="pt.yNorm * 240"
            r="10"
            class="death-map__burst"
          />
          <circle
            v-if="selectedDeath?.index === pt.index"
            :cx="pt.xNorm * 240"
            :cy="pt.yNorm * 240"
            r="8.5"
            class="death-map__selected"
          />
          <circle
            :cx="pt.xNorm * 240"
            :cy="pt.yNorm * 240"
            r="5.5"
            class="death-map__dot"
            :class="`death-map__dot--${pt.phase}`"
          />
        </g>
      </svg>
    </div>

    <div class="death-map__legend">
      <span><i class="death-map__swatch death-map__swatch--lane" /> Линия</span>
      <span><i class="death-map__swatch death-map__swatch--mid" /> Мид</span>
      <span><i class="death-map__swatch death-map__swatch--late" /> Лейт</span>
    </div>

    <p v-if="selectedDeath" class="death-map__detail" aria-live="polite">
      <strong>#{{ selectedDeath.index }}</strong>
      <span>{{ formatDuration(selectedDeath.gameTimeS) }} ({{ phaseLabel(selectedDeath.phase) }})</span>
      <span>· {{ selectedDeath.killerName }}</span>
      <span>· TTK {{ selectedDeath.timeToKillS }}с</span>
    </p>
  </div>
</template>

<style lang="scss" scoped>
.death-map {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: var(--space-xs);
  background: var(--color-bg-inset);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-xs);

  &__stage {
    position: relative;
    width: 100%;
    aspect-ratio: 1 / 1;
  }

  &__img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: contain;
    opacity: 0.26;
    filter: invert(0.85);
    pointer-events: none;
  }

  &__svg {
    position: relative;
    width: 100%;
    height: 100%;
    display: block;
  }

  &__point {
    cursor: pointer;
    outline: none;

    &:focus-visible .death-map__dot {
      stroke: var(--color-text-primary);
      stroke-width: 2.2;
    }
  }

  &__burst {
    fill: none;
    stroke: var(--color-status-danger);
    stroke-width: 1.5;
    stroke-dasharray: 2 2;
  }

  &__selected {
    fill: none;
    stroke: var(--color-text-primary);
    stroke-width: 1.6;
  }

  &__dot {
    stroke: var(--color-bg-canvas);
    stroke-width: 1.5;

    &--lane {
      fill: var(--color-weapon);
    }

    &--mid {
      fill: var(--color-spirit);
    }

    &--late {
      fill: var(--color-status-danger);
    }
  }

  &__legend {
    display: flex;
    justify-content: space-between;
    font-size: var(--text-2xs);
    color: var(--color-text-muted);

    span {
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }
  }

  &__swatch {
    width: 7px;
    height: 7px;
    border-radius: var(--radius-xs);
    display: inline-block;

    &--lane {
      background: var(--color-weapon);
    }

    &--mid {
      background: var(--color-spirit);
    }

    &--late {
      background: var(--color-status-danger);
    }
  }

  &__detail {
    @include tabular-nums;

    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    padding-top: 6px;
    border-top: 1px solid var(--color-border-subtle);
    font-size: var(--text-2xs);
    color: var(--color-text-secondary);

    strong {
      color: var(--color-text-primary);
    }
  }
}
</style>
