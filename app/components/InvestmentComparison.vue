<script setup lang="ts">
import type { InvestmentComparisonSummary, ItemSlotType } from '~~/shared/types/deadlock'
import { formatSlotLabel, formatSoulsExact } from '~/utils/formatters'

defineProps<{
  investments: InvestmentComparisonSummary
}>()

const MAX_TRACK_SOULS = 28800
const SPIKE_4800_PCT = (4800 / MAX_TRACK_SOULS) * 100
const SPIKE_16000_PCT = (16000 / MAX_TRACK_SOULS) * 100

const tracks: Array<{ key: ItemSlotType; bonusLabel: string }> = [
  { key: 'weapon', bonusLabel: 'Weapon Damage' },
  { key: 'vitality', bonusLabel: 'Base Health' },
  { key: 'spirit', bonusLabel: 'Spirit Power' },
]

function barPct(souls: number): number {
  return Math.min(100, Math.max(0, Math.round((souls / MAX_TRACK_SOULS) * 100)))
}
</script>

<template>
  <section class="invest-panel" aria-labelledby="invest-heading">
    <header class="invest-panel__header">
      <h2 id="invest-heading" class="invest-panel__title">Инвесты</h2>
      <span class="invest-panel__legend">Пороги: 4.8k · 16k · 28.8k</span>
    </header>

    <ul class="invest-panel__grid">
      <li
        v-for="track in tracks"
        :key="track.key"
        class="invest-track"
        :class="`invest-track--${track.key}`"
      >
        <header class="invest-track__head">
          <h3 class="invest-track__name">
            <CategoryIcon :name="track.key" :size="17" />
            {{ formatSlotLabel(track.key) }}
          </h3>
          <span class="invest-track__meta-share">
            Мета героя: {{ Math.round(investments.empiricalShare[track.key] * 100) }}%
          </span>
        </header>

        <!-- Recommended Investment Row -->
        <div class="invest-row">
          <div class="invest-row__top">
            <span class="invest-row__label">Оптимальный</span>
            <span class="invest-row__values">
              <strong class="invest-row__bonus">
                +{{ investments.recommended[track.key].bonusValue
                }}{{ investments.recommended[track.key].bonusUnit }}
              </strong>
              <span class="invest-row__souls">
                <SoulIcon :size="11" />
                {{ formatSoulsExact(investments.recommended[track.key].souls) }}
                ({{ investments.recommended[track.key].slotCount }} сл.)
              </span>
            </span>
          </div>

          <div
            class="invest-bar"
            role="img"
            :aria-label="`Оптимальный инвест ${formatSlotLabel(track.key)}: ${investments.recommended[track.key].souls} душ, бонус +${investments.recommended[track.key].bonusValue}${investments.recommended[track.key].bonusUnit}`"
          >
            <span
              class="invest-bar__fill invest-bar__fill--recommended"
              :style="{ width: `${barPct(investments.recommended[track.key].souls)}%` }"
            />
            <span
              class="invest-bar__marker invest-bar__marker--spike"
              :style="{ left: `${SPIKE_4800_PCT}%` }"
              title="Порог 4,800 (главный спайк)"
            />
            <span
              class="invest-bar__marker"
              :style="{ left: `${SPIKE_16000_PCT}%` }"
              title="Порог 16,000"
            />
          </div>
        </div>

        <!-- Actual Investment Row -->
        <div class="invest-row">
          <div class="invest-row__top">
            <span class="invest-row__label invest-row__label--muted">Твой билд</span>
            <span class="invest-row__values">
              <strong class="invest-row__bonus invest-row__bonus--actual">
                +{{ investments.actual[track.key].bonusValue
                }}{{ investments.actual[track.key].bonusUnit }}
              </strong>
              <span class="invest-row__souls">
                <SoulIcon :size="11" />
                {{ formatSoulsExact(investments.actual[track.key].souls) }}
                ({{ investments.actual[track.key].slotCount }} сл.)
              </span>
            </span>
          </div>

          <div
            class="invest-bar"
            role="img"
            :aria-label="`Твой инвест ${formatSlotLabel(track.key)}: ${investments.actual[track.key].souls} душ, бонус +${investments.actual[track.key].bonusValue}${investments.actual[track.key].bonusUnit}`"
          >
            <span
              class="invest-bar__fill invest-bar__fill--actual"
              :style="{ width: `${barPct(investments.actual[track.key].souls)}%` }"
            />
            <span
              class="invest-bar__marker invest-bar__marker--spike"
              :style="{ left: `${SPIKE_4800_PCT}%` }"
            />
            <span class="invest-bar__marker" :style="{ left: `${SPIKE_16000_PCT}%` }" />
          </div>
        </div>

        <footer class="invest-track__foot">
          <span
            v-if="investments.actual[track.key].inDeadZoneBefore4800"
            class="spike-pill spike-pill--warn"
          >
            Не хватило {{ formatSoulsExact(4800 - investments.actual[track.key].souls) }} до 4.8k
          </span>
          <span
            v-else-if="investments.recommended[track.key].hitSpike4800"
            class="spike-pill spike-pill--ok"
          >
            4.8k Spike закрыт
          </span>
          <span class="invest-track__unit">{{ track.bonusLabel }}</span>
        </footer>
      </li>
    </ul>
  </section>
