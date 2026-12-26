<script setup lang="ts">
import { ArrowUpRight, Search } from '@lucide/vue'

const route = useRoute()
</script>

<template>
  <div class="site-shell">
    <a class="skip-link" href="#main-content">Перейти к основному содержимому</a>

    <header class="site-header">
      <div class="container">
        <div class="site-header__bar">
          <NuxtLink class="brand" to="/" aria-label="LOCK+ - На главную">
            <span class="brand__title">LOCK<span class="brand__plus">+</span></span>
          </NuxtLink>

          <nav class="site-nav" aria-label="Основная навигация">
            <UiButton
              v-if="route.path !== '/'"
              to="/"
              variant="ghost"
              size="sm"
            >
              <Search :size="14" :stroke-width="2" aria-hidden="true" />
              Новый матч
            </UiButton>
          </nav>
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
            <span>LOCK+</span>
            <span aria-hidden="true">·</span>
            <span>Данные:</span>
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
        </div>
      </div>
    </footer>
  </div>
</template>

<style lang="scss" scoped>
.site-shell {
  display: flex;
  flex-direction: column;
  min-height: 100dvh;
}

.site-header {
  &__bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-md);
    height: 56px;
    border-bottom: 1px solid var(--color-border-subtle);
  }
}

.brand {
  display: inline-flex;
  align-items: baseline;
  border-radius: var(--radius-xs);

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
    color: var(--color-weapon);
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
    align-items: center;
    justify-content: space-between;
    padding-block: var(--space-sm);
    border-top: 1px solid var(--color-border-subtle);
  }

  &__note {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2xs);
  }

  &__link {
    display: inline-flex;
    align-items: center;
    gap: var(--space-3xs);
    color: var(--color-text-secondary);
    transition: color var(--transition-fast);

    @include focus-ring;

    &:hover {
      color: var(--color-weapon-light);
    }
  }
}

@media print {
  .site-header,
  .site-footer,
  .skip-link {
    display: none;
  }

  .site-main {
    padding-block: 0;
  }
}
</style>
