<script setup lang="ts">
import type { CatalogItem, RecommendationStatus, SlotRole } from '~~/shared/types/deadlock'
import { ArrowUpRight, Info } from '@lucide/vue'
import { formatDuration, formatSoulsExact } from '~/utils/formatters'

const props = withDefaults(
  defineProps<{
    item: CatalogItem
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
</script>

<template>
  <article
    class="item-card"
    :class="[
      `item-card--${item.slotType}`,
      status ? `item-card--status-${status}` : null,
    ]"
  >
    <div class="item-card__art-wrap">
      <img
        v-if="item.shopImage || item.image"
        class="item-card__art"
        :src="item.shopImage || item.image"
        :alt="item.name"
        width="44"
        height="44"
        loading="lazy"
        decoding="async"
      >
      <span v-else class="item-card__art-fallback" aria-hidden="true">
        <CategoryIcon :name="item.slotType" :size="20" />
      </span>

      <span class="item-card__tier" :aria-label="`Тир ${item.tier}`">
        {{ tierRoman }}
      </span>
      <span v-if="item.isActive" class="item-card__active" title="Активный предмет">ACT</span>
    </div>

    <div class="item-card__body">
      <div class="item-card__top">
        <component :is="headingTag" class="item-card__name">
          {{ item.name }}
        </component>

        <div class="item-card__right">
          <UiBadge v-if="roleMeta" :tone="roleMeta.tone">
            {{ roleMeta.label }}
          </UiBadge>
          <UiBadge v-if="statusMeta" :tone="statusMeta.tone">
            {{ statusMeta.label }}
          </UiBadge>
          <span
            v-if="item.summary"
            class="item-card__info"
            tabindex="0"
            :aria-label="`Описание: ${item.summary}`"
          >
            <Info :size="13" :stroke-width="2" aria-hidden="true" />
            <span class="item-card__tooltip" role="tooltip">
              <strong>{{ item.name }}</strong>
              <span>{{ item.summary }}</span>
            </span>
          </span>
        </div>
      </div>

      <dl class="item-card__meta">
        <div class="item-card__meta-pair">
          <dt class="sr-only">
            Стоимость
          </dt>
          <dd class="item-card__cost">
            <SoulIcon :size="11" />
            {{ formatSoulsExact(item.cost) }}
          </dd>
        </div>

        <div
          v-if="wpaLow !== null && wpaLow !== undefined && Math.abs(wpaLow) >= 0.2"
          class="item-card__meta-pair"
        >
          <dt class="sr-only">
            Чистый вклад в вероятность победы (WPA)
          </dt>
          <dd
            class="item-card__wr"
            :class="wpaLow > 0 ? 'item-card__wr--pos' : 'item-card__wr--neg'"
          >
            {{ wpaLow > 0 ? '+' : '' }}{{ wpaLow.toFixed(1) }} pp WPA
          </dd>
        </div>
        <div
          v-else-if="flowWinRateDelta !== null && flowWinRateDelta !== undefined && Math.abs(flowWinRateDelta) >= 0.2"
          class="item-card__meta-pair"
        >
          <dt class="sr-only">
            Влияние на винрейт
          </dt>
          <dd
            class="item-card__wr"
            :class="flowWinRateDelta > 0 ? 'item-card__wr--pos' : 'item-card__wr--neg'"
          >
            {{ flowWinRateDelta > 0 ? '+' : '' }}{{ flowWinRateDelta.toFixed(1) }}% WR
          </dd>
        </div>
        <div v-else-if="matchupWinRate !== null && matchupWinRate !== undefined" class="item-card__meta-pair">
          <dt class="sr-only">
            Винрейт против пика
          </dt>
          <dd class="item-card__wr item-card__wr--pos">
            {{ matchupWinRate.toFixed(1) }}% vs пик
          </dd>
        </div>
        <div v-else-if="winRate !== null && winRate !== undefined" class="item-card__meta-pair">
          <dt class="sr-only">
            Средний винрейт
          </dt>
          <dd class="item-card__wr">
            {{ winRate.toFixed(1) }}% WR
          </dd>
        </div>

        <div v-if="pickRatePct !== null && pickRatePct !== undefined" class="item-card__meta-pair">
          <dt class="sr-only">
            Пикрейт на ранге
          </dt>
          <dd class="item-card__muted">
            {{ Math.round(pickRatePct) }}% pick
          </dd>
        </div>

        <div v-if="timeS !== null && timeS !== undefined" class="item-card__meta-pair">
          <dt class="sr-only">
            {{ timeLabel || 'Время покупки' }}
          </dt>
          <dd class="item-card__muted">
            <time :datetime="`PT${Math.round(timeS)}S`">
              {{ timeLabel ? `${timeLabel} ` : '' }}{{ formatDuration(timeS) }}
            </time>
          </dd>
        </div>
      </dl>

      <p v-if="upgradesFrom && upgradesFrom.length > 0" class="item-card__upgrade">
        <ArrowUpRight :size="12" :stroke-width="2" aria-hidden="true" />
        Из: {{ upgradesFrom.join(' + ') }}
      </p>

      <p v-if="note" class="item-card__note">
        {{ note }}
      </p>
    </div>
  </article>
</template>

<style lang="scss" scoped>
.item-card {
  position: relative;
  display: grid;
  grid-template-columns: 44px minmax(0, 1fr);
  gap: var(--space-sm);
  align-items: start;
  padding: 10px var(--space-sm);
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border-subtle);
  border-left-width: 3px;
  border-radius: var(--radius-sm);
  transition: border-color var(--transition-fast), background-color var(--transition-fast);

  &:hover {
    background: var(--color-bg-hover);
    border-color: var(--color-border-default);
  }

  &--weapon {
    border-left-color: var(--color-weapon);

    .item-card__art-wrap {
      background: var(--color-weapon-deep);
      border-color: var(--color-weapon-border);
    }
  }

  &--vitality {
    border-left-color: var(--color-vitality);

    .item-card__art-wrap {
      background: var(--color-vitality-deep);
      border-color: var(--color-vitality-border);
    }
  }

  &--spirit {
    border-left-color: var(--color-spirit);

    .item-card__art-wrap {
      background: var(--color-spirit-deep);
      border-color: var(--color-spirit-border);
    }
  }

  &--status-replace {
    border-color: var(--color-status-danger-border);
  }

  &__art-wrap {
    position: relative;
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    border-radius: var(--radius-xs);
    border: 1px solid var(--color-border-subtle);
    overflow: hidden;
  }

  &__art {
    width: 100%;
    height: 100%;
    object-fit: cover;
    padding: 3px;
  }

  &__art-fallback {
    display: grid;
    place-items: center;
  }

  &__tier {
    position: absolute;
    bottom: 1px;
    right: 2px;
    padding: 0 3px;
    font-family: var(--font-display);
    font-size: 0.625rem;
    font-weight: 700;
    line-height: 1.3;
    color: var(--color-text-primary);
    background: rgb(8, 10, 14, 0.88);
    border-radius: 2px;
  }

  &__active {
    position: absolute;
    top: 1px;
    left: 1px;
    padding: 0 3px;
    font-size: 0.5625rem;
    font-weight: 700;
    color: var(--color-text-inverse);
    background: var(--color-text-primary);
    border-radius: 2px;
  }

  &__body {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }

  &__top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 4px var(--space-xs);
  }

  &__name {
    margin: 0;
    font-size: var(--text-sm);
    font-weight: 600;
    line-height: 1.25;
    color: var(--color-text-primary);
    min-width: 0;
  }

  &__right {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
  }

  &__info {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 20px;
    height: 20px;
    color: var(--color-text-muted);
    border-radius: var(--radius-xs);
    cursor: help;

    @include focus-ring;

    &:hover,
    &:focus-visible {
      color: var(--color-text-primary);

      .item-card__tooltip {
        opacity: 1;
        visibility: visible;
        transform: translateY(0);
      }
    }
  }

  &__tooltip {
    position: absolute;
    right: 0;
    bottom: calc(100% + 6px);
    z-index: 40;
    width: 240px;
    padding: var(--space-xs) var(--space-sm);
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: var(--text-xs);
    line-height: 1.4;
    color: var(--color-text-secondary);
    background: var(--color-bg-canvas);
    border: 1px solid var(--color-border-strong);
    border-radius: var(--radius-sm);
    box-shadow: var(--shadow-popover);
    opacity: 0;
    visibility: hidden;
    transform: translateY(4px);
    pointer-events: none;
    transition:
      opacity var(--transition-fast),
      transform var(--transition-fast),
      visibility var(--transition-fast);

    strong {
      color: var(--color-text-primary);
      font-weight: 600;
    }
  }

  &__meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 2px var(--space-sm);
    font-size: var(--text-xs);
  }

  &__meta-pair {
    display: inline-flex;
    align-items: center;
  }

  &__cost {
    display: inline-flex;
    align-items: center;
    gap: 3px;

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
    gap: 3px;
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
  .item-card {
    grid-template-columns: 38px minmax(0, 1fr);
    padding: 6px 8px;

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
