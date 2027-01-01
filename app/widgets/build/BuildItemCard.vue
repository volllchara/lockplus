<script setup lang="ts">
import type { ItemSummary, RecommendationStatus, SlotRole } from '~~/shared/types/deadlock'
import { ArrowUpRight, Info } from '@lucide/vue'
import { formatDuration, formatSlotLabel, formatSoulsExact } from '~/utils/formatters'

const props = withDefaults(
  defineProps<{
    item: ItemSummary
    headingTag?: 'h4' | 'h5'
    status?: RecommendationStatus
    role?: SlotRole
    pickRatePct?: number | null
    winRate?: number | null
    flowWinRateDelta?: number | null
    wpaLow?: number | null
    matchupWinRate?: number | null
    timeS?: number | null
    timeLabel?: string
    upgradesFrom?: string[]
    note?: string
    isCorrupted?: boolean
  }>(),
  {
    headingTag: 'h4',
    status: undefined,
    role: undefined,
    pickRatePct: null,
    winRate: null,
    flowWinRateDelta: null,
    wpaLow: null,
    matchupWinRate: null,
    timeS: null,
    timeLabel: '',
    upgradesFrom: () => [],
    note: '',
    isCorrupted: false,
  },
)

const { t } = useI18n()

const tierRoman = computed(() => {
  const map: Record<number, string> = {
    1: 'I',
    2: 'II',
    3: 'III',
    4: 'IV',
    5: 'V',
  }
  return map[props.item.tier] ?? String(props.item.tier)
})

const statusMeta = computed(() => {
  if (!props.status)
    return null
  if (props.status === 'keep') {
    return {
      label: t('build.itemCard.statusKeep'),
      tone: 'good' as const,
      variant: 'tag' as const,
    }
  }
  if (props.status === 'replace') {
    return {
      label: t('build.itemCard.statusReplace'),
      tone: 'danger' as const,
      variant: 'stamp' as const,
    }
  }
  return {
    label: t('build.itemCard.statusMissing'),
    tone: 'danger' as const,
    variant: 'stamp' as const,
  }
})

const roleMeta = computed(() => {
  if (!props.role || props.role === 'core')
    return null
  if (props.role === 'counter') {
    return {
      label: t('build.itemCard.roleCounter'),
    }
  }
  return {
    label: t('build.itemCard.roleSpike'),
  }
})

const formattedPickRate = computed(() => {
  if (props.pickRatePct === null || props.pickRatePct === undefined)
    return null
  if (props.pickRatePct > 0 && props.pickRatePct < 1)
    return props.pickRatePct.toFixed(1)
  return String(Math.round(props.pickRatePct))
})
</script>

