<script setup lang="ts">
import type {
  ActualBuildItem,
  BuildStage,
  ItemSlotType,
  PurchaseStep,
  PurchaseStepStage,
  RecommendedItem,
} from '~~/shared/types/deadlock'
import { formatDuration, formatSlotLabel, formatSoulsExact, formatStageLabel } from '~/utils/formatters'

type GroupMode = 'category' | 'stage' | 'order'

const props = withDefaults(
  defineProps<{
    actualBuild: ActualBuildItem[]
    recommendedBuild: RecommendedItem[]
    purchaseOrder?: PurchaseStep[]
    missedHighImpactItems: RecommendedItem[]
    initialGroupMode?: GroupMode
  }>(),
  {
    purchaseOrder: () => [],
    initialGroupMode: 'category',
  },
)

const emit = defineEmits<{
  'update:groupMode': [mode: GroupMode]
}>()

const groupMode = ref<GroupMode>(props.initialGroupMode)

watch(
  () => props.initialGroupMode,
  (val) => {
    groupMode.value = val
  },
)

function setGroupMode(mode: GroupMode) {
  groupMode.value = mode
  emit('update:groupMode', mode)
}

const purchaseStages: Array<{ key: PurchaseStepStage; label: string }> = [
  { key: 'lane', label: 'Старт линии (800)' },
  { key: 'early_mid', label: 'Ранний мид' },
  { key: 'mid', label: 'Мидгейм' },
  { key: 'late', label: 'Лейт' },
]

const purchaseStageGroups = computed(() =>
  purchaseStages
    .map((st) => ({
      ...st,
      steps: props.purchaseOrder.filter((s) => s.stage === st.key),
    }))
    .filter((g) => g.steps.length > 0),
)

function formatStepAction(action: PurchaseStep['action']): string {
  if (action === 'upgrade') return 'Апгрейд'
  if (action === 'temporary') return 'Временный'
  return 'Покупка'
}

const stages: BuildStage[] = ['early', 'mid', 'late']
const categories: ItemSlotType[] = ['weapon', 'vitality', 'spirit']

const recommendedTotalCost = computed(() =>
  props.recommendedBuild.reduce((sum, r) => sum + r.item.cost, 0),
)
const actualTotalCost = computed(() =>
  props.actualBuild.reduce((sum, a) => sum + a.item.cost, 0),
)

const recommendedGroups = computed(() => {
  if (groupMode.value === 'stage') {
    return stages
      .map((stage) => ({
        key: stage,
        label: formatStageLabel(stage),
        slotIcon: null as ItemSlotType | null,
        items: props.recommendedBuild.filter((r) => r.stage === stage),
      }))
      .filter((g) => g.items.length > 0)
  }

  return categories
    .map((slot) => ({
      key: slot,
      label: formatSlotLabel(slot),
      slotIcon: slot as ItemSlotType | null,
      items: props.recommendedBuild
        .filter((r) => r.item.slotType === slot)
        .sort((a, b) => b.item.cost - a.item.cost),
    }))
    .filter((g) => g.items.length > 0)
})

const actualGroups = computed(() => {
  if (groupMode.value === 'stage') {
    return stages
      .map((stage) => ({
        key: stage,
        label: formatStageLabel(stage),
        slotIcon: null as ItemSlotType | null,
        items: props.actualBuild.filter((a) => a.stage === stage),
      }))
      .filter((g) => g.items.length > 0)
  }

  return categories
    .map((slot) => ({
      key: slot,
      label: formatSlotLabel(slot),
      slotIcon: slot as ItemSlotType | null,
      items: props.actualBuild
        .filter((a) => a.item.slotType === slot)
        .sort((a, b) => b.item.cost - a.item.cost),
    }))
    .filter((g) => g.items.length > 0)
})
</script>

