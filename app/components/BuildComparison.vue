<script setup lang="ts">
import type {
  ActualBuildItem,
  BuildStage,
  ItemSlotType,
  RecommendedItem,
} from '~~/shared/types/deadlock'
import { formatSlotLabel, formatSoulsExact, formatStageLabel } from '~/utils/formatters'

const props = withDefaults(
  defineProps<{
    actualBuild: ActualBuildItem[]
    recommendedBuild: RecommendedItem[]
    missedHighImpactItems: RecommendedItem[]
    initialGroupMode?: 'category' | 'stage'
  }>(),
  {
    initialGroupMode: 'category',
  },
)

const emit = defineEmits<{
  'update:groupMode': [mode: 'category' | 'stage']
}>()

const groupMode = ref<'category' | 'stage'>(props.initialGroupMode)

watch(
  () => props.initialGroupMode,
  (val) => {
    groupMode.value = val
  },
)

function setGroupMode(mode: 'category' | 'stage') {
  groupMode.value = mode
  emit('update:groupMode', mode)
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
            :matchup-win-rate="entry.matchupWinRate"
            :upgrades-from="entry.upgradesFrom"
            :note="entry.reasons[0]"
          />
        </li>
      </ul>
    </aside>

    <!-- Side-by-side comparison -->
    <div class="comparison__columns">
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
</style>
