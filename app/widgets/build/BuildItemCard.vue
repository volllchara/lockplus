<script setup lang="ts">
import type { ItemSummary, RecommendationStatus, SlotRole } from '~~/shared/types/deadlock'
import { ArrowUpRight, Info } from '@lucide/vue'
import { formatDuration, formatSoulsExact } from '~/utils/formatters'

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
  },
)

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
  if (props.status === 'keep')
    return { label: 'В билде', tone: 'good' as const }
  if (props.status === 'replace')
    return { label: 'Заменить', tone: 'danger' as const }
  return { label: 'Добрать', tone: 'warn' as const }
})

const roleMeta = computed(() => {
  if (!props.role || props.role === 'core')
    return null
  if (props.role === 'counter')
    return { label: 'Контр', tone: 'spirit' as const }
  return { label: '4.8k', tone: 'soul' as const }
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
    <div class="build-item-card__art-wrap">
      <img
        v-if="item.shopImage || item.image"
        class="build-item-card__art"
        :src="item.shopImage || item.image"
        alt=""
        aria-hidden="true"
        width="44"
        height="44"
        loading="lazy"
        decoding="async"
      >
      <span v-else class="build-item-card__art-fallback" aria-hidden="true">
        <CategoryIcon :name="item.slotType" :size="20" />
      </span>

      <span class="build-item-card__tier" :aria-label="`Тир ${item.tier}`">
        {{ tierRoman }}
      </span>
    </div>

    <div class="build-item-card__body">
      <div class="build-item-card__top">
        <component :is="headingTag" class="build-item-card__name">
          {{ item.name }}
        </component>

        <div class="build-item-card__right">
          <UiBadge v-if="item.isActive" tone="neutral" title="Активный предмет">
            Акт.
          </UiBadge>
          <UiBadge v-if="roleMeta" :tone="roleMeta.tone">
            {{ roleMeta.label }}
          </UiBadge>
          <UiBadge v-if="statusMeta" :tone="statusMeta.tone">
            {{ statusMeta.label }}
          </UiBadge>
          <UiPopover
            v-if="item.summary"
            class="build-item-card__info"
            :label="`Описание предмета ${item.name}`"
          >
            <template #trigger>
              <Info :size="14" :stroke-width="2" aria-hidden="true" />
            </template>
            <p class="build-item-card__pop-title">
              {{ item.name }}
            </p>
            <p class="build-item-card__pop-text">
              {{ item.summary }}
            </p>
          </UiPopover>
        </div>
      </div>

      <dl class="build-item-card__meta">
        <div class="build-item-card__meta-pair">
          <dt class="sr-only">
            Стоимость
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
            Чистый вклад в вероятность победы (WPA)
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
            Влияние на винрейт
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
            Винрейт против пика
          </dt>
          <dd class="build-item-card__wr build-item-card__wr--pos">
            {{ matchupWinRate.toFixed(1) }}% против пика
          </dd>
        </div>
        <div v-else-if="winRate !== null && winRate !== undefined" class="build-item-card__meta-pair">
          <dt class="sr-only">
            Средний винрейт
          </dt>
          <dd class="build-item-card__wr">
            {{ winRate.toFixed(1) }}% WR
          </dd>
        </div>

        <div v-if="formattedPickRate !== null" class="build-item-card__meta-pair">
          <dt class="sr-only">
            Пикрейт на ранге
          </dt>
          <dd class="build-item-card__muted">
            {{ formattedPickRate }}% пик
          </dd>
        </div>

        <div v-if="timeS !== null && timeS !== undefined" class="build-item-card__meta-pair">
          <dt class="sr-only">
            {{ timeLabel || 'Время покупки' }}
          </dt>
          <dd class="build-item-card__muted">
            <time :datetime="`PT${Math.round(timeS)}S`">
              {{ timeLabel ? `${timeLabel} ` : '' }}{{ formatDuration(timeS) }}
            </time>
          </dd>
        </div>
      </dl>

      <p v-if="upgradesFrom && upgradesFrom.length > 0" class="build-item-card__upgrade">
        <ArrowUpRight :size="12" :stroke-width="2" aria-hidden="true" />
        Из: {{ upgradesFrom.join(' + ') }}
      </p>

      <p v-if="note" class="build-item-card__note">
        {{ note }}
      </p>
    </div>
  </article>
</template>

<style lang="scss" scoped>
.build-item-card {
  position: relative;
  display: grid;
  grid-template-columns: 46px minmax(0, 1fr);
  gap: var(--space-sm);
  align-items: start;
  padding: var(--space-xs) var(--space-sm);
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border-subtle);
  border-left-width: 3px;
  border-radius: var(--radius-sm);
  transition: border-color var(--transition-fast), background-color var(--transition-fast);

  @include category-accent(border-left-color);

  &:hover {
    background: var(--color-bg-hover);
    border-top-color: var(--color-border-default);
    border-right-color: var(--color-border-default);
    border-bottom-color: var(--color-border-default);
  }

  &--weapon .build-item-card__art-wrap {
    background: var(--color-weapon-deep);
    border-color: var(--color-weapon-border);
  }

  &--vitality .build-item-card__art-wrap {
    background: var(--color-vitality-deep);
    border-color: var(--color-vitality-border);
  }

  &--spirit .build-item-card__art-wrap {
    background: var(--color-spirit-deep);
    border-color: var(--color-spirit-border);
  }

  &--status-replace {
    border-top-color: var(--color-status-danger-border);
    border-right-color: var(--color-status-danger-border);
    border-bottom-color: var(--color-status-danger-border);
  }

  &__art-wrap {
    position: relative;
    display: grid;
    place-items: center;
    width: 46px;
    height: 46px;
    border-radius: var(--radius-xs);
    border: 1px solid var(--color-border-subtle);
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

  &__tier {
    position: absolute;
    bottom: 0;
    right: 0;
    padding: 0 var(--space-2xs);
    font-family: var(--font-display);
    font-size: var(--text-2xs);
    font-weight: 700;
    line-height: 1.25;
    color: var(--color-text-primary);
    background: var(--color-scrim-strong);
  }

  &__body {
    display: flex;
    flex-direction: column;
    gap: var(--space-2xs);
    min-width: 0;
  }

  &__top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2xs) var(--space-xs);
  }

  &__name {
    font-size: var(--text-sm);
    font-weight: 600;
    line-height: 1.25;
    color: var(--color-text-primary);
    min-width: 0;
  }

  &__right {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2xs);
    flex-shrink: 0;
  }

  &__pop-title {
    font-family: var(--font-display);
    font-size: var(--text-sm);
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--color-text-primary);
    margin-bottom: var(--space-2xs);
  }

  &__pop-text {
    font-size: var(--text-xs);
    color: var(--color-text-secondary);
  }

  &__meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3xs) var(--space-xs);
    font-size: var(--text-xs);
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
    color: var(--color-soul);
  }

  &__wr {
    @include tabular-nums;

    color: var(--color-text-secondary);

    &--pos {
      color: var(--color-soul);
      font-weight: 600;
    }

    &--neg {
      color: var(--color-status-danger-light);
    }
  }

  &__muted {
    @include tabular-nums;

    color: var(--color-text-muted);
  }

  &__upgrade {
    display: inline-flex;
    align-items: center;
    gap: var(--space-3xs);
    font-size: var(--text-2xs);
    color: var(--color-weapon-light);
  }

  &__note {
    font-size: var(--text-xs);
    line-height: 1.4;
    color: var(--color-text-muted);
  }
}

@media print {
  .build-item-card {
    grid-template-columns: 38px minmax(0, 1fr);
    padding: var(--space-xs);
    break-inside: avoid;

    &__art-wrap {
      width: 38px;
      height: 38px;
    }

    &__info {
      display: none;
    }
  }
}
</style>
