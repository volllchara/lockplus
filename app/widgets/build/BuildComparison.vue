<script setup lang="ts">
import type {
  ActualBuildItem,
  BuildStage,
  PurchaseStep,
  PurchaseStepStage,
  RecommendedItem,
} from '~~/shared/types/deadlock'
import { formatDuration, formatSoulsExact, formatStageLabel } from '~/utils/formatters'

export type BuildGroupMode = 'stage' | 'order'

const props = withDefaults(
  defineProps<{
    actualBuild: ActualBuildItem[]
    recommendedBuild: RecommendedItem[]
    purchaseOrder?: PurchaseStep[]
    missedHighImpactItems: RecommendedItem[]
    initialGroupMode?: BuildGroupMode
    headingId?: string
  }>(),
  {
    purchaseOrder: () => [],
    initialGroupMode: 'stage',
    headingId: 'build-comparison-heading',
  },
)

const emit = defineEmits<{
  'update:groupMode': [mode: BuildGroupMode]
}>()

const groupMode = ref<BuildGroupMode>(props.initialGroupMode)

watch(
  () => props.initialGroupMode,
  (val) => {
    groupMode.value = val
  },
)

const groupModeModel = computed({
  get: () => groupMode.value,
  set: (val: string) => {
    const mode: BuildGroupMode = val === 'order'
      ? 'order'
      : 'stage'
    groupMode.value = mode
    emit('update:groupMode', mode)
  },
})

