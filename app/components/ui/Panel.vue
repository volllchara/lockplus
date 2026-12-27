<script setup lang="ts">
withDefaults(
  defineProps<{
    as?: 'section' | 'article' | 'aside' | 'div'
    title?: string
    subtitle?: string
    eyebrow?: string
    headingId?: string
    headingTag?: 'h2' | 'h3'
    padding?: 'none' | 'sm' | 'md' | 'lg'
    variant?: 'framed' | 'ruled'
    tone?: 'default' | 'accent' | 'danger' | 'soul'
  }>(),
  {
    as: 'section',
    title: undefined,
    subtitle: undefined,
    eyebrow: undefined,
    headingId: undefined,
    headingTag: 'h2',
    padding: 'md',
    variant: 'framed',
    tone: 'default',
  },
)
</script>

<template>
  <component
    :is="as"
    class="ui-panel"
    :class="[
      `ui-panel--${variant}`,
      `ui-panel--pad-${padding}`,
      `ui-panel--${tone}`,
    ]"
    :aria-labelledby="headingId"
  >
    <header v-if="title || $slots.header || $slots.actions" class="ui-panel__header">
      <slot name="header">
        <div v-if="title || eyebrow || subtitle" class="ui-panel__titles">
          <span v-if="eyebrow" class="ui-panel__eyebrow">{{ eyebrow }}</span>
          <component :is="headingTag" v-if="title" :id="headingId" class="ui-panel__title">
            {{ title }}
          </component>
          <p v-if="subtitle" class="ui-panel__subtitle">
            {{ subtitle }}
          </p>
        </div>
      </slot>
      <div v-if="$slots.actions" class="ui-panel__actions">
        <slot name="actions" />
      </div>
    </header>

    <slot />
  </component>
</template>

<style lang="scss" scoped>
.ui-panel {
  display: flex;
  flex-direction: column;
  gap: var(--space-md);

  &--framed {
    @include dossier-surface;
  }

  &--ruled {
    background: transparent;
    border: 0;
    border-top: 1px solid var(--color-border-default);
    border-radius: 0;
    box-shadow: none;
  }

  &--pad-none {
    padding: 0;
  }

  &--pad-sm {
    padding: var(--space-sm) var(--space-md);
  }

  &--pad-md {
    padding: var(--space-md);

    @include bp-md {
      padding: var(--space-lg);
    }
  }

  &--pad-lg {
    padding: var(--space-lg);

    @include bp-md {
      padding: var(--space-xl);
    }
  }

  &--ruled.ui-panel--pad-md,
  &--ruled.ui-panel--pad-sm,
  &--ruled.ui-panel--pad-lg {
    padding-inline: 0;
    padding-bottom: 0;
  }

  &--accent {
    border-top: 2px solid var(--color-weapon);
  }

  &--danger {
    border-top: 2px solid var(--color-status-danger);
  }

  &--soul {
    border-top: 2px solid var(--color-soul);
  }

  &__header {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: var(--space-xs) var(--space-md);
    padding-bottom: var(--space-xs);
    border-bottom: 1px solid var(--color-border-subtle);
  }

  &__titles {
    display: flex;
    flex-direction: column;
    gap: var(--space-3xs);
    min-width: 0;
  }

  &__eyebrow {
    @include eyebrow-label;
  }

  &__title {
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    line-height: 1.15;
    color: var(--color-text-primary);
  }

  &__subtitle {
    font-size: var(--text-xs);
    color: var(--color-text-muted);
  }

  &__actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-xs);
  }
}
</style>
