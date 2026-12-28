<script setup lang="ts">
withDefaults(
  defineProps<{
    as?: 'section' | 'article' | 'aside' | 'div'
    title?: string
    subtitle?: string
    eyebrow?: string
    caption?: string
    headingId?: string
    headingTag?: 'h2' | 'h3'
    padding?: 'none' | 'sm' | 'md' | 'lg'
    variant?: 'framed' | 'ruled' | 'climax'
    tone?: 'default' | 'accent' | 'danger' | 'soul'
    halftone?: boolean
  }>(),
  {
    as: 'section',
    title: undefined,
    subtitle: undefined,
    eyebrow: undefined,
    caption: undefined,
    headingId: undefined,
    headingTag: 'h2',
    padding: 'md',
    variant: 'framed',
    tone: 'default',
    halftone: false,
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
      {
        'ui-panel--captioned': Boolean(caption),
        'ui-panel--halftone': halftone,
      },
    ]"
    :aria-labelledby="headingId"
  >
    <span v-if="caption" class="ui-panel__caption">
      {{ caption }}
    </span>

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
  position: relative;
  display: flex;
  flex-direction: column;
  gap: var(--space-md);

  &--framed {
    @include comic-panel(var(--shadow-ink-md));
  }

  &--climax {
    @include comic-panel(var(--shadow-ink-climax));

    border-top: 3px solid var(--color-border-brass);
  }

  &--ruled {
    background: transparent;
    border: 0;
    border-top: 4px double var(--color-border-default);
    border-radius: 0;
    box-shadow: none;
  }

  &--halftone:not(&--ruled) {
    background-image:
      linear-gradient(135deg, transparent 0%, var(--color-bg-surface) 58%),
      radial-gradient(var(--halftone-dot) 1.25px, transparent 1.25px);
    background-size: 100% 100%, 7px 7px;
  }

  &--captioned {
    margin-top: var(--space-caption-clearance);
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

  &--captioned.ui-panel--pad-sm,
  &--captioned.ui-panel--pad-md {
    padding-top: calc(var(--space-md) + 4px);
  }

  &--captioned.ui-panel--pad-md {
    @include bp-md {
      padding-top: calc(var(--space-lg) + 4px);
    }
  }

  &--ruled.ui-panel--pad-md,
  &--ruled.ui-panel--pad-sm,
  &--ruled.ui-panel--pad-lg {
    padding-inline: 0;
    padding-bottom: 0;
  }

  &--accent {
    border-top: 3px solid var(--color-border-brass);
  }

  &--danger {
    border-top: 3px solid var(--color-status-danger);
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
    border-bottom: 4px double var(--color-border-default);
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
    font-weight: 700;
    letter-spacing: 0.05em;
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
    min-width: 0;
    max-width: 100%;
  }
}
</style>