<template>
  <article
    class="build-item-card"
    :class="[
      `build-item-card--${item.slotType}`,
      status ? `build-item-card--status-${status}` : null,
    ]"
  >
    <!-- Curiosity Shop Colored Category Hood -->
    <header class="build-item-card__hood">
      <span class="build-item-card__hood-cat">
        <CategoryIcon :name="item.slotType" :size="13" on-hood />
        <span>{{ formatSlotLabel(item.slotType) }}</span>
      </span>

      <span class="build-item-card__hood-right">
        <span v-if="isCorrupted" class="build-item-card__hood-chip" :title="t('build.itemCard.corruptedTitle')">{{ t('build.itemCard.corruptedShort') }}</span>
        <span v-if="item.isActive" class="build-item-card__hood-chip" :title="t('build.itemCard.activeTitle')">{{ t('build.itemCard.activeShort') }}</span>
        <span v-if="roleMeta" class="build-item-card__hood-chip">{{ roleMeta.label }}</span>
        <span class="build-item-card__hood-tier">
          <span aria-hidden="true">{{ t('build.itemCard.tierBadge', { roman: tierRoman }) }}</span>
          <span class="sr-only">{{ t('build.itemCard.tierSr', { tier: item.tier }) }}</span>
        </span>
      </span>
    </header>

    <!-- Main Artifact Field: Dark Art Well + Calm Monochrome Copy -->
    <div class="build-item-card__main">
      <div class="build-item-card__art-wrap">
        <img
          v-if="item.shopImage || item.image"
          class="build-item-card__art"
          :src="item.shopImage || item.image"
          alt=""
          aria-hidden="true"
          width="48"
          height="48"
          loading="lazy"
          decoding="async"
        >
        <span v-else class="build-item-card__art-fallback" aria-hidden="true">
          <CategoryIcon :name="item.slotType" :size="20" on-hood />
        </span>
      </div>

      <div class="build-item-card__body">
        <div class="build-item-card__top">
          <component :is="headingTag" class="build-item-card__name">
            {{ item.name }}
          </component>

          <UiPopover
            v-if="item.summary"
            class="build-item-card__info"
            :label="t('build.itemCard.infoAria', { name: item.name })"
            size="sm"
          >
            <template #trigger>
              <Info :size="13" :stroke-width="2" aria-hidden="true" />
            </template>
            <p class="build-item-card__pop-title">
              {{ item.name }}
            </p>
            <p class="build-item-card__pop-text">
              {{ item.summary }}
            </p>
          </UiPopover>
        </div>

        <p v-if="upgradesFrom && upgradesFrom.length > 0" class="build-item-card__upgrade">
          <ArrowUpRight :size="12" :stroke-width="2" aria-hidden="true" />
          {{ t('build.itemCard.upgradesFrom', { items: upgradesFrom.join(' + ') }) }}
        </p>

        <p v-if="note" class="build-item-card__note">
          {{ note }}
        </p>
      </div>
    </div>

    <!-- Perforated Price & Verdict Stub -->
    <footer class="build-item-card__stub">
      <dl class="build-item-card__meta">
        <div class="build-item-card__meta-pair">
          <dt class="sr-only">
            {{ t('build.itemCard.costSr') }}
          </dt>
          <dd class="build-item-card__cost">
            <SoulIcon :size="11" />
            {{ formatSoulsExact(item.cost) }}
          </dd>
        </div>

        <div
          v-if="wpaLow !== null && wpaLow !== undefined && Math.abs(wpaLow) >= 0.2"
          class="build-item-card__meta-pair"
        >
          <dt class="sr-only">
            {{ t('build.itemCard.wpaSr') }}
          </dt>
          <dd
            class="build-item-card__wr"
            :class="wpaLow > 0
              ? 'build-item-card__wr--pos'
              : status === 'replace'
                ? 'build-item-card__wr--neg'
                : null"
          >
            {{ wpaLow > 0 ? '+' : '' }}{{ wpaLow.toFixed(1) }}% WPA
          </dd>
        </div>
        <div
          v-else-if="flowWinRateDelta !== null && flowWinRateDelta !== undefined && Math.abs(flowWinRateDelta) >= 0.2"
          class="build-item-card__meta-pair"
        >
          <dt class="sr-only">
            {{ t('build.itemCard.wrDeltaSr') }}
          </dt>
          <dd
            class="build-item-card__wr"
            :class="flowWinRateDelta > 0
              ? 'build-item-card__wr--pos'
              : status === 'replace'
                ? 'build-item-card__wr--neg'
                : null"
          >
            {{ flowWinRateDelta > 0 ? '+' : '' }}{{ flowWinRateDelta.toFixed(1) }}% WR
          </dd>
        </div>
        <div v-else-if="matchupWinRate !== null && matchupWinRate !== undefined" class="build-item-card__meta-pair">
          <dt class="sr-only">
            {{ t('build.itemCard.matchupWrSr') }}
          </dt>
          <dd class="build-item-card__wr build-item-card__wr--pos">
            {{ t('build.itemCard.matchupWrText', { wr: matchupWinRate.toFixed(1) }) }}
          </dd>
        </div>
        <div v-else-if="winRate !== null && winRate !== undefined" class="build-item-card__meta-pair">
          <dt class="sr-only">
            {{ t('build.itemCard.avgWrSr') }}
          </dt>
          <dd class="build-item-card__wr">
            {{ winRate.toFixed(1) }}% WR
          </dd>
        </div>

        <div v-if="formattedPickRate !== null" class="build-item-card__meta-pair">
          <dt class="sr-only">
            {{ t('build.itemCard.pickRateSr') }}
          </dt>
          <dd class="build-item-card__muted">
            {{ t('build.itemCard.pickRateText', { pct: formattedPickRate }) }}
          </dd>
        </div>

        <div v-if="timeS !== null && timeS !== undefined" class="build-item-card__meta-pair">
          <dt class="sr-only">
            {{ timeLabel || t('build.itemCard.buyTimeSr') }}
          </dt>
          <dd class="build-item-card__muted">
            <time :datetime="`PT${Math.round(timeS)}S`">
              {{ timeLabel ? `${timeLabel} ` : '' }}{{ formatDuration(timeS) }}
            </time>
          </dd>
        </div>
      </dl>

      <UiBadge
        v-if="statusMeta"
        :variant="statusMeta.variant"
        :tone="statusMeta.tone"
        size="sm"
      >
        {{ statusMeta.label }}
      </UiBadge>
    </footer>
  </article>
