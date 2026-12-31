<script setup lang="ts">
withDefaults(
  defineProps<{
    as?: 'section' | 'article' | 'aside' | 'div'
    title?: string
    subtitle?: string
    caption?: string
    headingId?: string
    headingTag?: 'h2' | 'h3'
    padding?: 'sm' | 'md'
    tone?: 'default' | 'accent' | 'soul'
  }>(),
  {
    as: 'section',
    title: undefined,
    subtitle: undefined,
    caption: undefined,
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
    :class="[
      `ui-panel--pad-${padding}`,
      `ui-panel--${tone}`,
      {
        'ui-panel--captioned': Boolean(caption),
      },
    ]"
    :aria-labelledby="headingId"
  >
    <span v-if="caption" class="ui-panel__caption" :title="caption">
      {{ caption }}
    </span>

    <header v-if="title || $slots.actions" class="ui-panel__header">
      <div v-if="title || subtitle" class="ui-panel__titles">
        <component :is="headingTag" v-if="title" :id="headingId" class="ui-panel__title">
          {{ title }}
        </component>
        <p v-if="subtitle" class="ui-panel__subtitle">
          {{ subtitle }}
        </p>
      </div>
      <div v-if="$slots.actions" class="ui-panel__actions">
        <slot name="actions" />
      </div>
    </header>

    <slot />
  </component>
</template>

<style lang="scss" scoped>
.ui-panel {
  @include comic-panel(var(--shadow-ink-md));

  position: relative;
  display: flex;
  flex-direction: column;
  gap: var(--space-md);

  &--captioned {
    margin-top: var(--space-caption-clearance);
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

  &--captioned.ui-panel--pad-sm,
  &--captioned.ui-panel--pad-md {
    padding-top: calc(var(--space-md) + var(--space-2xs));
  }

  &--captioned.ui-panel--pad-md {
    @include bp-md {
      padding-top: calc(var(--space-lg) + var(--space-2xs));
    }
  }

  &--accent {
    border-top: 3px solid var(--color-border-brass);
  }

  &--soul {
    border-top: 3px solid var(--color-soul);
  }

  &__caption {
    @include caption-plate;

    position: absolute;
    top: -12px;
    left: 14px;
    max-width: calc(100% - 28px);
    overflow: hidden;
    text-overflow: ellipsis;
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

  &__title {
    @include type-section-title;
  }

  &__subtitle {
    font-size: var(--text-sm);
    line-height: 1.45;
    color: var(--color-text-muted);
  }

  &__actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-xs);
    min-width: 0;
    max-width: 100%;
  }
}
</style>
