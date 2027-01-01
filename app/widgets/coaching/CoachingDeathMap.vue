<script setup lang="ts">
import type { CatalogMapObjectiveMarker, DeathMapPoint, DeathZoneKind } from '~~/shared/types/deadlock'
import { formatDuration, formatNumber, formatPhaseLabel } from '~/utils/formatters'

const props = defineProps<{
  points: DeathMapPoint[]
  mapImage?: string | null
  objectives?: CatalogMapObjectiveMarker[]
}>()

const { t } = useI18n()

function zoneLabel(zone: DeathZoneKind): string {
  if (zone === 'ally_side')
    return t('coaching.deathMap.zoneAlly')
  if (zone === 'mid_zone')
    return t('coaching.deathMap.zoneMid')
  return t('coaching.deathMap.zoneEnemy')
}

const selectedIndex = ref<number | null>(props.points[0]?.index ?? null)

watch(
  () => props.points,
  (pts) => {
    selectedIndex.value = pts[0]?.index ?? null
  },
)

const selectedDeath = computed(() =>
  props.points.find(p => p.index === selectedIndex.value) ?? props.points[0] ?? null,
)

const hasAnyMidBossDeath = computed(() =>
  props.points.some(p => p.beforeEnemyMidBoss),
)

const hasAnyBurstDeath = computed(() =>
  props.points.some(p => p.isBurst),
)

const selectedDetailPrimaryTitle = computed(() => {
  const d = selectedDeath.value
  if (!d)
    return ''
  const parts = [`#${d.index} ${formatDuration(d.gameTimeS)} (${formatPhaseLabel(d.phase)})`]
  if (d.timeToKillS > 0)
    parts.push(t('coaching.deathMap.ttkPart', { seconds: d.timeToKillS }))
  if (d.isBurst)
    parts.push(t('coaching.deathMap.burstPart'))
  return parts.join(' ')
})

const selectedDetailSecondaryTitle = computed(() => {
  const d = selectedDeath.value
  if (!d)
    return ''
  return d.zone
    ? `${d.killerName} · ${zoneLabel(d.zone)}`
    : d.killerName
})

function pointAriaLabel(pt: DeathMapPoint): string {
  const parts = [
    t('coaching.deathMap.ariaDeath', {
      index: pt.index,
      time: formatDuration(pt.gameTimeS),
    }),
    pt.killerName,
  ]
  if (pt.timeToKillS > 0)
    parts.push(t('coaching.deathMap.ariaTtk', { seconds: pt.timeToKillS }))
  if (pt.isBurst)
    parts.push(t('coaching.deathMap.ariaBurst'))
  if (pt.beforeEnemyMidBoss)
    parts.push(t('coaching.deathMap.ariaBeforeMidBoss'))
  return parts.join(', ')
}
</script>

