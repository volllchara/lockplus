<script setup lang="ts">
import type {
  PlayerPerformanceRating,
  PlayerRatingPillarKey,
} from '~~/shared/types/deadlock'
import {
  formatPillarLabel,
  formatRoleLabel,
  gradeToBadgeTone,
} from '~/utils/formatters'

const props = withDefaults(
  defineProps<{
    heroName: string
    rating: PlayerPerformanceRating
    size?: 'sm' | 'md'
    align?: 'left' | 'right'
  }>(),
  {
    size: 'md',
    align: 'right',
  },
)

const PILLAR_ORDER: PlayerRatingPillarKey[] = [
  'laning',
  'economy',
  'combat',
  'utility',
  'objectives',
  'survival',
]

const pillars = computed(() =>
  PILLAR_ORDER
    .filter(key => props.rating.pillars[key] !== null)
    .map(key => ({
      key,
      label: formatPillarLabel(key),
      score: props.rating.pillars[key]!,
    })),
)

const { t } = useI18n()

const gradeTone = computed(() => gradeToBadgeTone(props.rating.grade))

const signedDelta = computed(() => `${props.rating.teamMedianDelta >= 0
  ? '+'
  : ''}${props.rating.teamMedianDelta}`)
</script>

<template>
  <UiPopover
    :label="t('rating.popoverAria', { hero: heroName, grade: rating.grade, score: rating.score })"
    trigger-variant="auto"
    :align="align"
    wide
  >
    <template #trigger>
      <UiBadge
        class="rating-grade-badge"
        :class="`rating-grade-badge--${size}`"
        variant="stamp"
        :tone="gradeTone"
        :size="size"
      >
        <span class="rating-grade-badge__text">{{ rating.grade }}</span>
      </UiBadge>
    </template>

    <div class="rating-popover">
      <header class="rating-popover__head">
        <strong>{{ heroName }}</strong>
        <span>
          {{ t('rating.deltaFromMedian', { role: formatRoleLabel(rating.roleProfile), delta: signedDelta }) }}
        </span>
      </header>

      <ul class="rating-popover__pillars">
        <li
          v-for="p in pillars"
          :key="p.key"
          class="rating-popover__pillar"
        >
          <span>{{ p.label }}</span>
          <strong>{{ p.score }}</strong>
        </li>
      </ul>

      <div
        v-if="rating.ruinReasons.length > 0"
        class="rating-popover__ruin"
      >
        <p class="rating-popover__ruin-title">
          {{ t('rating.keyDeficits') }}
        </p>
        <ul class="rating-popover__ruin-list">
          <li v-for="reason in rating.ruinReasons" :key="reason">
            {{ reason }}
          </li>
        </ul>
      </div>

      <ul
        v-else-if="rating.factors.length > 0"
        class="rating-popover__factors"
      >
        <li
          v-for="factor in rating.factors.slice(0, 4)"
          :key="`${factor.pillar}-${factor.label}`"
          class="rating-popover__factor"
          :class="factor.direction === 'positive' ? 'rating-popover__factor--pos' : 'rating-popover__factor--neg'"
        >
          <span>{{ factor.label }}:</span> {{ factor.detail }}
        </li>
      </ul>
    </div>
  </UiPopover>
</template>

<style lang="scss" scoped>
.rating-grade-badge {
  padding-inline: var(--space-2xs);

  &--sm {
    min-width: 34px;
  }

  &--md {
    min-width: 38px;
  }

  &__text {
    font-family: var(--font-display);
    font-size: var(--text-xs);
    letter-spacing: 0.04em;
  }
}

.rating-popover {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  white-space: normal;

  &__head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-xs);
    padding-bottom: var(--space-2xs);
    border-bottom: 1px dashed var(--color-border-default);
    color: var(--color-text-primary);

    span {
      @include tabular-nums;

      font-size: var(--text-2xs);
      color: var(--color-text-muted);
    }
  }

  &__pillars {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-3xs) var(--space-sm);
  }

  &__pillar {
    @include tabular-nums;

    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: var(--text-2xs);

    strong {
      color: var(--color-text-primary);
    }
  }

  &__ruin {
    padding-top: var(--space-2xs);
    border-top: 1px dashed var(--color-status-danger);
    color: var(--color-danger-text);
  }

  &__ruin-title {
    font-weight: 600;
    margin-bottom: var(--space-3xs);
  }

  &__ruin-list {
    display: flex;
    flex-direction: column;
    gap: var(--space-3xs);
    padding-left: var(--space-md);
    list-style: disc;
  }

  &__factors {
    display: flex;
    flex-direction: column;
    gap: var(--space-3xs);
    padding-top: var(--space-2xs);
    border-top: 1px dashed var(--color-border-default);
    font-size: var(--text-2xs);
  }

  &__factor--pos span {
    color: var(--color-good-text);
    font-weight: 600;
  }

  &__factor--neg span {
    color: var(--color-danger-text);
    font-weight: 600;
  }
}
</style>
