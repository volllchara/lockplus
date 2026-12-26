<script setup lang="ts">
withDefaults(
  defineProps<{
    kind?: 'loading' | 'error' | 'empty' | 'info'
    title?: string
    description?: string
    headingTag?: 'h1' | 'h2' | 'h3'
    skeletonLines?: number
  }>(),
  {
    kind: 'info',
    title: undefined,
    description: undefined,
    headingTag: 'h2',
    skeletonLines: 3,
  },
)
</script>

<template>
  <section
    class="ui-state"
    :class="`ui-state--${kind}`"
    :role="kind === 'error' ? 'alert' : undefined"
    :aria-live="kind === 'loading' ? 'polite' : undefined"
    :aria-busy="kind === 'loading' ? 'true' : undefined"
  >
    <template v-if="kind === 'loading'">
      <div class="ui-state__skeleton" aria-hidden="true">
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
  @include dossier-surface;

  padding: var(--space-lg);
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: var(--space-sm);

  &--error {
    border-top: 2px solid var(--color-status-danger);
  }

  &--info {
    flex-direction: row;
    text-align: left;
    padding: var(--space-md) var(--space-lg);
    border-left: 3px solid var(--color-weapon);
  }

  &--loading {
    align-items: stretch;
    text-align: left;
    gap: var(--space-md);
  }

  &__icon {
    display: inline-flex;
    color: var(--color-weapon-light);
    flex-shrink: 0;
  }

  &__body {
    display: flex;
    flex-direction: column;
    gap: var(--space-2xs);
  }

  &__title {
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--color-text-primary);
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

  &__bar {
    display: block;
    height: 12px;
    width: 100%;
    border-radius: var(--radius-xs);
    background: linear-gradient(
      90deg,
      var(--color-bg-elevated) 25%,
      var(--color-bg-hover) 50%,
      var(--color-bg-elevated) 75%
    );
    background-size: 200% 100%;
    animation: ui-shimmer 1.4s ease-in-out infinite;

    &--short {
      width: 58%;
    }
  }

  &__loading-text {
    font-size: var(--text-xs);
    color: var(--color-text-muted);
  }
}

@keyframes ui-shimmer {
  0% {
    background-position: 200% 0;
  }

  100% {
    background-position: -200% 0;
  }
}
</style>
