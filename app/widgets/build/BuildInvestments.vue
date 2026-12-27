<script setup lang="ts">
import type { InvestmentComparisonSummary, ItemSlotType } from '~~/shared/types/deadlock'
import type { MeterMarker } from '~/components/ui/Meter.vue'
import {
  INVESTMENT_MAX_TRACK_SOULS,
  INVESTMENT_SPIKE_4800,
  INVESTMENT_SPIKE_16000,
} from '~~/shared/constants/analysis-thresholds'
import { formatSlotLabel, formatSoulsExact } from '~/utils/formatters'

withDefaults(
  defineProps<{
    investments: InvestmentComparisonSummary
    headingId?: string
  }>(),
  {
    headingId: 'build-investments-heading',
  },
)

const SPIKE_MARKERS: MeterMarker[] = [
  { pct: (INVESTMENT_SPIKE_4800 / INVESTMENT_MAX_TRACK_SOULS) * 100, label: 'Порог 4 800 (главный спайк)', accent: true },
  { pct: (INVESTMENT_SPIKE_16000 / INVESTMENT_MAX_TRACK_SOULS) * 100, label: 'Порог 16 000' },
]

const tracks: Array<{ key: ItemSlotType, bonusLabel: string }> = [
  { key: 'weapon', bonusLabel: 'Weapon Damage' },
  { key: 'vitality', bonusLabel: 'Base Health' },
  { key: 'spirit', bonusLabel: 'Spirit Power' },
]

function barPct(souls: number): number {
  return Math.min(100, Math.max(0, Math.round((souls / INVESTMENT_MAX_TRACK_SOULS) * 100)))
}
</script>

<template>
  <UiPanel title="Инвесты по веткам" :heading-id="headingId">
    <template #actions>
      <span class="build-investments__legend">Пороги: 4.8k · 16k · 28.8k</span>
    </template>

    <ul class="build-investments__grid">
      <li
        v-for="track in tracks"
        :key="track.key"
        class="build-investments-track"
        :class="`build-investments-track--${track.key}`"
      >
        <header class="build-investments-track__head">
          <h3 class="build-investments-track__name">
            <CategoryIcon :name="track.key" :size="16" />
            {{ formatSlotLabel(track.key) }}
          </h3>
          <span class="build-investments-track__meta-share">
            Мета: {{ Math.round(investments.empiricalShare[track.key] * 100) }}%
          </span>
        </header>

        <div class="build-investments-row">
          <div class="build-investments-row__top">
            <span class="build-investments-row__label">Оптимальный</span>
            <span class="build-investments-row__values">
              <strong class="build-investments-row__bonus">
                +{{ investments.recommended[track.key].bonusValue }}{{ investments.recommended[track.key].bonusUnit }}
              </strong>
              <span class="build-investments-row__souls">
                <SoulIcon :size="11" />
                {{ formatSoulsExact(investments.recommended[track.key].souls) }}
                ({{ investments.recommended[track.key].slotCount }})
              </span>
            </span>
          </div>

          <UiMeter
            :value="barPct(investments.recommended[track.key].souls)"
            :tone="track.key"
            :markers="SPIKE_MARKERS"
            height="sm"
            :aria-label="`Оптимальный инвест ${formatSlotLabel(track.key)}: ${investments.recommended[track.key].souls} душ`"
          />
        </div>

        <div class="build-investments-row">
          <div class="build-investments-row__top">
            <span class="build-investments-row__label build-investments-row__label--muted">Твой билд</span>
            <span class="build-investments-row__values">
              <strong class="build-investments-row__bonus build-investments-row__bonus--actual">
                +{{ investments.actual[track.key].bonusValue }}{{ investments.actual[track.key].bonusUnit }}
              </strong>
              <span class="build-investments-row__souls">
                <SoulIcon :size="11" />
                {{ formatSoulsExact(investments.actual[track.key].souls) }}
                ({{ investments.actual[track.key].slotCount }})
              </span>
            </span>
          </div>

          <UiMeter
            :value="barPct(investments.actual[track.key].souls)"
            tone="muted"
            :markers="SPIKE_MARKERS"
            height="sm"
            :aria-label="`Твой инвест ${formatSlotLabel(track.key)}: ${investments.actual[track.key].souls} душ`"
          />
        </div>

        <footer class="build-investments-track__foot">
          <UiBadge
            v-if="investments.actual[track.key].inDeadZoneBefore4800"
            tone="danger"
          >
            -{{ formatSoulsExact(INVESTMENT_SPIKE_4800 - investments.actual[track.key].souls) }} до 4.8k
          </UiBadge>
          <UiBadge
            v-else-if="investments.actual[track.key].hitSpike4800"
            tone="soul"
          >
            4.8k закрыт
          </UiBadge>
          <span class="build-investments-track__unit">{{ track.bonusLabel }}</span>
        </footer>
      </li>
    </ul>
  </UiPanel>
</template>

<style lang="scss" scoped>
.build-investments__legend {
  @include tabular-nums;

  font-size: var(--text-xs);
  color: var(--color-text-muted);
}

.build-investments__grid {
  display: grid;
  grid-template-columns: 1fr;
  gap: var(--space-sm);

  @container (min-width: 720px) {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  @media print {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

.build-investments-track {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
  padding: var(--space-sm) var(--space-md);
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border-subtle);
  border-top-width: 2px;
  border-radius: var(--radius-xs);
  break-inside: avoid;

  @include category-accent(border-top-color);

  &--weapon .build-investments-row__bonus {
    color: var(--color-weapon-light);
  }

  &--vitality .build-investments-row__bonus {
    color: var(--color-vitality-light);
  }

  &--spirit .build-investments-row__bonus {
    color: var(--color-spirit-light);
  }

  &__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-xs);
  }

  &__name {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2xs);
    font-family: var(--font-display);
    font-size: var(--text-sm);
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  &__meta-share {
    @include tabular-nums;

    font-size: var(--text-2xs);
    color: var(--color-text-muted);
  }

  &__foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-xs);
    padding-top: var(--space-xs);
    border-top: 1px solid var(--color-border-subtle);
    font-size: var(--text-2xs);
  }

  &__unit {
    color: var(--color-text-muted);
  }
}

.build-investments-row {
  display: flex;
  flex-direction: column;
  gap: var(--space-2xs);

  &__top {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-3xs) var(--space-xs);
    font-size: var(--text-xs);
  }

  &__label {
    font-weight: 600;
    color: var(--color-text-primary);

    &--muted {
      font-weight: 500;
      color: var(--color-text-muted);
    }
  }

  &__values {
    display: inline-flex;
    align-items: center;
    gap: var(--space-xs);

    @include tabular-nums;
  }

  &__bonus {
    font-weight: 700;

    &--actual {
      color: var(--color-text-secondary);
    }
  }

  &__souls {
    display: inline-flex;
    align-items: center;
    gap: var(--space-3xs);
    font-size: var(--text-2xs);
    color: var(--color-text-muted);
  }
}
</style>
