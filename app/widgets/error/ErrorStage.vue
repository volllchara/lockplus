<script setup lang="ts">
defineProps<{
  statusCode: number
  title: string
  description?: string
}>()

const { t } = useI18n()
</script>

<template>
  <div class="container error-stage">
    <section
      class="error-card"
      aria-labelledby="error-page-title"
    >
      <span class="error-card__caption" aria-hidden="true">
        {{ t('http.caption', { statusCode }) }}
      </span>

      <div class="error-card__bg" aria-hidden="true">
        <span class="error-card__halftone" />
        <div class="error-card__ritual">
          <span class="error-card__ring error-card__ring--outer" />
          <span class="error-card__ring error-card__ring--inner" />
        </div>
      </div>

      <div class="error-card__body">
        <p class="error-card__code" aria-hidden="true">
          {{ statusCode }}
        </p>

        <div class="error-card__divider" aria-hidden="true">
          <span class="error-card__rule" />
          <svg class="error-card__emblem" viewBox="0 0 64 14" width="64" height="14" fill="none">
            <path d="M2 7h18M44 7h18" stroke="currentColor" stroke-width="1" stroke-opacity="0.55" />
            <circle cx="23" cy="7" r="1.4" fill="currentColor" />
            <circle cx="41" cy="7" r="1.4" fill="currentColor" />
            <path d="M32 1.5L37.5 7L32 12.5L26.5 7Z" stroke="currentColor" stroke-width="1.3" />
            <circle cx="32" cy="7" r="1.6" fill="currentColor" />
          </svg>
          <span class="error-card__rule error-card__rule--right" />
        </div>

        <h1 id="error-page-title" class="error-card__title">
          <span class="sr-only">{{ t('http.stageSrPrefix', { statusCode }) }}</span>{{ title }}
        </h1>

        <p v-if="description" class="error-card__desc">
          {{ description }}
        </p>

        <div class="error-card__actions">
          <slot name="actions" />
        </div>
      </div>
    </section>
  </div>
</template>

<style lang="scss" scoped>
.error-stage {
  flex: 1;
  display: grid;
  place-items: center;
  padding-block: var(--space-md);

  @include bp-md {
    padding-block: var(--space-xl);
  }
}

.error-card {
  @include comic-panel(var(--shadow-ink-md));

  position: relative;
  width: 100%;
  max-width: 540px;
  margin-top: var(--space-caption-clearance);
  border-top: 3px solid var(--color-border-brass);

  &__caption {
    @include caption-plate;

    position: absolute;
    top: -12px;
    left: 14px;
    z-index: 2;
  }

  &__bg {
    position: absolute;
    inset: 0;
    z-index: 0;
    overflow: hidden;
    border-radius: inherit;
    pointer-events: none;
  }

  &__halftone {
    position: absolute;
    inset: 0;
    opacity: 0.55;

    @include halftone-wash;
  }

  &__ritual {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    transform: translateY(-18%);
  }

  &__ring {
    grid-area: 1 / 1;
    mask-repeat: no-repeat;
    mask-position: center;
    mask-size: contain;

    &--outer {
      width: min(82%, 340px);
      aspect-ratio: 1;
      background-color: var(--color-border-brass);
      opacity: 0.12;
      mask-image: url('/game-assets/ornaments/brawl-sigil-outer.webp');
      animation: lock-spin 150s linear infinite;
    }

    &--inner {
      width: min(58%, 240px);
      aspect-ratio: 1;
      background-color: var(--color-text-muted);
      opacity: 0.1;
      mask-image: url('/game-assets/ornaments/brawl-sigil-inner.webp');
      animation: lock-spin 100s linear infinite reverse;
    }
  }

  &__body {
    position: relative;
    z-index: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: var(--space-sm);
    padding: calc(var(--space-lg) + var(--space-xs)) var(--space-md) var(--space-lg);

    @include bp-sm {
      padding: calc(var(--space-xl) + var(--space-xs)) var(--space-xl) var(--space-xl);
    }
  }

  &__code {
    font-family: var(--font-display);
    font-size: clamp(4.25rem, 16vw, 7.25rem);
    font-weight: 700;
    line-height: 0.9;
    letter-spacing: 0.05em;
    color: var(--color-text-primary);
    text-shadow:
      4px 4px 0 var(--color-ink-shadow),
      6px 6px 0 color-mix(in srgb, var(--color-border-brass) 45%, transparent);
    user-select: none;
  }

  &__divider {
    display: flex;
    align-items: center;
    width: min(100%, 260px);
    margin-block: var(--space-2xs);
  }

  &__rule {
    flex: 1;
    height: 1px;
    background: linear-gradient(
      90deg,
      transparent 0%,
      var(--color-border-brass) 100%
    );
    opacity: 0.65;

    &--right {
      background: linear-gradient(
        90deg,
        var(--color-border-brass) 0%,
        transparent 100%
      );
    }
  }

  &__emblem {
    flex-shrink: 0;
    color: var(--color-border-brass);
    opacity: 0.85;
  }

  &__title {
    @include type-page-title;
  }

  &__desc {
    max-width: 40ch;
    font-size: var(--text-sm);
    line-height: 1.55;
    color: var(--color-text-secondary);
  }

  &__actions {
    width: 100%;
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: var(--space-xs);
    margin-top: var(--space-xs);
    padding-top: var(--space-md);

    @include dashed-tear-line(top);
  }
}

@media (height <= 520px) {
  .error-stage {
    padding-block: var(--space-xs);
  }

  .error-card__body {
    gap: var(--space-xs);
    padding: var(--space-lg) var(--space-md) var(--space-md);
  }

  .error-card__code {
    font-size: clamp(3rem, 11vh, 4.5rem);
  }
}
</style>