</template>

<style lang="scss" scoped>
.build-item-card {
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100%;
  background: var(--color-bg-elevated);
  border: 1.5px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  overflow: hidden;

  &--weapon .build-item-card__hood {
    background: var(--color-weapon);
    color: var(--hood-weapon-fg);
  }

  &--vitality .build-item-card__hood {
    background: var(--color-vitality);
    color: var(--hood-vitality-fg);
  }

  &--spirit .build-item-card__hood {
    background: var(--color-spirit);
    color: var(--hood-spirit-fg);
  }

  &--status-replace {
    border-color: var(--color-status-danger);
  }

  &__hood {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-xs);
    padding: 3px var(--space-xs);
    border-bottom: var(--border-ink-thin);
    font-family: var(--font-mono);
    font-size: var(--text-2xs);
    font-weight: 600;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  &__hood-cat {
    display: inline-flex;
    align-items: center;
    gap: var(--space-3xs);
    min-width: 0;
  }

  &__hood-right {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2xs);
    flex-shrink: 0;
  }

  &__hood-chip {
    padding: 0 5px;
    border-radius: var(--radius-xs);
    background: var(--color-art-well);
    color: var(--color-art-well-fg);
    font-size: var(--text-2xs);
    line-height: 1.3;
  }

  &__hood-tier {
    font-weight: 700;
    letter-spacing: 0.06em;
  }

  &__main {
    display: grid;
    grid-template-columns: 48px minmax(0, 1fr);
    gap: var(--space-sm);
    align-items: start;
    padding: var(--space-xs) var(--space-sm);
    flex: 1;
  }

  &__art-wrap {
    display: grid;
    place-items: center;
    width: 48px;
    height: 48px;
    background: var(--color-art-well);
    border: var(--border-ink-thin);
    border-radius: var(--radius-xs);
    box-shadow: var(--shadow-ink-xs);
    overflow: hidden;
  }

  &__art {
    width: 100%;
    height: 100%;
    object-fit: cover;
    padding: var(--space-3xs);
  }

  &__art-fallback {
    display: grid;
    place-items: center;
  }

  &__body {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
  }

  &__top {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: var(--space-2xs);
  }

  &__name {
    @include type-card-title;

    min-width: 0;
  }

  &__pop-title {
    @include type-card-title;

    margin-bottom: var(--space-2xs);
  }

  &__pop-text {
    font-size: var(--text-xs);
    color: var(--color-text-secondary);
  }

  &__upgrade {
    display: inline-flex;
    align-items: center;
    gap: var(--space-3xs);
    font-size: var(--text-2xs);
    font-weight: 600;
    color: var(--color-brass-text);
  }

  &__note {
    font-size: var(--text-xs);
    line-height: 1.4;
    color: var(--color-text-secondary);
  }

  &__stub {
    @include dashed-tear-line(top);

    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2xs) var(--space-xs);
    padding: var(--space-2xs) var(--space-sm);
    background: var(--color-bg-inset);
  }

  &__meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3xs) var(--space-xs);
    font-size: var(--text-2xs);
  }

  &__meta-pair {
    display: inline-flex;
    align-items: center;
  }

  &__cost {
    display: inline-flex;
    align-items: center;
    gap: var(--space-3xs);

    @include tabular-nums;

    font-weight: 600;
    color: var(--color-soul-text);
  }

  &__wr {
    @include tabular-nums;

    color: var(--color-text-secondary);

    &--pos {
      color: var(--color-good-text);
      font-weight: 600;
    }

    &--neg {
      color: var(--color-danger-text);
      font-weight: 600;
    }
  }

  &__muted {
    @include tabular-nums;

    color: var(--color-text-muted);
  }
}
</style>
