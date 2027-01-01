<script setup lang="ts">
import type { ResolvedBadgeInfo } from '~~/shared/types/deadlock'
import { getLocalRankImageUrl } from '~~/shared/utils/local-assets'

const props = withDefaults(
  defineProps<{
    rank: ResolvedBadgeInfo | null | undefined
    size?: 'xs' | 'sm' | 'md' | 'lg'
    variant?: 'inline' | 'tag' | 'seal'
    eyebrow?: string
    sub?: string
    labelSuffix?: string
    unrankedLabel?: string
    title?: string
  }>(),
  {
    size: 'sm',
    variant: 'inline',
    eyebrow: undefined,
    sub: undefined,
    labelSuffix: undefined,
    unrankedLabel: undefined,
    title: undefined,
  },
)

const { t } = useI18n()

const isUnranked = computed(() => !props.rank || props.rank.tier === 0)

const displayLabel = computed(() => {
  if (!props.rank || props.rank.tier === 0)
    return props.unrankedLabel ?? t('ui.unranked')
  return props.labelSuffix
    ? `${props.rank.label}${props.labelSuffix}`
    : props.rank.label
})

const imageUrl = computed(() => {
  if (!props.rank)
    return null
  return props.rank.imageUrl || getLocalRankImageUrl(props.rank.badge)
})

const imgPx = computed(() => {
  if (props.size === 'xs')
    return 14
  if (props.size === 'sm')
    return 18
  if (props.size === 'md')
    return 22
  return 36
})

const resolvedTitle = computed(() => {
  if (props.title)
    return props.title
  return props.sub
    ? `${displayLabel.value} (${props.sub})`
    : displayLabel.value
})
</script>

<template>
  <span
    v-if="rank"
    class="rank-badge"
    :class="[
      `rank-badge--${variant}`,
      `rank-badge--${size}`,
      { 'rank-badge--unranked': isUnranked },
    ]"
    :title="resolvedTitle"
  >
    <span class="rank-badge__well">
      <img
        v-if="imageUrl"
        class="rank-badge__img"
        :src="imageUrl"
        alt=""
        aria-hidden="true"
        :width="imgPx"
        :height="imgPx"
        loading="lazy"
        decoding="async"
      >
      <span v-else class="rank-badge__fallback" aria-hidden="true">?</span>
    </span>

    <span class="rank-badge__copy">
      <span v-if="eyebrow" class="rank-badge__eyebrow">{{ eyebrow }}</span>
      <span class="rank-badge__label">{{ displayLabel }}</span>
      <span v-if="sub" class="rank-badge__sub" :title="sub">{{ sub }}</span>
    </span>
  </span>
</template>

<style lang="scss" scoped>
.rank-badge {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2xs);
  min-width: 0;
  color: var(--color-text-primary);

  &__well {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    aspect-ratio: 1;
    background: var(--color-art-well);
    border: 1px solid var(--color-border-ink);
    border-radius: var(--radius-xs);
    overflow: hidden;
  }

  &__img {
    display: block;
    object-fit: contain;
  }

  &__fallback {
    font-family: var(--font-mono);
    font-size: var(--text-2xs);
    font-weight: 600;
    color: var(--color-text-muted);
    line-height: 1;
  }

  &__copy {
    display: flex;
    flex-direction: column;
    gap: 1px;
    min-width: 0;
  }

  &__eyebrow {
    @include eyebrow-label;

    line-height: 1.1;
  }

  &__label {
    font-weight: 600;
    line-height: 1.2;
    color: var(--color-text-primary);

    @include truncate;
  }

  &__sub {
    font-family: var(--font-mono);
    font-size: var(--text-2xs);
    line-height: 1.2;
    color: var(--color-text-muted);

    @include truncate;
  }

  // Sizes
  &--xs {
    .rank-badge__well {
      width: 18px;
      height: 18px;
    }

    .rank-badge__label {
      font-size: var(--text-2xs);
      color: var(--color-text-secondary);
    }
  }

  &--sm {
    gap: var(--space-2xs);

    .rank-badge__well {
      width: 22px;
      height: 22px;
    }

    .rank-badge__label {
      font-size: var(--text-xs);
    }
  }

  &--md {
    gap: var(--space-xs);

    .rank-badge__well {
      width: 28px;
      height: 28px;
    }

    .rank-badge__label {
      font-size: var(--text-xs);
    }
  }

  &--lg {
    gap: var(--space-sm);

    .rank-badge__well {
      width: 44px;
      height: 44px;
      border: var(--border-ink-thin);
    }

    .rank-badge__label {
      font-family: var(--font-display);
      font-size: var(--text-lg);
      font-weight: 700;
      letter-spacing: 0.015em;
      line-height: 1.1;
    }
  }

  // Variants
  &--tag {
    padding: 2px var(--space-xs) 2px 3px;
    background: var(--color-bg-elevated);
    border: 1px solid var(--color-border-default);
    border-radius: var(--radius-xs);
  }

  &--seal {
    padding: var(--space-2xs) var(--space-sm) var(--space-2xs) var(--space-2xs);
    background: var(--color-bg-elevated);
    border: var(--border-ink);
    border-radius: var(--radius-xs);
    box-shadow: var(--shadow-ink-xs);

    &.rank-badge--lg {
      padding: var(--space-xs) var(--space-md) var(--space-xs) var(--space-xs);
      box-shadow: var(--shadow-ink-sm);
    }
  }

  &--unranked .rank-badge__label {
    color: var(--color-text-muted);
  }
}
</style>
