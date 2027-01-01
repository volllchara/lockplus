<script setup lang="ts">
import type {
  ActualBuildItem,
  BuildStage,
  PurchaseStep,
  PurchaseStepStage,
  RecommendedItem,
  SpecialOwnedItem,
} from '~~/shared/types/deadlock'
import { Info } from '@lucide/vue'
import { formatDuration, formatSoulsExact, formatStageLabel } from '~/utils/formatters'

export type BuildGroupMode = 'stage' | 'order'

const props = withDefaults(
  defineProps<{
    actualBuild: ActualBuildItem[]
    recommendedBuild: RecommendedItem[]
    purchaseOrder?: PurchaseStep[]
    missedHighImpactItems: RecommendedItem[]
    specialItems?: SpecialOwnedItem[]
    isBrawlMode?: boolean
    headingId?: string
  }>(),
  {
    purchaseOrder: () => [],
    specialItems: () => [],
    isBrawlMode: false,
    headingId: 'build-comparison-heading',
  },
)

const { t } = useI18n()

const groupMode = defineModel<BuildGroupMode>('groupMode', { default: 'stage' })

const groupModeOptions = computed<Array<{ value: BuildGroupMode, label: string }>>(() => {
  const opts: Array<{ value: BuildGroupMode, label: string }> = [
    {
      value: 'stage',
      label: t('build.comparison.modeStage'),
    },
  ]
  if (props.purchaseOrder.length > 0) {
    opts.push({
      value: 'order',
      label: props.isBrawlMode
        ? t('build.comparison.modeOrderBrawl')
        : t('build.comparison.modeOrderNormal'),
    })
  }
  return opts
})

const purchaseStages = computed<Array<{ key: PurchaseStepStage, label: string }>>(() => [
  {
    key: 'lane',
    label: props.isBrawlMode
      ? t('build.comparison.stageLaneBrawl')
      : t('build.comparison.stageLaneNormal'),
  },
  {
    key: 'early_mid',
    label: t('build.comparison.stageEarlyMid'),
  },
  {
    key: 'mid',
    label: t('build.comparison.stageMid'),
  },
  {
    key: 'late',
    label: t('build.comparison.stageLate'),
  },
])

