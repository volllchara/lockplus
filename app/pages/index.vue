<script setup lang="ts">
import { History } from '@lucide/vue'

useHead({
  title: 'LOCK+ - Анализ матчей Deadlock',
})

const { recentMatches } = useRecentMatches()

const heroStrip = [
  { name: 'Abrams', src: '/game-assets/heroes/hero_atlas-card.webp' },
  { name: 'Bebop', src: '/game-assets/heroes/hero_bebop-card.webp' },
  { name: 'Paradox', src: '/game-assets/heroes/hero_chrono-card.webp' },
  { name: 'Holliday', src: '/game-assets/heroes/hero_astro-card.webp' },
  { name: 'Wraith', src: '/game-assets/heroes/hero_wraith-card.webp' },
  { name: 'Vindicta', src: '/game-assets/heroes/hero_hornet-card.webp' },
  { name: 'Lash', src: '/game-assets/heroes/hero_lash-card.webp' },
  { name: 'Haze', src: '/game-assets/heroes/hero_haze-card.webp' },
]
</script>

<template>
  <div class="container home-terminal">
    <section class="home-terminal__stage" aria-labelledby="hero-heading">
      <!-- Atmospheric Deadlock hero portrait frieze -->
      <div class="hero-frieze" aria-hidden="true">
        <figure v-for="hero in heroStrip" :key="hero.name" class="hero-frieze__card">
          <img :src="hero.src" alt="" width="110" height="144" loading="eager">
        </figure>
      </div>

      <div class="home-terminal__body">
        <h1 id="hero-heading" class="home-terminal__title">
          Анализ матчей Deadlock
        </h1>

        <p class="home-terminal__lead">
          Билд против вражеского пика, пороги 4.8k, 5-осевой коучинг и профиль угроз по Match ID.
        </p>

        <div class="home-terminal__form">
          <MatchSearchForm />
        </div>

        <nav
          v-if="recentMatches.length > 0"
          class="recent-strip"
          aria-label="Недавние матчи"
        >
          <span class="recent-strip__label">
            <History :size="13" :stroke-width="2" aria-hidden="true" />
            Недавние матчи:
          </span>
          <ul class="recent-strip__list">
            <li v-for="id in recentMatches" :key="id">
              <NuxtLink class="recent-strip__link" :to="`/match/${id}`">
                #{{ id }}
              </NuxtLink>
            </li>
          </ul>
        </nav>
      </div>
    </section>
  </div>
</template>

<style lang="scss" scoped>
.home-terminal {
  flex: 1;
  display: grid;
  place-items: center;

  &__stage {
    position: relative;
    width: 100%;
    max-width: 760px;
    overflow: hidden;
    background: var(--color-bg-surface);
    border: 1px solid var(--color-border-default);
    border-top: 3px solid var(--color-weapon);
    border-radius: var(--radius-sm);
  }

  &__body {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: var(--space-md);
    padding: var(--space-lg);
    background: linear-gradient(180deg, var(--color-scrim-soft) 0%, var(--color-scrim-strong) 44%);

    @include bp-md {
      padding: var(--space-xl) var(--space-2xl);
    }
  }

  &__title {
    font-family: var(--font-display);
    font-size: var(--text-hero);
    font-weight: 700;
    line-height: 1.04;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--color-text-primary);
  }

  &__lead {
    max-width: 56ch;
    font-size: var(--text-sm);
    color: var(--color-text-secondary);
  }

  &__form {
    margin-top: var(--space-xs);
  }
}

.hero-frieze {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: var(--space-3xs);
  height: 112px;
  background: var(--color-bg-inset);
  border-bottom: 1px solid var(--color-border-subtle);
  overflow: hidden;

  @include bp-sm {
    grid-template-columns: repeat(8, minmax(0, 1fr));
    height: 124px;
  }

  &__card {
    position: relative;
    height: 100%;
    overflow: hidden;
    background: var(--color-bg-inset);

    img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      object-position: top center;
      filter: saturate(0.85) contrast(1.06) brightness(0.92);
    }
  }
}

.recent-strip {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-xs);
  padding-top: var(--space-sm);
  border-top: 1px solid var(--color-border-subtle);

  &__label {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2xs);
    font-size: var(--text-xs);
    color: var(--color-text-muted);
  }

  &__list {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2xs);
  }

  &__link {
    @include tabular-nums;
    @include focus-ring;

    display: inline-flex;
    align-items: center;
    padding: var(--space-2xs) var(--space-xs);
    font-size: var(--text-xs);
    color: var(--color-text-secondary);
    background: var(--color-bg-inset);
    border: 1px solid var(--color-border-default);
    border-radius: var(--radius-xs);
    transition:
      color var(--transition-fast),
      border-color var(--transition-fast),
      background-color var(--transition-fast);

    &:hover {
      color: var(--color-text-primary);
      background: var(--color-bg-elevated);
      border-color: var(--color-border-brass);
    }
  }
}
</style>
