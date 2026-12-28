<script setup lang="ts">
import { ArrowUpRight, Moon, Search, Sun } from '@lucide/vue'

const route = useRoute()
const { theme, setTheme } = useTheme()
</script>

<template>
  <div class="site-shell chronicle-sheet">
    <div class="occult-backdrop" aria-hidden="true">
      <span class="occult-backdrop__sigil occult-backdrop__sigil--top" />
      <span class="occult-backdrop__sigil occult-backdrop__sigil--bottom" />
      <span class="occult-backdrop__chalk" />
    </div>

    <a class="skip-link" href="#main-content">Перейти к основному содержимому</a>

    <header class="site-header">
      <div class="container">
        <div class="site-header__bar">
          <NuxtLink class="brand" to="/" aria-label="LOCK+ - На главную">
            <span class="brand__title">LOCK<span class="brand__plus">+</span></span>
          </NuxtLink>

          <div class="site-header__actions">
            <div class="theme-switch" role="group" aria-label="Оформление издания">
              <button
                type="button"
                class="theme-switch__btn"
                :class="{ 'theme-switch__btn--active': theme === 'noir' }"
                :aria-pressed="theme === 'noir'"
                aria-label="Полночная тушь"
                title="Полночная тушь (тёмная)"
                @click="setTheme('noir')"
              >
                <Moon :size="13" :stroke-width="2.1" aria-hidden="true" />
              </button>
              <button
                type="button"
                class="theme-switch__btn"
                :class="{ 'theme-switch__btn--active': theme === 'broadsheet' }"
                :aria-pressed="theme === 'broadsheet'"
                aria-label="Утренний вестник"
                title="Утренний вестник (светлая)"
                @click="setTheme('broadsheet')"
              >
                <Sun :size="13" :stroke-width="2.1" aria-hidden="true" />
              </button>
            </div>

            <nav v-if="route.path !== '/'" class="site-nav" aria-label="Основная навигация">
              <UiButton to="/" variant="secondary" size="sm">
                <Search :size="14" :stroke-width="2.1" aria-hidden="true" />
                <span>Новый матч</span>
              </UiButton>
            </nav>
          </div>
        </div>
      </div>
      <div class="deco-rule" aria-hidden="true">
        <span class="deco-rule__line" />
        <svg class="deco-rule__emblem" viewBox="0 0 64 14" width="64" height="14" fill="none">
          <path d="M2 7h18M44 7h18" stroke="currentColor" stroke-width="1" stroke-opacity="0.55" />
          <circle cx="23" cy="7" r="1.4" fill="currentColor" />
          <circle cx="41" cy="7" r="1.4" fill="currentColor" />
          <path d="M32 1.5L37.5 7L32 12.5L26.5 7Z" stroke="currentColor" stroke-width="1.3" />
          <circle cx="32" cy="7" r="1.6" fill="currentColor" />
        </svg>
        <span class="deco-rule__line deco-rule__line--right" />
      </div>
    </header>

    <main id="main-content" class="site-main" tabindex="-1">
      <slot />
    </main>

    <footer class="site-footer">
      <div class="deco-rule" aria-hidden="true">
        <span class="deco-rule__line" />
        <svg class="deco-rule__emblem" viewBox="0 0 64 14" width="64" height="14" fill="none">
          <path d="M2 7h18M44 7h18" stroke="currentColor" stroke-width="1" stroke-opacity="0.55" />
          <circle cx="23" cy="7" r="1.4" fill="currentColor" />
          <circle cx="41" cy="7" r="1.4" fill="currentColor" />
          <path d="M32 1.5L37.5 7L32 12.5L26.5 7Z" stroke="currentColor" stroke-width="1.3" />
          <circle cx="32" cy="7" r="1.6" fill="currentColor" />
        </svg>
        <span class="deco-rule__line deco-rule__line--right" />
      </div>
      <div class="container">
        <div class="site-footer__bar">
          <strong class="site-footer__brand">LOCK<span class="site-footer__plus">+</span></strong>
          <a
            class="site-footer__link"
            href="https://deadlock-api.com"
            target="_blank"
            rel="noopener noreferrer"
          >
            <span>deadlock-api.com</span>
            <ArrowUpRight :size="12" :stroke-width="2" aria-hidden="true" />
          </a>
        </div>
      </div>
    </footer>
  </div>
</template>

<style lang="scss" scoped>
.site-shell {
  display: flex;
  flex-direction: column;
}

