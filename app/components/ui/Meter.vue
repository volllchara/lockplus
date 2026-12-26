<script setup lang="ts">
export interface MeterSegment {
  key: string
  pct: number
  tone: 'weapon' | 'vitality' | 'spirit' | 'soul' | 'danger' | 'sapphire' | 'muted'
}

export interface MeterMarker {
  pct: number
  label?: string
  accent?: boolean
}

const props = withDefaults(
  defineProps<{
    value?: number
    tone?: MeterSegment['tone']
    segments?: MeterSegment[]
    markers?: MeterMarker[]
    height?: 'xs' | 'sm' | 'md'
    ariaLabel?: string
  }>(),
  {
    value: 0,
    tone: 'weapon',
    segments: undefined,
    markers: () => [],
    height: 'sm',
    ariaLabel: undefined,
  },
)

const resolvedSegments = computed<MeterSegment[]>(() => {
  if (props.segments && props.segments.length > 0)
    return props.segments
  const clamped = Math.min(100, Math.max(0, props.value))
  return [
    { key: 'value', pct: clamped, tone: props.tone },
  ]
})
</script>

<template>
  <div
    class="ui-meter"
    :class="`ui-meter--${height}`"
    :role="ariaLabel ? 'img' : undefined"
    :aria-label="ariaLabel"
    :aria-hidden="ariaLabel ? undefined : 'true'"
  >
    <span
      v-for="seg in resolvedSegments"
      :key="seg.key"
      class="ui-meter__seg"
      :class="`ui-meter__seg--${seg.tone}`"
      :style="{ width: `${Math.min(100, Math.max(0, seg.pct))}%` }"
    />
    <span
      v-for="(marker, idx) in markers"
      :key="idx"
      class="ui-meter__marker"
      :class="{ 'ui-meter__marker--accent': marker.accent }"
      :style="{ left: `${marker.pct}%` }"
      :title="marker.label"
    />
  </div>
</template>

<style lang="scss" scoped>
.ui-meter {
  position: relative;
  display: flex;
  width: 100%;
  overflow: hidden;
  border-radius: var(--radius-xs);
  background: var(--color-bg-inset);
  border: 1px solid var(--color-border-subtle);

  &--xs {
    height: 5px;
  }

  &--sm {
    height: 7px;
  }

  &--md {
    height: 10px;
  }

  &__seg {
    display: block;
    height: 100%;
    transition: width var(--transition-base);

    &--weapon {
      background: var(--color-weapon);
    }

    &--vitality {
      background: var(--color-vitality);
    }

    &--spirit {
      background: var(--color-spirit);
    }

    &--soul {
      background: var(--color-soul);
    }

    &--danger {
      background: var(--color-status-danger);
    }

    &--sapphire {
      background: var(--color-team-sapphire-bright);
    }

    &--muted {
      background: var(--color-text-muted);
    }
  }

  &__marker {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 1px;
    background: var(--color-border-strong);

    &--accent {
      width: 2px;
      background: var(--color-soul);
    }
  }
}
</style>
