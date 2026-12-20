<script setup lang="ts">
import { ArrowUpRight, Search } from 'lucide-vue-next'

const route = useRoute()
</script>

<template>
  <div class="site-shell">
    <a class="skip-link" href="#main-content">Перейти к основному содержимому</a>

    <header class="site-header">
      <div class="container site-header__inner">
        <NuxtLink class="brand" to="/" aria-label="LOCK+ — На главную">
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
    </header>

    <main id="main-content" class="site-main" tabindex="-1">
      <slot />
    </main>

    <footer class="site-footer">
      <div class="container site-footer__inner">
        <p class="site-footer__note">
          LOCK+ · Данные:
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
  position: sticky;
  top: 0;
  z-index: 30;
  background: rgba(11, 13, 17, 0.88);
  backdrop-filter: blur(12px);
  border-bottom: 1px solid var(--color-border-subtle);

  &__inner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-md);
    height: 56px;
  }
}

.brand {
  display: inline-flex;
  align-items: center;
  border-radius: var(--radius-sm);
  @include focus-ring;

  &__title {
    font-family: var(--font-poster);
    font-size: 1.2rem;
    font-weight: 700;
    letter-spacing: 0.12em;
    color: var(--color-text-primary);
  }

  &__plus {
    color: var(--color-soul);
  }
}

.site-main {
  flex: 1;
  padding-block: var(--space-lg) var(--space-2xl);

  &:focus {
    outline: none;
  }
}

.site-footer {
  border-top: 1px solid var(--color-border-subtle);
  padding-block: var(--space-md);
  color: var(--color-text-muted);
  font-size: var(--text-xs);

  &__inner {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  &__note {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }

  &__link {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    color: var(--color-text-secondary);
    transition: color var(--transition-fast);
    @include focus-ring;

    &:hover {
      color: var(--color-soul);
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