<template>
  <section class="comparison" aria-labelledby="build-comparison-heading">
    <header class="comparison__header">
      <h2 id="build-comparison-heading" class="comparison__title">Билд</h2>

      <fieldset class="view-switch">
        <legend class="sr-only">Группировка предметов</legend>
        <button
          type="button"
          class="view-switch__btn"
          :class="{ 'view-switch__btn--active': groupMode === 'category' }"
          :aria-pressed="groupMode === 'category'"
          @click="setGroupMode('category')"
        >
          По веткам (W/V/S)
        </button>
        <button
          type="button"
          class="view-switch__btn"
          :class="{ 'view-switch__btn--active': groupMode === 'stage' }"
          :aria-pressed="groupMode === 'stage'"
          @click="setGroupMode('stage')"
        >
          По стадиям
        </button>
        <button
          v-if="purchaseOrder.length > 0"
          type="button"
          class="view-switch__btn"
          :class="{ 'view-switch__btn--active': groupMode === 'order' }"
          :aria-pressed="groupMode === 'order'"
          @click="setGroupMode('order')"
        >
          Закупка от 800
        </button>
      </fieldset>
    </header>

    <!-- Missed high-impact strip -->
    <aside
      v-if="missedHighImpactItems.length > 0"
      class="missed-strip"
      aria-labelledby="missed-heading"
    >
      <h3 id="missed-heading" class="missed-strip__title">
        Топ пропущенных предметов для этого матча
      </h3>
      <ul class="missed-strip__list">
        <li v-for="entry in missedHighImpactItems.slice(0, 4)" :key="entry.item.id">
          <ItemCard
            :item="entry.item"
            status="missing"
            :role="entry.role"
            :pick-rate-pct="entry.pickRatePct"
            :win-rate="entry.metaWinRate"
            :flow-win-rate-delta="entry.flowWinRateDelta"
            :wpa-low="entry.wpaLow"
            :matchup-win-rate="entry.matchupWinRate"
            :upgrades-from="entry.upgradesFrom"
            :note="entry.reasons[0]"
          />
        </li>
      </ul>
    </aside>

    <!-- Step-by-step purchase progression (from 800-soul items) -->
    <section
      v-if="groupMode === 'order' && purchaseStageGroups.length > 0"
      class="order-timeline"
      aria-label="Пошаговая закупка от 800 душ"
    >
      <div
        v-for="stageGroup in purchaseStageGroups"
        :key="stageGroup.key"
        class="order-stage"
      >
        <h3 class="order-stage__title">{{ stageGroup.label }}</h3>
        <ol class="order-stage__list">
          <li
            v-for="step in stageGroup.steps"
            :key="`${step.step}-${step.item.id}`"
            class="order-step"
            :class="[
              `order-step--${step.item.slotType}`,
              step.wasBought ? 'order-step--bought' : 'order-step--missed',
            ]"
          >
            <span class="order-step__num">#{{ step.step }}</span>

            <div class="order-step__art-wrap">
              <img
                v-if="step.item.shopImage || step.item.image"
                class="order-step__art"
                :src="step.item.shopImage || step.item.image"
                :alt="step.item.name"
                width="38"
                height="38"
                loading="lazy"
                decoding="async"
              >
              <CategoryIcon v-else :name="step.item.slotType" :size="18" />
            </div>

            <div class="order-step__body">
              <div class="order-step__head">
                <strong class="order-step__name">{{ step.item.name }}</strong>
                <span class="order-step__tag" :class="`order-step__tag--${step.action}`">
                  {{ formatStepAction(step.action) }}
                </span>
                <span v-if="step.wasBought" class="order-step__status order-step__status--bought">
                  Куплен{{ step.boughtAtS !== null ? ` · ${formatDuration(step.boughtAtS)}` : '' }}
                </span>
              </div>

              <div class="order-step__meta">
                <span class="order-step__cost">
                  <SoulIcon :size="11" />
                  +{{ formatSoulsExact(step.incrementalCost) }}
                </span>
                <span class="order-step__cum">
                  Всего: {{ formatSoulsExact(step.cumulativeSouls) }}
                </span>
                <span v-if="step.upgradesFrom" class="order-step__chain">
                  Из: {{ step.upgradesFrom.name }}
                </span>
                <span v-else-if="step.upgradesInto" class="order-step__chain">
                  -> {{ step.upgradesInto }}
                </span>
                <span v-if="step.replacesTempItem" class="order-step__replace">
                  Продать: {{ step.replacesTempItem }}
                </span>
              </div>

              <p class="order-step__reason">{{ step.reason }}</p>
            </div>
          </li>
        </ol>
      </div>
    </section>

    <!-- Side-by-side comparison -->
    <div v-else class="comparison__columns">
      <!-- Optimal Build -->
      <section class="build-column build-column--optimal" aria-labelledby="optimal-col-heading">
        <header class="build-column__header">
          <h3 id="optimal-col-heading" class="build-column__title">
            Рекомендуемый билд ({{ recommendedBuild.length }} слотов)
          </h3>
          <span class="build-column__budget">
            <SoulIcon :size="13" />
            {{ formatSoulsExact(recommendedTotalCost) }}
          </span>
        </header>

        <div class="build-column__groups">
          <section
            v-for="group in recommendedGroups"
            :key="group.key"
            class="build-group"
            :aria-label="group.label"
          >
            <h4 class="build-group__label">
              <CategoryIcon v-if="group.slotIcon" :name="group.slotIcon" :size="14" />
              {{ group.label }} ({{ group.items.length }})
            </h4>
            <ul class="build-group__list">
              <li v-for="rec in group.items" :key="rec.item.id">
                <ItemCard
                  heading-tag="h5"
                  :item="rec.item"
                  :status="rec.wasBought ? 'keep' : 'missing'"
                  :role="rec.role"
                  :pick-rate-pct="rec.pickRatePct"
                  :win-rate="rec.metaWinRate"
                  :flow-win-rate-delta="rec.flowWinRateDelta"
                  :wpa-low="rec.wpaLow"
                  :matchup-win-rate="rec.matchupWinRate"
                  :time-s="rec.avgBuyTimeS"
                  time-label="ср."
                  :upgrades-from="rec.upgradesFrom"
                  :note="rec.reasons.join(' · ')"
                />
              </li>
            </ul>
          </section>
        </div>
      </section>

      <!-- Actual Build -->
      <section class="build-column build-column--actual" aria-labelledby="actual-col-heading">
        <header class="build-column__header">
          <h3 id="actual-col-heading" class="build-column__title">
            Твой билд в матче ({{ actualBuild.length }} слотов)
          </h3>
          <span class="build-column__budget">
            <SoulIcon :size="13" />
            {{ formatSoulsExact(actualTotalCost) }}
          </span>
        </header>

        <p v-if="actualBuild.length === 0" class="build-column__empty">
          В метаданных матча не найдено финальных купленных предметов.
        </p>

        <div v-else class="build-column__groups">
          <section
            v-for="group in actualGroups"
            :key="group.key"
            class="build-group"
            :aria-label="group.label"
          >
            <h4 class="build-group__label">
              <CategoryIcon v-if="group.slotIcon" :name="group.slotIcon" :size="14" />
              {{ group.label }} ({{ group.items.length }})
            </h4>
            <ul class="build-group__list">
              <li v-for="owned in group.items" :key="owned.item.id">
                <ItemCard
                  heading-tag="h5"
                  :item="owned.item"
                  :status="owned.status"
                  :pick-rate-pct="owned.pickRatePct"
                  :win-rate="owned.metaWinRate"
                  :time-s="owned.boughtAtS"
                  time-label="куплен"
                  :note="owned.note"
                />
              </li>
            </ul>
          </section>
        </div>
      </section>
    </div>
  </section>
