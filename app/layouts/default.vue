<script setup lang="ts">
import { ArrowUpRight, Moon, Search, Sun } from '@lucide/vue'

const route = useRoute()
const { theme, setTheme } = useTheme()
</script>

<template>
  <div class="site-shell chronicle-sheet">
    <a class="skip-link" href="#main-content">Перейти к основному содержимому</a>

    <header class="site-header">
      <div class="site-header__ticker">
        <div class="container">
          <div class="site-header__ticker-row">
            <span>CURSED APPLE CHRONICLE</span>
            <span class="site-header__ticker-sep" aria-hidden="true">//</span>
            <span>ПРЯМОЙ АНАЛИЗАТОР МАТЧЕЙ DEADLOCK</span>
            <span class="site-header__ticker-edition">ИЗДАНИЕ 1949 · АРХИВ БИЛДОВ И УГРОЗ</span>
          </div>
        </div>
      </div>

      <div class="container">
        <div class="site-header__bar">
          <NuxtLink class="brand" to="/" aria-label="LOCK+ - На главную">
            <span class="brand__seal" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none">
                <circle cx="12" cy="12" r="9.5" stroke="currentColor" stroke-width="1.8" />
                <circle cx="12" cy="12" r="5" fill="currentColor" />
                <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3" stroke="currentColor" stroke-width="1.8" />
              </svg>
            </span>
            <span class="brand__copy">
              <span class="brand__title">LOCK<span class="brand__plus">+</span></span>
              <span class="brand__sub">ДЕТЕКТИВНОЕ ДОСЬЕ</span>
            </span>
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
                <span>Новое дело</span>
              </UiButton>
            </nav>
          </div>
        </div>
      </div>
    </header>

    <main id="main-content" class="site-main" tabindex="-1">
      <slot />
    </main>

    <footer class="site-footer">
      <div class="container">
        <div class="site-footer__bar">
          <p class="site-footer__note">
            <strong class="site-footer__brand">LOCK+</strong>
            <span aria-hidden="true">//</span>
            <span>Архивные сводки:</span>
            <a
              class="site-footer__link"
              href="https://deadlock-api.com"
              target="_blank"
              rel="noopener noreferrer"
            >
              deadlock-api.com
              <ArrowUpRight :size="12" :stroke-width="2" aria-hidden="true" />
            </a>
          </p>
          <p class="site-footer__colophon">
            THE CURSED APPLE · DIRECT CLIENT ANALYSIS
          </p>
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

.site-header {
  background: var(--color-bg-surface);

  &__ticker {
    display: none;
    background: var(--color-caption-bg);
    color: var(--color-caption-fg);
    border-bottom: var(--border-ink);

    @include bp-sm {
      display: block;
    }
  }

  &__ticker-row {
    display: flex;
    align-items: center;
    gap: var(--space-xs);
    height: 24px;
    white-space: nowrap;
    overflow: hidden;
    font-family: var(--font-mono);
    font-size: var(--text-2xs);
    font-weight: 600;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  &__ticker-sep {
    opacity: 0.55;
  }

  &__ticker-edition {
    display: none;
    margin-left: auto;
    opacity: 0.8;

    @include bp-md {
      display: inline;
    }
  }

  &__bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-xs) var(--space-sm);
    min-height: 56px;
    padding-block: var(--space-xs);
    border-bottom: 4px double var(--color-border-default);

    @include bp-sm {
      gap: var(--space-sm) var(--space-md);
      min-height: 62px;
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
  gap: var(--space-xs);
  border-radius: var(--radius-xs);
  padding: var(--space-3xs) var(--space-2xs) var(--space-3xs) 0;

  @include focus-ring;

  &__seal {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 34px;
    height: 34px;
    background: var(--color-bg-elevated);
    color: var(--color-border-brass);
    border: var(--border-ink);
    border-radius: var(--radius-xs);
    box-shadow: var(--shadow-ink-xs);
    flex-shrink: 0;
  }

  &__copy {
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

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

  &__sub {
    display: none;
    font-family: var(--font-mono);
    font-size: var(--text-2xs);
    font-weight: 600;
    letter-spacing: 0.08em;
    line-height: 1.1;
    color: var(--color-text-muted);

    @include bp-sm {
      display: block;
    }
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
  flex: 1;
  display: flex;
  flex-direction: column;
  padding-block: var(--space-lg) var(--space-xl);

  &:focus {
    outline: none;
  }
}

.site-footer {
  color: var(--color-text-muted);
  font-size: var(--text-xs);

  &__bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-xs) var(--space-md);
    padding-block: var(--space-sm);
    border-top: 4px double var(--color-border-default);
  }

  &__note {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2xs);
  }

  &__brand {
    font-family: var(--font-display);
    letter-spacing: 0.06em;
    color: var(--color-text-primary);
  }

  &__link {
    display: inline-flex;
    align-items: center;
    gap: var(--space-3xs);
    color: var(--color-brass-text);
    text-decoration: underline;
    text-underline-offset: 2px;
    transition: color var(--transition-fast);

    @include focus-ring;

    &:hover {
      color: var(--color-text-primary);
    }
  }

  &__colophon {
    font-family: var(--font-mono);
    font-size: var(--text-2xs);
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }
}
</style>