const groupModeOptions = computed(() => {
  const opts = [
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
      steps: props.purchaseOrder
        .filter(s => s.stage === st.key)
        .map(step => ({
          ...step,
          actionBadge: formatStepAction(step.action),
        })),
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

const recommendedTotalCost = computed(() =>
  props.recommendedBuild.reduce((sum, r) => sum + r.item.cost, 0),
)
const actualTotalCost = computed(() =>
  props.actualBuild.reduce((sum, a) => sum + a.item.cost, 0),
)

const recommendedGroups = computed(() =>
  stages
    .map(stage => ({
      key: stage,
      label: formatStageLabel(stage),
      items: props.recommendedBuild.filter(r => r.stage === stage),
    }))
    .filter(g => g.items.length > 0),
)

const actualGroups = computed(() =>
  stages
    .map(stage => ({
      key: stage,
      label: formatStageLabel(stage),
      items: props.actualBuild.filter(a => a.stage === stage),
    }))
    .filter(g => g.items.length > 0),
)
</script>

<template>
  <section class="build-comparison" :aria-labelledby="headingId">
    <header class="build-comparison__header">
      <div class="build-comparison__titles">
        <span class="build-comparison__eyebrow">CURIOSITY SHOP · АРСЕНАЛ</span>
        <h2 :id="headingId" class="build-comparison__title">
          Сравнение билда
        </h2>
      </div>

      <UiSegmented
        v-if="groupModeOptions.length > 1"
        v-model="groupModeModel"
        class="build-comparison__switch"
        :options="groupModeOptions"
        legend="Режим отображения билда"
        size="sm"
      />
    </header>

    <!-- Missed high-impact shelf -->
    <UiPanel
      v-if="missedHighImpactItems.length > 0"
      as="aside"
      title="Топ пропущенных предметов"
      caption="ДОБРАТЬ В ПЕРВУЮ ОЧЕРЕДЬ"
      heading-id="build-missed-heading"
      heading-tag="h3"
      tone="accent"
      padding="md"
    >
      <ul class="build-missed">
        <li
          v-for="entry in missedHighImpactItems.slice(0, 4)"
          :key="entry.item.id"
          class="build-missed__item"
        >
          <BuildItemCard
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
      class="build-timeline"
      aria-label="Пошаговая закупка от 800 душ"
    >
      <UiPanel
        v-for="stageGroup in purchaseStageGroups"
        :key="stageGroup.key"
        :title="stageGroup.label"
        heading-tag="h3"
        padding="md"
      >
        <ol class="build-timeline__list">
          <li
            v-for="step in stageGroup.steps"
            :key="`${step.step}-${step.item.id}`"
            class="build-order-step"
            :class="[
              `build-order-step--${step.item.slotType}`,
              step.wasBought ? 'build-order-step--bought' : 'build-order-step--missed',
            ]"
          >
            <span class="build-order-step__num">#{{ step.step }}</span>

            <div class="build-order-step__art-wrap">
              <img
                v-if="step.item.shopImage || step.item.image"
                class="build-order-step__art"
                :src="step.item.shopImage || step.item.image"
                alt=""
                aria-hidden="true"
                width="38"
                height="38"
                loading="lazy"
                decoding="async"
              >
              <CategoryIcon v-else :name="step.item.slotType" :size="18" on-hood />
            </div>

            <div class="build-order-step__body">
              <div class="build-order-step__head">
                <strong class="build-order-step__name">{{ step.item.name }}</strong>
                <UiBadge variant="tag" :tone="step.actionBadge.tone">
                  {{ step.actionBadge.label }}
                </UiBadge>
                <UiBadge v-if="step.wasBought" variant="tag" tone="good">
                  Куплен{{ step.boughtAtS !== null ? ` · ${formatDuration(step.boughtAtS)}` : '' }}
                </UiBadge>
              </div>

              <div class="build-order-step__meta">
                <span class="build-order-step__cost">
                  <SoulIcon :size="11" />
                  +{{ formatSoulsExact(step.incrementalCost) }}
                </span>
                <span>Всего: {{ formatSoulsExact(step.cumulativeSouls) }}</span>
                <span v-if="step.upgradesFrom" class="build-order-step__chain">
                  Из: {{ step.upgradesFrom.name }}
                </span>
                <span v-else-if="step.upgradesInto" class="build-order-step__chain">
                  -> {{ step.upgradesInto }}
                </span>
                <span v-if="step.replacesTempItem" class="build-order-step__replace">
                  Продать: {{ step.replacesTempItem }}
                </span>
              </div>

              <p class="build-order-step__reason">
                {{ step.reason }}
              </p>
            </div>
          </li>
        </ol>
      </UiPanel>
    </section>

    <!-- Side-by-side Curiosity Shop Shelves -->
    <div v-else class="build-comparison__columns">
      <UiPanel
        :title="`Рекомендуемый (${recommendedBuild.length})`"
        caption="ОПТИМАЛЬНЫЙ БИЛД"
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

        <p v-if="recommendedBuild.length === 0" class="build-empty">
          Недостаточно статистических данных для формирования рекомендуемого билда.
        </p>

        <div v-else class="build-groups">
          <section
            v-for="group in recommendedGroups"
            :key="group.key"
            class="build-group"
            :aria-label="group.label"
          >
            <h4 class="build-group__label">
              {{ group.label }} ({{ group.items.length }})
            </h4>
            <ul class="build-group__list">
              <li v-for="rec in group.items" :key="rec.item.id">
                <BuildItemCard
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
        caption="ФАКТИЧЕСКИЙ СЛОТ-ЛИСТ"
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
              {{ group.label }} ({{ group.items.length }})
            </h4>
            <ul class="build-group__list">
              <li v-for="owned in group.items" :key="owned.item.id">
                <BuildItemCard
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
.build-comparison {
  display: flex;
  flex-direction: column;
  gap: var(--space-md);

  &__header {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: var(--space-sm);
  }

  &__titles {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  &__eyebrow {
    @include eyebrow-label;
  }

  &__title {
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  &__columns {
    display: grid;
    grid-template-columns: 1fr;
    gap: var(--space-md);

    @container (min-width: 720px) {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
}

.build-missed {
  display: grid;
  grid-template-columns: 1fr;
  gap: var(--space-sm);

  @container (min-width: 660px) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    grid-auto-rows: 1fr;
  }

  &__item {
    display: grid;
  }
}

.build-budget {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2xs);

  @include tabular-nums;

  padding: 2px var(--space-xs);
  font-size: var(--text-xs);
  font-weight: 600;
  color: var(--color-soul-text);
  background: var(--color-bg-inset);
  border: 1px solid var(--color-border-default);
  border-radius: var(--radius-xs);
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
    padding-bottom: var(--space-3xs);
    border-bottom: 1px dashed var(--color-border-default);
  }

  &__list {
    display: flex;
    flex-direction: column;
    gap: var(--space-sm);
  }
}

.build-timeline {
  display: flex;
  flex-direction: column;
  gap: var(--space-md);

  &__list {
    display: grid;
    grid-template-columns: 1fr;
    gap: var(--space-sm);

    @container (min-width: 660px) {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
}

.build-order-step {
  display: grid;
  grid-template-columns: 28px 40px minmax(0, 1fr);
  gap: var(--space-xs);
  align-items: center;
  padding: var(--space-xs) var(--space-sm);
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border-default);
  border-left-width: 4px;
  border-radius: var(--radius-xs);

  @include category-accent(border-left-color);

  &--bought {
    border-right: 3px solid var(--color-vitality);
  }

  &__num {
    @include tabular-nums;

    font-family: var(--font-display);
    font-size: var(--text-sm);
    font-weight: 700;
    color: var(--color-brass-text);
    text-align: center;
  }

  &__art-wrap {
    display: grid;
    place-items: center;
    width: 40px;
    height: 40px;
    border-radius: var(--radius-xs);
    background: var(--color-art-well);
    border: var(--border-ink-thin);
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
    gap: var(--space-3xs);
  }

  &__head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2xs);
  }

  &__name {
    font-family: var(--font-display);
    font-size: var(--text-sm);
    font-weight: 700;
    letter-spacing: 0.03em;
    text-transform: uppercase;
    color: var(--color-text-primary);
  }

  &__meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-xs);
    font-size: var(--text-2xs);
    color: var(--color-text-muted);

    @include tabular-nums;
  }

  &__cost {
    display: inline-flex;
    align-items: center;
    gap: var(--space-3xs);
    font-weight: 600;
    color: var(--color-soul-text);
  }

  &__chain {
    color: var(--color-text-secondary);
    font-weight: 600;
  }

  &__replace {
    color: var(--color-danger-text);
    font-weight: 600;
  }

  &__reason {
    font-size: var(--text-xs);
    color: var(--color-text-secondary);
    line-height: 1.4;
  }
}
</style>