</template>

<style lang="scss" scoped>
.comparison {
  display: flex;
  flex-direction: column;
  gap: var(--space-lg);

  &__header {
    display: flex;
    flex-direction: column;
    gap: var(--space-sm);

    @include bp-md {
      flex-direction: row;
      align-items: flex-end;
      justify-content: space-between;
    }
  }

  &__title {
    font-family: var(--font-display);
    font-size: var(--text-xl);
    letter-spacing: 0.04em;
  }

  &__columns {
    display: grid;
    grid-template-columns: 1fr;
    gap: var(--space-lg);

    @include bp-lg {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
}

.view-switch {
  display: inline-flex;
  padding: 3px;
  margin: 0;
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
  align-self: flex-start;

  &__btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 30px;
    padding: 0 12px;
    font-size: var(--text-xs);
    font-weight: 600;
    line-height: 1;
    text-align: center;
    color: var(--color-text-secondary);
    background: transparent;
    border: 0;
    border-radius: var(--radius-xs);
    transition: background-color var(--transition-fast), color var(--transition-fast);
    @include focus-ring;

    &:hover {
      color: var(--color-text-primary);
    }

    &--active {
      color: var(--color-text-primary);
      background: var(--color-bg-elevated);
      box-shadow: inset 0 0 0 1px var(--color-border-strong);
    }
  }
}

.missed-strip {
  @include deadlock-panel;
  padding: var(--space-md) var(--space-lg);
  border-color: rgba(236, 151, 25, 0.34);
  background: linear-gradient(180deg, rgba(236, 151, 25, 0.07), var(--color-bg-surface));

  &__title {
    font-family: var(--font-display);
    font-size: var(--text-base);
    letter-spacing: 0.05em;
    color: var(--color-weapon-light);
    margin-bottom: var(--space-sm);
  }

  &__list {
    display: grid;
    grid-template-columns: 1fr;
    gap: var(--space-sm);

    @include bp-md {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
}

.build-column {
  @include deadlock-panel;
  padding: var(--space-lg);
  display: flex;
  flex-direction: column;
  gap: var(--space-md);

  &--optimal {
    border-top: 2px solid var(--color-soul);
  }

  &--actual {
    border-top: 2px solid var(--color-border-strong);
  }

  &__header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-sm);
    padding-bottom: var(--space-sm);
    border-bottom: 1px solid var(--color-border-subtle);
  }

  &__title {
    font-family: var(--font-display);
    font-size: var(--text-base);
    letter-spacing: 0.05em;
  }

  &__budget {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    @include tabular-nums;
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--color-soul);
  }

  &__groups {
    display: flex;
    flex-direction: column;
    gap: var(--space-md);
  }

  &__empty {
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
}

.build-group {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);

  &__label {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: var(--text-xs);
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--color-text-muted);
  }

  &__list {
    display: flex;
    flex-direction: column;
    gap: var(--space-xs);
  }
}

