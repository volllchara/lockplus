<script setup lang="ts">
const route = useRoute()
</script>

<template>
  <div class="site-shell">
    <a class="skip-link" href="#main-content">Перейти к основному содержимому</a>

    <header class="site-header">
      <div class="container site-header__inner">
        <NuxtLink class="brand" to="/" aria-label="LOCK+ — На главную">
          <span class="brand__emblem" aria-hidden="true">
            <svg viewBox="0 0 28 28" width="24" height="24" fill="none">
              <path
                d="M14 2L25 8.5V19.5L14 26L3 19.5V8.5L14 2Z"
                stroke="currentColor"
                stroke-width="1.6"
              />
              <path
                d="M14 7.5L19.5 14L14 20.5L8.5 14L14 7.5Z"
                fill="currentColor"
                fill-opacity="0.22"
                stroke="currentColor"
                stroke-width="1.4"
              />
              <path d="M14 10.5V17.5M10.5 14H17.5" stroke="#70f8c1" stroke-width="1.6" />
            </svg>
          </span>
          <span class="brand__title">LOCK<span class="brand__plus">+</span></span>
        </NuxtLink>

        <nav class="site-nav" aria-label="Основная навигация">
          <ul class="site-nav__list">
            <li>
              <NuxtLink
                class="site-nav__link"
                :class="{ 'site-nav__link--active': route.path === '/' }"
                to="/"
              >
                Поиск матча
              </NuxtLink>
            </li>
            <li>
              <NuxtLink
                class="site-nav__link site-nav__link--accent"
                :class="{ 'site-nav__link--active': route.path === '/match/demo' }"
                to="/match/demo"
              >
                Демо-матч
              </NuxtLink>
            </li>
          </ul>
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
  background: rgba(12, 14, 18, 0.86);
  backdrop-filter: blur(12px);
  border-bottom: 1px solid var(--color-border-subtle);

  &__inner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-md);
    min-height: 64px;
  }
}

.brand {
  display: inline-flex;
  align-items: center;
  gap: var(--space-sm);
  border-radius: var(--radius-sm);
  @include focus-ring;

  &__emblem {
    display: grid;
    place-items: center;
    width: 36px;
    height: 36px;
    color: var(--color-weapon-light);
    background: linear-gradient(145deg, var(--color-weapon-deep), rgba(26, 30, 38, 0.9));
    border: 1px solid var(--color-border-accent);
    border-radius: var(--radius-sm);
  }

  &__title {
    font-family: var(--font-poster);
    font-size: 1.35rem;
    font-weight: 700;
    letter-spacing: 0.12em;
    color: var(--color-text-primary);
  }

  &__plus {
    color: var(--color-soul);
  }
}

.site-nav {
  &__list {
    display: flex;
    align-items: center;
    gap: var(--space-xs);
  }

  &__link {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 36px;
    padding: 0 0.85rem;
    font-size: var(--text-sm);
    font-weight: 500;
    line-height: 1;
    text-align: center;
    color: var(--color-text-secondary);
    border: 1px solid transparent;
    border-radius: var(--radius-sm);
    transition:
      color var(--transition-fast),
      border-color var(--transition-fast),
      background-color var(--transition-fast);
    @include focus-ring;

    &:hover {
      color: var(--color-text-primary);
      background: var(--color-bg-elevated);
    }

    &--accent {
      border-color: var(--color-border-subtle);
      color: var(--color-weapon-light);
    }

    &--active {
      color: var(--color-text-primary);
      background: var(--color-bg-elevated);
      border-color: var(--color-border-strong);
    }
  }
}

.site-main {
  flex: 1;
  padding-block: var(--space-xl) var(--space-2xl);

  &:focus {
    outline: none;
  }
}

.site-footer {
  border-top: 1px solid var(--color-border-subtle);
  padding-block: var(--space-lg);
  color: var(--color-text-muted);
  font-size: var(--text-xs);

  &__inner {
    display: flex;
    flex-direction: column;
    gap: var(--space-2xs);

    @include bp-md {
      flex-direction: row;
      align-items: center;
      justify-content: space-between;
    }
  }

  &__link {
    color: var(--color-text-secondary);
    text-decoration: underline;
    text-underline-offset: 3px;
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