.occult-backdrop {
  position: fixed;
  inset: 0;
  z-index: 0;
  overflow: hidden;
  pointer-events: none;

  &__sigil {
    position: absolute;
    mask-repeat: no-repeat;
    mask-position: center;
    mask-size: contain;

    &--top {
      top: -190px;
      right: -180px;
      width: 620px;
      height: 620px;
      background-color: var(--color-border-brass);
      opacity: 0.07;
      mask-image: url('/game-assets/ornaments/play-sigil-backer.svg');
    }

    &--bottom {
      bottom: -230px;
      left: -210px;
      width: 600px;
      height: 600px;
      background-color: var(--color-text-muted);
      opacity: 0.07;
      mask-image: url('/game-assets/ornaments/brawl-sigil-outer.webp');
    }
  }

  &__chalk {
    display: none;
    position: absolute;
    right: 36px;
    bottom: 52px;
    width: 150px;
    height: 150px;
    background-color: var(--color-text-muted);
    opacity: 0.055;
    transform: rotate(-8deg);
    mask-image: url('/game-assets/ornaments/chalk-occult-2.webp');
    mask-repeat: no-repeat;
    mask-position: center;
    mask-size: contain;

    @include bp-lg {
      display: block;
    }
  }
}

.site-header {
  position: relative;
  z-index: 1;
  background: transparent;

  &__bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-xs) var(--space-sm);
    min-height: 54px;
    padding-block: var(--space-xs);

    @include bp-sm {
      gap: var(--space-sm) var(--space-md);
      min-height: 58px;
    }
  }

  &__actions {
    display: flex;
    align-items: center;
    gap: var(--space-xs);
    margin-left: auto;

    @include bp-sm {
      gap: var(--space-sm);
    }
  }
}

.brand {
  display: inline-flex;
  align-items: center;
  border-radius: var(--radius-xs);
  padding: var(--space-3xs) var(--space-2xs) var(--space-3xs) 0;

  @include focus-ring;

  &__title {
    font-family: var(--font-display);
    font-size: var(--text-xl);
    font-weight: 700;
    letter-spacing: 0.08em;
    line-height: 1;
    color: var(--color-text-primary);
  }

  &__plus {
    color: var(--color-border-brass);
  }
}

.theme-switch {
  display: inline-flex;
  align-items: center;
  padding: 2px;
  background: var(--color-bg-inset);
  border: var(--border-control);
  border-radius: var(--radius-sm);
  box-shadow: var(--shadow-ink-xs);

  &__btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: 28px;
    padding: 0 var(--space-xs);
    border: 1px solid transparent;
    border-radius: var(--radius-xs);
    background: transparent;
    color: var(--color-text-secondary);
    transition:
      background-color var(--transition-fast),
      color var(--transition-fast);

    @include focus-ring;

    &:hover:not(&--active) {
      color: var(--color-text-primary);
      background: var(--color-bg-hover);
    }

    &--active {
      background: var(--color-caption-bg);
      color: var(--color-caption-fg);
      border-color: var(--color-border-ink);
    }
  }
}

.site-main {
  position: relative;
  z-index: 1;
  flex: 1;
  display: flex;
  flex-direction: column;
  padding-block: var(--space-sm) var(--space-md);
  overflow-x: clip;

  @include bp-md {
    padding-block: var(--space-md) var(--space-lg);
  }

  &:focus {
    outline: none;
  }
}

.deco-rule {
  display: flex;
  align-items: center;
  width: 100%;
  height: 1px;
  overflow: visible;
  pointer-events: none;

  &__line {
    flex: 1;
    height: 1px;
    background: linear-gradient(
      90deg,
      transparent 0%,
      var(--color-border-subtle) 18%,
      var(--color-border-brass) 100%
    );
    opacity: 0.65;

    &--right {
      background: linear-gradient(
        90deg,
        var(--color-border-brass) 0%,
        var(--color-border-subtle) 82%,
        transparent 100%
      );
    }
  }

  &__emblem {
    flex-shrink: 0;
    color: var(--color-border-brass);
    opacity: 0.8;
  }
}

.site-footer {
  position: relative;
  z-index: 1;
  color: var(--color-text-muted);
  font-size: var(--text-xs);

  &__bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-xs) var(--space-md);
    padding-block: var(--space-sm);
  }

  &__brand {
    font-family: var(--font-display);
    letter-spacing: 0.08em;
    color: var(--color-text-primary);
  }

  &__plus {
    color: var(--color-border-brass);
  }

  &__link {
    display: inline-flex;
    align-items: center;
    gap: var(--space-3xs);
    font-family: var(--font-mono);
    font-size: var(--text-2xs);
    font-weight: 600;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--color-text-muted);
    border-radius: var(--radius-xs);
    transition: color var(--transition-fast);

    @include focus-ring;

    &:hover {
      color: var(--color-brass-text);
    }
  }
}
</style>
