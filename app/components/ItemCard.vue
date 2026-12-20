<script setup lang="ts">
import type { CatalogItem, RecommendationStatus, SlotRole } from '~~/shared/types/deadlock'
import { formatDuration, formatSlotLabel, formatSoulsExact } from '~/utils/formatters'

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
  const map: Record<number, string> = { 1: 'I', 2: 'II', 3: 'III', 4: 'IV', 5: 'V' }
  return map[props.item.tier] ?? String(props.item.tier)
})

const statusMeta = computed(() => {
  if (!props.status) return null
  if (props.status === 'keep') return { label: 'В билде', modifier: 'keep' }
  if (props.status === 'replace') return { label: 'Заменить', modifier: 'replace' }
  return { label: 'Добрать', modifier: 'missing' }
})

const roleMeta = computed(() => {
  if (!props.role) return null
  if (props.role === 'counter') return { label: 'Контр', modifier: 'counter' }
  if (props.role === 'investment') return { label: 'Инвест 4.8k', modifier: 'investment' }
  return { label: 'Кор', modifier: 'core' }
})
</script>

<template>
  <article
    class="item-card"
    :class="[
      `item-card--${item.slotType}`,
      status ? `item-card--status-${status}` : null,
    ]"
    :title="item.summary || item.name"
  >
    <div class="item-card__art-wrap">
      <img
        v-if="item.shopImage || item.image"
        class="item-card__art"
        :src="item.shopImage || item.image"
        :alt="item.name"
        width="48"
        height="48"
        loading="lazy"
        decoding="async"
      >
      <span v-else class="item-card__art-fallback" aria-hidden="true">
        <CategoryIcon :name="item.slotType" :size="22" />
      </span>

      <span class="item-card__tier" :aria-label="`Тир ${item.tier}`">
        {{ tierRoman }}
      </span>
      <span v-if="item.isActive" class="item-card__active">ACT</span>
    </div>

    <div class="item-card__body">
      <div class="item-card__top">
        <component :is="headingTag" class="item-card__name">{{ item.name }}</component>
        <div class="item-card__badges">
          <span
            v-if="roleMeta"
            class="item-card__role"
            :class="`item-card__role--${roleMeta.modifier}`"
          >
            {{ roleMeta.label }}
          </span>
          <span
            v-if="statusMeta"
            class="item-card__badge"
            :class="`item-card__badge--${statusMeta.modifier}`"
          >
            {{ statusMeta.label }}
          </span>
        </div>
      </div>

      <dl class="item-card__meta">
        <div class="item-card__meta-pair">
          <dt class="sr-only">Категория</dt>
          <dd class="item-card__slot">
            <CategoryIcon :name="item.slotType" :size="12" />
            {{ formatSlotLabel(item.slotType) }}
          </dd>
        </div>

        <div class="item-card__meta-pair">
          <dt class="sr-only">Стоимость</dt>
          <dd class="item-card__cost">
            <SoulIcon :size="12" />
            {{ formatSoulsExact(item.cost) }}
          </dd>
        </div>

        <div v-if="pickRatePct !== null && pickRatePct !== undefined" class="item-card__meta-pair">
          <dt class="sr-only">Пикрейт на ранге</dt>
          <dd class="item-card__pick">{{ Math.round(pickRatePct) }}% pick</dd>
        </div>

        <div
          v-if="wpaLow !== null && wpaLow !== undefined && Math.abs(wpaLow) >= 0.2"
          class="item-card__meta-pair"
        >
          <dt class="sr-only">Чистый вклад в вероятность победы (WPA)</dt>
          <dd
            class="item-card__wr"
            :class="wpaLow > 0 ? 'item-card__wr--matchup' : 'item-card__wr--neg'"
          >
            {{ wpaLow > 0 ? '+' : '' }}{{ wpaLow.toFixed(1) }} pp WPA
          </dd>
        </div>
        <div
          v-else-if="flowWinRateDelta !== null && flowWinRateDelta !== undefined && Math.abs(flowWinRateDelta) >= 0.2"
          class="item-card__meta-pair"
        >
          <dt class="sr-only">Влияние на винрейт</dt>
          <dd
            class="item-card__wr"
            :class="flowWinRateDelta > 0 ? 'item-card__wr--matchup' : 'item-card__wr--neg'"
          >
            {{ flowWinRateDelta > 0 ? '+' : '' }}{{ flowWinRateDelta.toFixed(1) }}% WR
          </dd>
        </div>
        <div v-else-if="matchupWinRate !== null && matchupWinRate !== undefined" class="item-card__meta-pair">
          <dt class="sr-only">Винрейт против пика</dt>
          <dd class="item-card__wr item-card__wr--matchup">
            {{ matchupWinRate.toFixed(1) }}% vs пик
          </dd>
        </div>
        <div v-else-if="winRate !== null && winRate !== undefined" class="item-card__meta-pair">
          <dt class="sr-only">Средний винрейт</dt>
          <dd class="item-card__wr">{{ winRate.toFixed(1) }}% WR</dd>
        </div>

        <div v-if="timeS !== null && timeS !== undefined" class="item-card__meta-pair">
          <dt class="sr-only">{{ timeLabel || 'Время покупки' }}</dt>
          <dd class="item-card__time">
            <time :datetime="`PT${Math.round(timeS)}S`">
              {{ timeLabel ? `${timeLabel} ` : '' }}{{ formatDuration(timeS) }}
            </time>
          </dd>
        </div>
      </dl>

      <p v-if="upgradesFrom && upgradesFrom.length > 0" class="item-card__upgrade">
        Апгрейд из: {{ upgradesFrom.join(' + ') }}
      </p>

      <p v-if="note" class="item-card__note">{{ note }}</p>
    </div>
  </article>