</template>

<style lang="scss" scoped>
.invest-panel {
  @include deadlock-panel;
  padding: var(--space-lg);
  display: flex;
  flex-direction: column;
  gap: var(--space-md);

  &__header {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-sm);
  }

  &__title {
    font-family: var(--font-display);
    font-size: var(--text-xl);
    letter-spacing: 0.04em;
  }

  &__legend {
    @include tabular-nums;
    font-size: var(--text-xs);
    color: var(--color-text-muted);
  }

  &__grid {
    display: grid;
    grid-template-columns: 1fr;
    gap: var(--space-sm);

    @include bp-md {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }
}

.invest-track {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
  padding: var(--space-md);
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border-subtle);
  border-top-width: 2px;
  border-radius: var(--radius-sm);

  &--weapon {
    border-top-color: var(--color-weapon);

    .invest-bar__fill--recommended {
      background: linear-gradient(90deg, var(--color-weapon-mid), var(--color-weapon));
    }

    .invest-row__bonus {
      color: var(--color-weapon-light);
    }
  }

  &--vitality {
    border-top-color: var(--color-vitality);

    .invest-bar__fill--recommended {
      background: linear-gradient(90deg, var(--color-vitality-mid), var(--color-vitality));
    }

    .invest-row__bonus {
      color: var(--color-vitality-light);
    }
  }

  &--spirit {
    border-top-color: var(--color-spirit);

    .invest-bar__fill--recommended {
      background: linear-gradient(90deg, var(--color-spirit-mid), var(--color-spirit));
    }

    .invest-row__bonus {
      color: var(--color-spirit-light);
    }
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
    gap: 6px;
    font-family: var(--font-display);
    font-size: var(--text-sm);
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  &__meta-share {
    @include tabular-nums;
    font-size: 0.7rem;
    color: var(--color-text-muted);
  }

  &__foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-xs);
    padding-top: var(--space-xs);
    border-top: 1px solid var(--color-border-subtle);
    font-size: 0.7rem;
  }

  &__unit {
    color: var(--color-text-muted);
  }
}

.invest-row {
  display: flex;
  flex-direction: column;
  gap: 5px;

  &__top {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 2px var(--space-xs);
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
    gap: 3px;
    font-size: 0.72rem;
    color: var(--color-text-muted);
  }
}

.invest-bar {
  position: relative;
  height: 8px;
  border-radius: var(--radius-pill);
  background: var(--color-bg-inset);
  border: 1px solid var(--color-border-subtle);
  overflow: hidden;

  &__fill {
    display: block;
    height: 100%;
    transition: width var(--transition-base);

    &--actual {
      background: rgba(245, 236, 220, 0.36);
    }
  }

  &__marker {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 1px;
    background: rgba(255, 255, 255, 0.28);

    &--spike {
      width: 2px;
      background: var(--color-soul);
    }
  }
}

.spike-pill {
  padding: 2px 7px;
  font-size: 0.66rem;
  font-weight: 700;
  border-radius: var(--radius-xs);

  &--ok {
    color: var(--color-soul);
    background: var(--color-soul-soft);
  }

  &--warn {
    color: var(--color-status-danger-light);
    background: var(--color-status-danger-soft);
  }
}
</style>
