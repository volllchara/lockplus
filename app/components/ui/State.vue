<script setup lang="ts">
withDefaults(
  defineProps<{
    kind?: 'loading' | 'error' | 'empty' | 'info'
    title?: string
    description?: string
    headingTag?: 'h1' | 'h2' | 'h3'
    skeletonLines?: number
    skeletonVariant?: 'lines' | 'overview' | 'workspace' | 'replay' | 'player'
  }>(),
  {
    kind: 'info',
    title: undefined,
    description: undefined,
    headingTag: 'h2',
    skeletonLines: 3,
    skeletonVariant: 'lines',
  },
)
</script>

<template>
  <section
    class="ui-state"
    :class="[
      `ui-state--${kind}`,
      kind === 'loading' ? `ui-state--skel-${skeletonVariant}` : undefined,
    ]"
    :role="kind === 'error' ? 'alert' : kind === 'loading' ? 'status' : undefined"
  >
    <template v-if="kind === 'loading'">
      <div v-if="skeletonVariant === 'overview'" class="ui-state__overview" aria-hidden="true">
        <div class="ui-state__acts">
          <span v-for="idx in 3" :key="idx" class="ui-state__card" />
        </div>
        <span class="ui-state__chart" />
        <div class="ui-state__factions">
          <span class="ui-state__faction-col" />
          <span class="ui-state__faction-col" />
        </div>
      </div>

      <div v-else-if="skeletonVariant === 'workspace'" class="ui-state__workspace" aria-hidden="true">
        <span class="ui-state__tabs-row" />
        <div class="ui-state__cards-grid">
          <span v-for="idx in 4" :key="idx" class="ui-state__card" />
        </div>
        <span class="ui-state__chart" />
      </div>

      <div v-else-if="skeletonVariant === 'replay'" class="ui-state__replay" aria-hidden="true">
        <span class="ui-state__transport" />
        <div class="ui-state__replay-grid">
          <span class="ui-state__map" />
          <span class="ui-state__feed" />
        </div>
      </div>

      <div v-else-if="skeletonVariant === 'player'" class="ui-state__player" aria-hidden="true">
        <span class="ui-state__player-card" />
        <div class="ui-state__player-kpis">
          <span v-for="idx in 3" :key="idx" class="ui-state__player-kpi" />
        </div>
        <div class="ui-state__player-insights">
          <span class="ui-state__player-insight" />
          <span class="ui-state__player-insight" />
        </div>
        <div class="ui-state__player-rows">
          <span v-for="idx in 6" :key="idx" class="ui-state__player-row" />
        </div>
      </div>

      <div v-else class="ui-state__skeleton" aria-hidden="true">
        <span
          v-for="idx in skeletonLines"
          :key="idx"
          class="ui-state__bar"
          :class="{ 'ui-state__bar--short': idx === skeletonLines }"
        />
      </div>
      <p v-if="title" class="ui-state__loading-text">
        {{ title }}
      </p>
      <span v-else class="sr-only">Загрузка...</span>
    </template>

    <template v-else>
      <div v-if="$slots.icon" class="ui-state__icon" aria-hidden="true">
        <slot name="icon" />
      </div>
      <div class="ui-state__body">
        <component :is="headingTag" v-if="title" class="ui-state__title">
          {{ title }}
        </component>
        <p v-if="description" class="ui-state__desc">
          {{ description }}
        </p>
      </div>
      <div v-if="$slots.actions" class="ui-state__actions">
        <slot name="actions" />
      </div>
    </template>
  </section>
</template>

<style lang="scss" scoped>
.ui-state {
  @include comic-panel(var(--shadow-ink-md));

  padding: var(--space-lg);
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: var(--space-sm);

  &--error {
    border-top: 3px solid var(--color-status-danger);
  }

  &--info {
    flex-flow: row wrap;
    text-align: left;
    padding: var(--space-md) var(--space-lg);
    border-left: 3px solid var(--color-border-brass);
  }

  &--loading {
    align-items: stretch;
    text-align: left;
    gap: var(--space-md);
  }

  &--skel-overview {
    min-height: 760px;
  }

  &--skel-workspace {
    min-height: 620px;
  }

  &--skel-replay {
    min-height: 520px;
  }

  &--skel-player {
    min-height: 680px;
  }

  &__icon {
    display: inline-flex;
    color: var(--color-brass-text);
    flex-shrink: 0;
  }

  &__body {
    display: flex;
    flex-direction: column;
    gap: var(--space-2xs);
  }

  &__title {
    @include type-section-title;
  }

  &__desc {
    max-width: 54ch;
    font-size: var(--text-sm);
    color: var(--color-text-secondary);
  }

  &__actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-xs);
    margin-top: var(--space-2xs);
  }

  &__skeleton {
    display: flex;
    flex-direction: column;
    gap: var(--space-sm);
  }

  &__bar,
  &__card,
  &__chart,
  &__faction-col,
  &__tabs-row,
  &__transport,
  &__map,
  &__feed,
  &__player-card,
  &__player-kpi,
  &__player-insight,
  &__player-row {
    display: block;
    border-radius: var(--radius-xs);
    border: var(--border-ink-thin);
    background:
      radial-gradient(var(--halftone-dot) 1px, transparent 1px),
      linear-gradient(
        90deg,
        var(--color-bg-elevated) 25%,
        var(--color-bg-hover) 50%,
        var(--color-bg-elevated) 75%
      );
    background-size: 8px 8px, 200% 100%;
    animation: ui-shimmer 1.5s ease-in-out infinite;
  }

  &__bar {
    height: 14px;
    width: 100%;

    &--short {
      width: 58%;
    }
  }

  &__overview,
  &__workspace,
  &__replay,
  &__player {
    display: flex;
    flex-direction: column;
    gap: var(--space-md);
    flex: 1;
  }

  &__player-card {
    height: 112px;
  }

  &__player-kpis {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-xs);

    @include bp-sm {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }

  &__player-kpi {
    height: 76px;
  }

  &__player-insights {
    display: grid;
    grid-template-columns: 1fr;
    gap: var(--space-md);

    @include bp-lg {
      grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr);
    }
  }

  &__player-insight {
    height: 220px;
  }

  &__player-rows {
    display: flex;
    flex-direction: column;
    gap: var(--space-xs);
  }

  &__player-row {
    height: 64px;
  }

  &__acts {
    display: grid;
    grid-template-columns: 1fr;
    gap: var(--space-sm);

    @include bp-md {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }

  &__card {
    height: 156px;
  }

  &__chart {
    height: 220px;
  }

  &__factions {
    display: grid;
    grid-template-columns: 1fr;
    gap: var(--space-md);
    flex: 1;

    @include bp-md {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  &__faction-col {
    min-height: 260px;
  }

  &__tabs-row {
    height: var(--control-md);
    width: 68%;
  }

  &__cards-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
    gap: var(--space-sm);
  }

  &__transport {
    height: 44px;
  }

  &__replay-grid {
    display: grid;
    grid-template-columns: 1fr;
    gap: var(--space-md);
    flex: 1;

    @include bp-lg {
      grid-template-columns: minmax(0, 420px) minmax(0, 1fr);
    }
  }

  &__map {
    min-height: 360px;
  }

  &__feed {
    min-height: 360px;
  }

  &__loading-text {
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    color: var(--color-text-muted);
  }
}

@keyframes ui-shimmer {
  0% {
    background-position: 0 0, 200% 0;
  }

  100% {
    background-position: 0 0, -200% 0;
  }
}
</style>