<template>
  <div class="coaching-death-map">
    <div class="coaching-death-map__stage">
      <img
        v-if="mapImage"
        class="coaching-death-map__img"
        :src="mapImage"
        alt=""
        aria-hidden="true"
        width="240"
        height="240"
        loading="lazy"
        decoding="async"
      >
      <svg
        class="coaching-death-map__svg"
        viewBox="0 0 240 240"
        role="group"
        :aria-label="t('coaching.deathMap.mapAria', { count: formatNumber(points.length) }, points.length)"
      >
        <g v-if="objectives && objectives.length > 0" aria-hidden="true">
          <rect
            v-for="obj in objectives"
            :key="obj.key"
            :x="obj.xNorm * 240 - (obj.kind === 'core' ? 4 : 2.5)"
            :y="obj.yNorm * 240 - (obj.kind === 'core' ? 4 : 2.5)"
            :width="obj.kind === 'core' ? 8 : 5"
            :height="obj.kind === 'core' ? 8 : 5"
            rx="1"
            class="coaching-death-map__obj"
            :class="`coaching-death-map__obj--team${obj.team}`"
          />
        </g>
        <g
          v-for="pt in points"
          :key="pt.index"
          class="coaching-death-map__point"
          tabindex="0"
          role="button"
          :aria-label="pointAriaLabel(pt)"
          :aria-pressed="selectedDeath?.index === pt.index"
          @mouseenter="selectedIndex = pt.index"
          @focus="selectedIndex = pt.index"
          @click="selectedIndex = pt.index"
          @keydown.enter.prevent="selectedIndex = pt.index"
          @keydown.space.prevent="selectedIndex = pt.index"
        >
          <circle
            :cx="pt.xNorm * 240"
            :cy="pt.yNorm * 240"
            r="12"
            fill="transparent"
          />
          <circle
            v-if="pt.isBurst"
            :cx="pt.xNorm * 240"
            :cy="pt.yNorm * 240"
            r="10"
            class="coaching-death-map__burst"
          />
          <circle
            v-if="selectedDeath?.index === pt.index"
            :cx="pt.xNorm * 240"
            :cy="pt.yNorm * 240"
            r="8.5"
            class="coaching-death-map__selected"
          />
          <circle
            :cx="pt.xNorm * 240"
            :cy="pt.yNorm * 240"
            r="5.5"
            class="coaching-death-map__dot"
            :class="`coaching-death-map__dot--${pt.phase}`"
          />
        </g>
      </svg>
    </div>

    <div class="coaching-death-map__legend">
      <span><span class="coaching-death-map__swatch coaching-death-map__swatch--lane" aria-hidden="true" /> {{ t('phases.lane') }}</span>
      <span><span class="coaching-death-map__swatch coaching-death-map__swatch--mid" aria-hidden="true" /> {{ t('phases.mid') }}</span>
      <span><span class="coaching-death-map__swatch coaching-death-map__swatch--late" aria-hidden="true" /> {{ t('phases.late') }}</span>
      <span v-if="hasAnyBurstDeath"><span class="coaching-death-map__swatch coaching-death-map__swatch--burst" aria-hidden="true" /> {{ t('coaching.deathMap.legendBurst') }}</span>
    </div>

    <div v-if="selectedDeath" class="coaching-death-map__detail" aria-live="polite">
      <p class="coaching-death-map__detail-row" :title="selectedDetailPrimaryTitle">
        <strong>#{{ selectedDeath.index }}</strong>
        <span>{{ formatDuration(selectedDeath.gameTimeS) }} ({{ formatPhaseLabel(selectedDeath.phase) }})</span>
        <span v-if="selectedDeath.timeToKillS > 0">{{ t('coaching.deathMap.ttkPart', { seconds: selectedDeath.timeToKillS }) }}</span>
        <span v-if="selectedDeath.isBurst" class="coaching-death-map__burst-tag">{{ t('coaching.deathMap.burstPart') }}</span>
      </p>
      <p
        class="coaching-death-map__detail-row"
        :title="selectedDetailSecondaryTitle"
      >
        <span>{{ selectedDeath.killerName }}</span>
        <span v-if="selectedDeath.zone">· {{ zoneLabel(selectedDeath.zone) }}</span>
      </p>
      <p
        v-if="hasAnyMidBossDeath"
        class="coaching-death-map__detail-row coaching-death-map__midboss"
        :title="selectedDeath.beforeEnemyMidBoss ? t('coaching.deathMap.beforeMidBossBadge') : undefined"
      >
        {{ selectedDeath.beforeEnemyMidBoss ? t('coaching.deathMap.beforeMidBossBadge') : '' }}
      </p>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.coaching-death-map {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  padding: var(--space-xs);
  background: var(--color-bg-elevated);
  border: var(--border-ink);
  border-radius: var(--radius-xs);
  box-shadow: var(--shadow-ink-xs);

  &__stage {
    position: relative;
    width: 100%;
    aspect-ratio: 1 / 1;
    background: var(--color-art-well);
    border: var(--border-ink-thin);
    border-radius: var(--radius-xs);
    overflow: hidden;
  }

  &__img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: contain;
    opacity: 0.85;
    pointer-events: none;
  }

  &__svg {
    position: relative;
    width: 100%;
    height: 100%;
    display: block;
  }

  &__obj {
    opacity: 0.55;
    stroke: var(--color-art-well);
    stroke-width: 0.8;

    &--team0 {
      fill: var(--color-team-amber);
    }

    &--team1 {
      fill: var(--color-team-sapphire-text);
    }
  }

  &__midboss {
    color: var(--color-danger-text);
    font-weight: 600;
  }

  &__point {
    cursor: pointer;
    outline: none;

    &:focus-visible {
      outline: 2px solid var(--color-border-brass);
      outline-offset: 2px;
    }

    &:hover .coaching-death-map__dot,
    &:focus-visible .coaching-death-map__dot {
      stroke: var(--color-art-well-fg);
      stroke-width: 2.2;
    }
  }

  &__burst {
    fill: none;
    stroke: var(--color-danger-text);
    stroke-width: 1.6;
    stroke-dasharray: 2 2;
  }

  &__selected {
    fill: none;
    stroke: var(--color-art-well-fg);
    stroke-width: 1.8;
  }

  &__dot {
    stroke: var(--color-art-well);
    stroke-width: 1.5;
    transition: stroke var(--transition-fast);

    &--lane {
      fill: var(--color-weapon);
    }

    &--mid {
      fill: var(--color-spirit-light);
    }

    &--late {
      fill: var(--color-status-danger);
    }
  }

  &__legend {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: var(--space-2xs) var(--space-xs);
    font-size: var(--text-2xs);
    color: var(--color-text-muted);

    > span {
      display: inline-flex;
      align-items: center;
      gap: var(--space-2xs);
    }
  }

  &__swatch {
    width: 7px;
    height: 7px;
    border: 1px solid var(--color-border-ink);
    border-radius: var(--radius-xs);
    display: inline-block;

    &--lane {
      background: var(--color-weapon);
    }

    &--mid {
      background: var(--color-spirit-light);
    }

    &--late {
      background: var(--color-status-danger);
    }

    &--burst {
      width: 9px;
      height: 9px;
      border-radius: 50%;
      border: 1.5px dashed var(--color-danger-text);
      background: transparent;
    }
  }

  &__burst-tag {
    color: var(--color-danger-text);
    font-weight: 600;
  }

  &__detail {
    @include tabular-nums;
    @include dashed-tear-line(top);

    display: flex;
    flex-direction: column;
    gap: var(--space-3xs);
    padding-top: var(--space-xs);
    font-size: var(--text-2xs);
    line-height: 1.4;
    color: var(--color-text-secondary);

    strong {
      color: var(--color-text-primary);
    }
  }

  &__detail-row {
    @include truncate;

    display: block;
    min-height: 1.4em;

    > strong + span,
    > span + span {
      margin-left: var(--space-2xs);
    }
  }
}
</style>