</template>

<style lang="scss" scoped>
.item-card {
  display: grid;
  grid-template-columns: 52px minmax(0, 1fr);
  gap: var(--space-sm);
  align-items: start;
  padding: var(--space-sm);
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border-subtle);
  border-left-width: 3px;
  border-radius: var(--radius-sm);
  transition: border-color var(--transition-fast), background-color var(--transition-fast);

  &:hover {
    background: var(--color-bg-hover);
  }

  &--weapon {
    border-left-color: var(--color-weapon);

    .item-card__art-wrap {
      background: linear-gradient(155deg, var(--color-weapon-deep), rgba(20, 16, 10, 0.95));
      border-color: rgba(236, 151, 25, 0.45);
    }

    .item-card__slot {
      color: var(--color-weapon-light);
    }
  }

  &--vitality {
    border-left-color: var(--color-vitality);

    .item-card__art-wrap {
      background: linear-gradient(155deg, var(--color-vitality-deep), rgba(12, 20, 10, 0.95));
      border-color: rgba(123, 186, 29, 0.45);
    }

    .item-card__slot {
      color: var(--color-vitality-light);
    }
  }

  &--spirit {
    border-left-color: var(--color-spirit);

    .item-card__art-wrap {
      background: linear-gradient(155deg, var(--color-spirit-deep), rgba(20, 12, 26, 0.95));
      border-color: rgba(206, 144, 255, 0.45);
    }

    .item-card__slot {
      color: var(--color-spirit-light);
    }
  }

  &--status-replace {
    border-color: rgba(224, 82, 82, 0.28);
  }

  &__art-wrap {
    position: relative;
    display: grid;
    place-items: center;
    width: 52px;
    height: 52px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border-subtle);
    overflow: hidden;
  }

  &__art {
    width: 100%;
    height: 100%;
    object-fit: cover;
    padding: 4px;
  }

  &__art-fallback {
    display: grid;
    place-items: center;
  }

  &__tier {
    position: absolute;
    bottom: 2px;
    right: 3px;
    padding: 0 4px;
    font-family: var(--font-display);
    font-size: 0.62rem;
    font-weight: 700;
    line-height: 1.3;
    color: var(--color-text-primary);
    background: rgba(10, 12, 16, 0.85);
    border-radius: 2px;
  }

  &__active {
    position: absolute;
    top: 2px;
    left: 2px;
    padding: 0 3px;
    font-size: 0.56rem;
    font-weight: 700;
    letter-spacing: 0.04em;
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

  &__badges {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
  }

  &__role {
    padding: 1px 6px;
    font-size: 0.64rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    border-radius: var(--radius-xs);
    border: 1px solid var(--color-border-subtle);

    &--core {
      color: var(--color-text-secondary);
      background: rgba(255, 255, 255, 0.04);
    }

    &--investment {
      color: var(--color-soul);
      background: var(--color-soul-soft);
      border-color: rgba(112, 248, 193, 0.3);
    }

    &--counter {
      color: var(--color-spirit-light);
      background: var(--color-spirit-soft);
      border-color: rgba(206, 144, 255, 0.35);
    }
  }

  &__badge {
    padding: 1px 6px;
    font-size: 0.64rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    border-radius: var(--radius-xs);

    &--keep {
      color: var(--color-vitality-light);
      background: var(--color-status-good-soft);
    }

    &--replace {
      color: var(--color-status-danger-light);
      background: var(--color-status-danger-soft);
    }

    &--missing {
      color: var(--color-weapon-light);
      background: var(--color-status-warn-soft);
    }
  }

  &__meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px var(--space-sm);
    font-size: var(--text-xs);
  }

  &__meta-pair {
    display: inline-flex;
    align-items: center;
  }

  &__slot {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-weight: 500;
  }

  &__cost {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    @include tabular-nums;
    font-weight: 600;
    color: var(--color-soul);
  }

  &__pick {
    @include tabular-nums;
    color: var(--color-text-muted);
  }

  &__wr {
    @include tabular-nums;
    color: var(--color-text-secondary);

    &--matchup {
      color: var(--color-soul);
      font-weight: 600;
    }

    &--neg {
      color: var(--color-status-danger-light);
    }
  }

  &__time {
    @include tabular-nums;
    color: var(--color-text-muted);
  }

  &__upgrade {
    font-size: 0.7rem;
    color: var(--color-weapon-light);
  }

  &__note {
    font-size: var(--text-xs);
    line-height: 1.4;
    color: var(--color-text-secondary);
  }
}

@media print {
  .item-card {
    grid-template-columns: 40px minmax(0, 1fr);
    padding: 6px 8px;

    &__art-wrap {
      width: 40px;
      height: 40px;
    }

    &__name {
      white-space: normal;
      overflow: visible;
    }
  }
}
</style>
