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

const groupModeModel = computed({
  get: () => groupMode.value,
  set: (val: string) => {
    const mode = (val === 'stage' || val === 'order'
      ? val
      : 'category') as GroupMode
    groupMode.value = mode
    emit('update:groupMode', mode)
  },
})

const groupModeOptions = computed(() => {
  const opts = [
    { value: 'category', label: 'По веткам' },
    { value: 'stage', label: 'По стадиям' },
  ]
  if (props.purchaseOrder.length > 0) {
    opts.push({ value: 'order', label: 'Закупка от 800' })
  }
  return opts
})

const purchaseStages: Array<{ key: PurchaseStepStage, label: string }> = [
  { key: 'lane', label: 'Старт линии (800)' },
  { key: 'early_mid', label: 'Ранний мид' },
  { key: 'mid', label: 'Мидгейм' },
  { key: 'late', label: 'Лейт' },
]

const purchaseStageGroups = computed(() =>
  purchaseStages
    .map(st => ({
      ...st,
      steps: props.purchaseOrder.filter(s => s.stage === st.key),
    }))
    .filter(g => g.steps.length > 0),
)

function formatStepAction(action: PurchaseStep['action']): { label: string, tone: 'neutral' | 'accent' | 'spirit' } {
  if (action === 'upgrade')
    return { label: 'Апгрейд', tone: 'accent' }
  if (action === 'temporary')
    return { label: 'Временный', tone: 'spirit' }
  return { label: 'Покупка', tone: 'neutral' }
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
      .map(stage => ({
        key: stage,
        label: formatStageLabel(stage),
        slotIcon: null as ItemSlotType | null,
        items: props.recommendedBuild.filter(r => r.stage === stage),
      }))
      .filter(g => g.items.length > 0)
  }

  return categories
    .map(slot => ({
      key: slot,
      label: formatSlotLabel(slot),
      slotIcon: slot as ItemSlotType | null,
      items: props.recommendedBuild
        .filter(r => r.item.slotType === slot)
        .sort((a, b) => b.item.cost - a.item.cost),
    }))
    .filter(g => g.items.length > 0)
})

const actualGroups = computed(() => {
  if (groupMode.value === 'stage') {
    return stages
      .map(stage => ({
        key: stage,
        label: formatStageLabel(stage),
        slotIcon: null as ItemSlotType | null,
        items: props.actualBuild.filter(a => a.stage === stage),
      }))
      .filter(g => g.items.length > 0)
  }

  return categories
    .map(slot => ({
      key: slot,
      label: formatSlotLabel(slot),
      slotIcon: slot as ItemSlotType | null,
      items: props.actualBuild
        .filter(a => a.item.slotType === slot)
        .sort((a, b) => b.item.cost - a.item.cost),
    }))
    .filter(g => g.items.length > 0)
})
</script>