const purchaseStageGroups = computed(() =>
  purchaseStages.value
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

function formatSpecialKindLabel(entry: SpecialOwnedItem): string {
  if (entry.item.tier >= 5)
    return t('build.comparison.specialTier5')
  if (entry.isCorrupted)
    return t('build.comparison.specialCorrupted')
  return t('build.comparison.specialEvent')
}

function formatStepAction(action: PurchaseStep['action']): { label: string, tone: 'neutral' | 'accent' | 'spirit' } {
  if (action === 'upgrade') {
    return {
      label: t('build.comparison.actionUpgrade'),
      tone: 'accent',
    }
  }
  if (action === 'temporary') {
    return {
      label: t('build.comparison.actionTemporary'),
      tone: 'spirit',
    }
  }
  return {
    label: t('build.comparison.actionBuy'),
    tone: 'neutral',
  }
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
        <span class="build-comparison__eyebrow">{{ t('build.comparison.eyebrow') }}</span>
        <div class="build-comparison__title-row">
          <h2 :id="headingId" class="build-comparison__title">
            {{ t('build.comparison.title') }}
          </h2>
          <UiPopover :label="t('build.comparison.legendAria')" size="sm">
            <template #trigger>
              <Info :size="14" :stroke-width="2" aria-hidden="true" />
            </template>
            <p class="build-comparison__legend-text">
              <strong>{{ t('build.comparison.legendWpaTitle') }}</strong>{{ t('build.comparison.legendWpaBody') }}
            </p>
          </UiPopover>
        </div>
      </div>

      <UiSegmented
        v-if="groupModeOptions.length > 1"
        v-model="groupMode"
        :options="groupModeOptions"
        :legend="t('build.comparison.groupModeLegend')"
        size="sm"
      />
    </header>

    <!-- Compact Priority Strip of Missed High-Impact Items (avoids duplicating full cards) -->
    <UiPanel
      v-if="missedHighImpactItems.length > 0"
      :title="t('build.comparison.missedTitle')"
      :caption="t('build.comparison.missedCaption')"
      heading-id="build-missed-heading"
      heading-tag="h3"
      tone="accent"
      padding="sm"
    >
      <ul class="build-missed-strip">
        <li
          v-for="entry in missedHighImpactItems.slice(0, 4)"
          :key="entry.item.id"
          class="build-missed-strip__item"
        >
          <ItemChip :item="entry.item" show-cost />
          <span v-if="entry.reasons[0]" class="build-missed-strip__reason">
            {{ entry.reasons[0] }}
          </span>
        </li>
      </ul>
    </UiPanel>

    <!-- Step-by-step purchase progression -->
    <section
      v-if="groupMode === 'order' && purchaseStageGroups.length > 0"
      class="build-timeline"
      :aria-label="isBrawlMode ? t('build.comparison.timelineAriaBrawl') : t('build.comparison.timelineAriaNormal')"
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
              { 'build-order-step--bought': step.wasBought },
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
                  {{ t('build.comparison.boughtBadge') }}{{ step.boughtAtS !== null ? ` · ${formatDuration(step.boughtAtS)}` : '' }}
                </UiBadge>
              </div>

              <div class="build-order-step__meta">
                <span class="build-order-step__cost">
                  <SoulIcon :size="11" />
                  +{{ formatSoulsExact(step.incrementalCost) }}
                </span>
                <span>{{ t('build.comparison.totalSouls', { souls: formatSoulsExact(step.cumulativeSouls) }) }}</span>
                <span v-if="step.upgradesFrom" class="build-order-step__chain">
                  {{ t('build.comparison.upgradesFrom', { name: step.upgradesFrom.name }) }}
                </span>
                <span v-else-if="step.upgradesInto" class="build-order-step__chain">
                  -> {{ step.upgradesInto }}
                </span>
                <span v-if="step.replacesTempItem" class="build-order-step__replace">
                  {{ t('build.comparison.sellTemp', { name: step.replacesTempItem }) }}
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
        :title="t('build.comparison.recommendedTitle', { count: recommendedBuild.length })"
        :caption="t('build.comparison.recommendedCaption')"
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
          {{ t('build.comparison.recommendedEmpty') }}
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
                  :time-label="t('build.comparison.avgTimeLabel')"
                  :upgrades-from="rec.upgradesFrom"
                  :note="rec.reasons.join(' · ')"
                />
              </li>
            </ul>
          </section>
        </div>
      </UiPanel>

      <UiPanel
        :title="t('build.comparison.actualTitle', { count: actualBuild.length })"
        :caption="t('build.comparison.actualCaption')"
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
          {{ t('build.comparison.actualEmpty') }}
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
                  :time-label="t('build.comparison.boughtTimeLabel')"
                  :is-corrupted="owned.isCorrupted"
                  :note="owned.note"
                />
              </li>
            </ul>
          </section>
        </div>
      </UiPanel>
    </div>

    <!-- Isolated Holiday / Broker / Street Brawl Tier V Items Shelf -->
    <UiPanel
      v-if="specialItems.length > 0"
      :title="t('build.comparison.specialTitle')"
      :subtitle="t('build.comparison.specialSubtitle')"
      :caption="t('build.comparison.specialCaption')"
      heading-id="build-special-heading"
      heading-tag="h3"
      padding="sm"
    >
      <ul class="build-special-list">
        <li
          v-for="entry in specialItems"
          :key="`${entry.item.id}-${entry.boughtAtS}`"
          class="build-special-list__item"
        >
          <ItemChip :item="entry.item" :show-cost="entry.item.cost > 0" />
          <UiBadge variant="tag" tone="spirit" size="sm">
            {{ formatSpecialKindLabel(entry) }}
          </UiBadge>
          <span class="build-special-list__time">{{ formatDuration(entry.boughtAtS) }}</span>
        </li>
      </ul>
    </UiPanel>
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
    gap: var(--space-3xs);
  }

  &__title-row {
    display: inline-flex;
    align-items: center;
    gap: var(--space-xs);
  }

  &__legend-text {
    margin: 0;
    font-size: var(--text-xs);
    line-height: 1.45;
    color: var(--color-text-secondary);
  }

  &__eyebrow {
    @include eyebrow-label;
  }

  &__title {
    @include type-section-title;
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

.build-missed-strip {
  display: grid;
  grid-template-columns: 1fr;
  gap: var(--space-xs);

  @container (min-width: 660px) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  &__item {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-xs);
    padding: var(--space-xs) var(--space-sm);
    background: var(--color-bg-elevated);
    border: 1px solid var(--color-border-default);
    border-radius: var(--radius-xs);
  }

  &__reason {
    font-size: var(--text-xs);
    color: var(--color-text-secondary);
    line-height: 1.35;
  }
}

.build-special-list {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-xs);

  &__item {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2xs);
    padding: var(--space-3xs) var(--space-xs);
    background: var(--color-bg-elevated);
    border: 1px solid var(--color-border-default);
    border-radius: var(--radius-xs);
  }

  &__time {
    @include tabular-nums;

    font-size: var(--text-2xs);
    color: var(--color-text-muted);
  }
}

.build-budget {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2xs);

  @include tabular-nums;

  padding: var(--space-3xs) var(--space-xs);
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
    @include type-card-title;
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