.order-timeline {
  display: flex;
  flex-direction: column;
  gap: var(--space-lg);
}

.order-stage {
  @include deadlock-panel;
  padding: var(--space-md);
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);

  &__title {
    font-size: var(--text-xs);
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--color-weapon-light);
    padding-bottom: var(--space-xs);
    border-bottom: 1px solid var(--color-border-subtle);
  }

  &__list {
    display: grid;
    grid-template-columns: 1fr;
    gap: var(--space-xs);

    @include bp-lg {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
}

.order-step {
  display: grid;
  grid-template-columns: 32px 42px minmax(0, 1fr);
  gap: var(--space-xs);
  align-items: center;
  padding: var(--space-xs) var(--space-sm);
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border-subtle);
  border-left-width: 3px;
  border-radius: var(--radius-sm);

  &--weapon {
    border-left-color: var(--color-weapon);
  }

  &--vitality {
    border-left-color: var(--color-vitality);
  }

  &--spirit {
    border-left-color: var(--color-spirit);
  }

  &--bought {
    background: rgba(123, 186, 29, 0.07);
  }

  &__num {
    @include tabular-nums;
    font-size: var(--text-xs);
    font-weight: 700;
    color: var(--color-text-muted);
    text-align: center;
  }

  &__art-wrap {
    display: grid;
    place-items: center;
    width: 40px;
    height: 40px;
    border-radius: var(--radius-xs);
    background: var(--color-bg-inset);
    border: 1px solid var(--color-border-subtle);
    overflow: hidden;
  }

  &__art {
    width: 38px;
    height: 38px;
    object-fit: cover;
  }

  &__body {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  &__head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }

  &__name {
    font-size: var(--text-sm);
    color: var(--color-text-primary);
  }

  &__tag {
    padding: 1px 6px;
    font-size: 0.65rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    border-radius: var(--radius-xs);
    background: var(--color-bg-inset);
    color: var(--color-text-secondary);
    border: 1px solid var(--color-border-subtle);

    &--upgrade {
      color: var(--color-weapon-light);
      border-color: rgba(236, 151, 25, 0.35);
    }

    &--temporary {
      color: var(--color-spirit-light);
      border-color: rgba(206, 144, 255, 0.35);
    }
  }

  &__status {
    font-size: 0.68rem;
    font-weight: 600;

    &--bought {
      color: var(--color-vitality-light);
    }
  }

  &__meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    font-size: var(--text-xs);
    color: var(--color-text-muted);
    @include tabular-nums;
  }

  &__cost {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    font-weight: 700;
    color: var(--color-soul);
  }

  &__chain {
    color: var(--color-text-secondary);
  }

  &__replace {
    color: var(--color-status-danger);
  }

  &__reason {
    font-size: var(--text-xs);
    color: var(--color-text-secondary);
    line-height: 1.3;
  }
}
</style>
