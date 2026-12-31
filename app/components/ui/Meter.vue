<script setup lang="ts">
export interface MeterSegment {
  key: string
  pct: number
  tone: 'weapon' | 'vitality' | 'spirit' | 'soul' | 'danger' | 'sapphire' | 'muted'
}

export interface MeterMarker {
  pct: number
  accent?: boolean
}

const props = withDefaults(
  defineProps<{
    value?: number
    tone?: MeterSegment['tone']
    segments?: MeterSegment[]
    markers?: MeterMarker[]
    height?: 'xs' | 'sm' | 'md'
    striped?: boolean
    ariaLabel?: string
  }>(),
  {
    value: 0,
    tone: 'weapon',
    segments: undefined,
    markers: () => [],
    height: 'sm',
    striped: false,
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
    :class="[`ui-meter--${height}`, { 'ui-meter--striped': striped }]"
    :role="ariaLabel ? 'img' : undefined"
    :aria-label="ariaLabel"
    :aria-hidden="ariaLabel ? undefined : 'true'"
  >
    <div class="ui-meter__track">
      <span
        v-for="seg in resolvedSegments"
        :key="seg.key"
        class="ui-meter__seg"
        :class="`ui-meter__seg--${seg.tone}`"
        :style="{ width: `${Math.min(100, Math.max(0, seg.pct))}%` }"
      />
    </div>
    <span
      v-for="(marker, idx) in markers"
      :key="idx"
      class="ui-meter__marker"
      :class="{ 'ui-meter__marker--accent': marker.accent }"
      :style="{ left: `${Math.min(100, Math.max(0, marker.pct))}%` }"
    />
  </div>
</template>

<style lang="scss" scoped>
.ui-meter {
  position: relative;
  width: 100%;
  border-radius: var(--radius-xs);
  background: var(--color-bg-inset);
  border: var(--border-ink-thin);

  &--xs {
    height: 7px;
  }

  &--sm {
    height: 9px;
  }

  &--md {
    height: 12px;
  }

  &__track {
    display: flex;
    width: 100%;
    height: 100%;
    overflow: hidden;
    border-radius: var(--radius-xs);
  }

  &__seg {
    display: block;
    height: 100%;
    transition: width var(--transition-base);

    &--weapon {
      background-color: var(--color-weapon);
    }

    &--vitality {
      background-color: var(--color-vitality);
    }

    &--spirit {
      background-color: var(--color-spirit);
    }

    &--soul {
      background-color: var(--color-soul);
    }

    &--danger {
      background-color: var(--color-status-danger);
    }

    &--sapphire {
      background-color: var(--color-team-sapphire);
    }

    &--muted {
      background-color: var(--color-text-muted);
    }
  }

  &--striped .ui-meter__seg {
    background-image: repeating-linear-gradient(
      -45deg,
      transparent 0,
      transparent 3px,
      var(--color-scrim-stripe) 3px,
      var(--color-scrim-stripe) 5px
    );
  }

  &__marker {
    position: absolute;
    top: -3px;
    bottom: -3px;
    width: 2px;
    background: var(--color-border-strong);
    border-radius: var(--radius-xs);
    pointer-events: none;

    &--accent {
      width: 3px;
      background: var(--color-border-brass);
      box-shadow: var(--shadow-meter-ring);
    }
  }
}
</style>
