<script setup lang="ts">
withDefaults(
  defineProps<{
    as?: 'section' | 'article' | 'aside' | 'div'
    title?: string
    subtitle?: string
    headingId?: string
    headingTag?: 'h2' | 'h3'
    padding?: 'sm' | 'md' | 'lg'
    tone?: 'default' | 'accent' | 'danger' | 'soul'
  }>(),
  {
    as: 'section',
    title: undefined,
    subtitle: undefined,
    headingId: undefined,
    headingTag: 'h2',
    padding: 'md',
    tone: 'default',
  },
)
</script>

<template>
  <component
    :is="as"
    class="ui-panel"
    :class="[`ui-panel--pad-${padding}`, `ui-panel--${tone}`]"
    :aria-labelledby="headingId"
  >
    <header v-if="title || $slots.header || $slots.actions" class="ui-panel__header">
      <slot name="header">
        <div class="ui-panel__titles">
          <component :is="headingTag" :id="headingId" class="ui-panel__title">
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
  @include deadlock-panel;

  display: flex;
  flex-direction: column;
  gap: var(--space-md);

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

  &--accent {
    border-color: var(--color-weapon-border);
  }

  &--danger {
    border-color: var(--color-status-danger-border);
  }

  &--soul {
    border-top: 2px solid var(--color-soul);
  }

  &__header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-xs) var(--space-md);
  }

  &__titles {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  &__title {
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: 600;
    letter-spacing: 0.03em;
    color: var(--color-text-primary);
  }

  &__subtitle {
    font-size: var(--text-xs);
    color: var(--color-text-muted);
  }

  &__actions {
    display: flex;
    align-items: center;
    gap: var(--space-xs);
  }
}
</style>