<template>
  <section class="comparison" aria-labelledby="build-comparison-heading">
    <header class="comparison__header">
      <h2 id="build-comparison-heading" class="comparison__title">
        Сравнение билда
      </h2>

      <UiSegmented
        v-model="groupModeModel"
        class="view-switch"
        :options="groupModeOptions"
        legend="Группировка предметов"
        size="sm"
      />
    </header>

    <!-- Missed high-impact strip -->
    <UiPanel
      v-if="missedHighImpactItems.length > 0"
      as="aside"
      title="Топ пропущенных предметов"
      heading-id="missed-heading"
      heading-tag="h3"
      tone="accent"
      padding="md"
    >
      <ul class="missed-list">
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
    </UiPanel>

    <!-- Step-by-step purchase progression -->
    <section
      v-if="groupMode === 'order' && purchaseStageGroups.length > 0"
      class="order-timeline"
      aria-label="Пошаговая закупка от 800 душ"
    >
      <UiPanel
        v-for="stageGroup in purchaseStageGroups"
        :key="stageGroup.key"
        :title="stageGroup.label"
        heading-tag="h3"
        padding="md"
      >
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
                alt=""
                aria-hidden="true"
                width="36"
                height="36"
                loading="lazy"
                decoding="async"
              >
              <CategoryIcon v-else :name="step.item.slotType" :size="18" />
            </div>

            <div class="order-step__body">
              <div class="order-step__head">
                <strong class="order-step__name">{{ step.item.name }}</strong>
                <UiBadge :tone="formatStepAction(step.action).tone">
                  {{ formatStepAction(step.action).label }}
                </UiBadge>
                <UiBadge v-if="step.wasBought" tone="good">
                  Куплен{{ step.boughtAtS !== null ? ` · ${formatDuration(step.boughtAtS)}` : '' }}
                </UiBadge>
              </div>

              <div class="order-step__meta">
                <span class="order-step__cost">
                  <SoulIcon :size="11" />
                  +{{ formatSoulsExact(step.incrementalCost) }}
                </span>
                <span>Всего: {{ formatSoulsExact(step.cumulativeSouls) }}</span>
                <span v-if="step.upgradesFrom" class="order-step__chain">
                  Из: {{ step.upgradesFrom.name }}
                </span>
                <span v-else-if="step.upgradesInto" class="order-step__chain">
                  → {{ step.upgradesInto }}
                </span>
                <span v-if="step.replacesTempItem" class="order-step__replace">
                  Продать: {{ step.replacesTempItem }}
                </span>
              </div>

              <p class="order-step__reason">
                {{ step.reason }}
              </p>
            </div>
          </li>
        </ol>
      </UiPanel>
    </section>

    <!-- Side-by-side comparison -->
    <div v-else class="comparison__columns">
      <UiPanel
        :title="`Рекомендуемый (${recommendedBuild.length})`"
        heading-id="optimal-col-heading"
        heading-tag="h3"
        tone="soul"
      >
        <template #actions>
          <span class="build-budget">
            <SoulIcon :size="12" />
            {{ formatSoulsExact(recommendedTotalCost) }}
          </span>
        </template>

        <div class="build-groups">
          <section
            v-for="group in recommendedGroups"
            :key="group.key"
            class="build-group"
            :aria-label="group.label"
          >
            <h4 class="build-group__label">
              <CategoryIcon v-if="group.slotIcon" :name="group.slotIcon" :size="13" />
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
      </UiPanel>

      <UiPanel
        :title="`Твой билд (${actualBuild.length})`"
        heading-id="actual-col-heading"
        heading-tag="h3"
      >
        <template #actions>
          <span class="build-budget">
            <SoulIcon :size="12" />
            {{ formatSoulsExact(actualTotalCost) }}
          </span>
        </template>

        <p v-if="actualBuild.length === 0" class="build-empty">
          В метаданных матча не найдено финальных купленных предметов.
        </p>

        <div v-else class="build-groups">
          <section
            v-for="group in actualGroups"
            :key="group.key"
            class="build-group"
            :aria-label="group.label"
          >
            <h4 class="build-group__label">
              <CategoryIcon v-if="group.slotIcon" :name="group.slotIcon" :size="13" />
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
      </UiPanel>
    </div>
  </section>
</template>

<style lang="scss" scoped>
.comparison {
  display: flex;
  flex-direction: column;
  gap: var(--space-md);

  &__header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-sm);
  }

  &__title {
    font-family: var(--font-display);
    font-size: var(--text-lg);
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  &__columns {
    display: grid;
    grid-template-columns: 1fr;
    gap: var(--space-md);

    @container workspace-main (min-width: 720px) {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
}

.missed-list {
  display: grid;
  grid-template-columns: 1fr;
  gap: var(--space-xs);

  @container workspace-main (min-width: 660px) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.build-budget {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2xs);

  @include tabular-nums;

  font-size: var(--text-xs);
  font-weight: 600;
  color: var(--color-soul);
}

.build-empty {
  font-size: var(--text-sm);
  color: var(--color-text-muted);
}

.build-groups {
  display: flex;
  flex-direction: column;
  gap: var(--space-md);
}

.build-group {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);

  &__label {
    @include eyebrow-label;

    display: inline-flex;
    align-items: center;
    gap: var(--space-2xs);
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
  gap: var(--space-md);
}

.order-stage__list {
  display: grid;
  grid-template-columns: 1fr;
  gap: var(--space-xs);

  @container workspace-main (min-width: 660px) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.order-step {
  display: grid;
  grid-template-columns: 28px 38px minmax(0, 1fr);
  gap: var(--space-xs);
  align-items: center;
  padding: var(--space-xs) var(--space-sm);
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border-subtle);
  border-left-width: 3px;
  border-radius: var(--radius-xs);

  @include category-accent(border-left-color);

  &--bought {
    background: var(--color-vitality-soft);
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
    width: 38px;
    height: 38px;
    border-radius: var(--radius-xs);
    background: var(--color-bg-inset);
    border: 1px solid var(--color-border-subtle);
    overflow: hidden;
  }

  &__art {
    width: 36px;
    height: 36px;
    object-fit: cover;
  }

  &__body {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-2xs);
  }

  &__head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2xs);
  }

  &__name {
    font-size: var(--text-sm);
    color: var(--color-text-primary);
  }

  &__meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-xs);
    font-size: var(--text-xs);
    color: var(--color-text-muted);

    @include tabular-nums;
  }

  &__cost {
    display: inline-flex;
    align-items: center;
    gap: var(--space-3xs);
    font-weight: 600;
    color: var(--color-soul);
  }

  &__chain {
    color: var(--color-text-secondary);
  }

  &__replace {
    color: var(--color-status-danger-light);
  }

  &__reason {
    font-size: var(--text-xs);
    color: var(--color-text-secondary);
    line-height: 1.4;
  }
}
</style>
