<script setup lang="ts">
import { History } from '@lucide/vue'
import { resolveHeroCardImage } from '~~/shared/utils/local-assets'

useHead({
  title: 'LOCK+ - Анализ матчей Deadlock',
})

const { recentMatches } = useRecentMatches()

const HERO_STRIPS = [
  {
    index: '01',
    name: 'Abrams',
    className: 'hero_atlas',
    pos: '50% 20%',
  },
  {
    index: '02',
    name: 'Haze',
    className: 'hero_haze',
    pos: '50% 24%',
  },
  {
    index: '03',
    name: 'Infernus',
    className: 'hero_inferno',
    pos: '50% 22%',
  },
  {
    index: '04',
    name: 'Paradox',
    className: 'hero_chrono',
    pos: '50% 22%',
  },
]

const heroStrips = HERO_STRIPS
  .map(hero => ({
    ...hero,
    src: resolveHeroCardImage(hero.className, ''),
  }))
  .filter(hero => Boolean(hero.src))
</script>

<template>
  <div class="container home-stage">
    <div class="home-stage__grid">
      <section class="home-desk" aria-labelledby="hero-heading">
        <div class="home-desk__head">
          <h1 id="hero-heading" class="home-desk__title">
            Разбор матчей Deadlock
          </h1>
        </div>

        <div class="home-desk__form">
          <MatchSearchForm />
        </div>

        <nav
          v-if="recentMatches.length > 0"
          class="recent-matches"
          aria-label="Недавние матчи"
        >
          <span class="recent-matches__label">
            <History :size="13" :stroke-width="2.1" aria-hidden="true" />
            Недавние:
          </span>
          <ul class="recent-matches__list">
            <li v-for="id in recentMatches" :key="id">
              <NuxtLink class="recent-matches__chip" :to="`/match/${id}`">
                {{ id }}
              </NuxtLink>
            </li>
          </ul>
        </nav>
      </section>

      <div class="hero-gallery" aria-hidden="true">
        <div class="hero-gallery__ritual">
          <span class="hero-gallery__ring hero-gallery__ring--outer" />
          <span class="hero-gallery__ring hero-gallery__ring--inner" />
        </div>
        <figure
          v-for="(hero, idx) in heroStrips"
          :key="hero.name"
          class="hero-strip"
          :class="`hero-strip--${idx + 1}`"
        >
          <img
            class="hero-strip__img"
            :src="hero.src"
            alt=""
            width="240"
            height="420"
            :style="{ objectPosition: hero.pos }"
            :loading="idx < 2 ? 'eager' : 'lazy'"
            :fetchpriority="idx === 0 ? 'high' : undefined"
            decoding="async"
          >
          <span class="hero-strip__halftone" />
          <span class="hero-strip__scrim" />
          <figcaption class="hero-strip__meta">
            <span class="hero-strip__index">{{ hero.index }}</span>
            <span class="hero-strip__name">{{ hero.name }}</span>
          </figcaption>
        </figure>
      </div>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.home-stage {
  flex: 1;
  display: grid;
  align-items: center;

  &__grid {
    width: 100%;
    max-width: 1140px;
    margin-inline: auto;
    display: grid;
    grid-template-columns: 1fr;
    gap: var(--space-sm);
    align-items: center;

    @include bp-md {
      grid-template-columns: minmax(0, 0.92fr) minmax(0, 1.08fr);
      gap: var(--space-xl);
    }
  }
}

.home-desk {
  display: flex;
  flex-direction: column;
  gap: var(--space-md);

  &__head {
    display: flex;
    flex-direction: column;
    gap: var(--space-xs);
  }

  &__title {
    font-family: var(--font-display);
    font-size: var(--text-hero);
    font-weight: 700;
    line-height: 1.02;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--color-text-primary);
  }

  &__form {
    padding-top: var(--space-2xs);
  }
}

.recent-matches {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-xs);
  padding-top: var(--space-sm);

  @include dashed-tear-line(top);

  &__label {
    @include eyebrow-label;

    display: inline-flex;
    align-items: center;
    gap: var(--space-2xs);
  }

  &__list {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-xs);
  }

  &__chip {
    @include tabular-nums;
    @include focus-ring;
    @include tactile-press(var(--shadow-ink-xs), var(--shadow-ink-sm));

    display: inline-flex;
    align-items: center;
    padding: var(--space-2xs) var(--space-xs);
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--color-text-primary);
    background: var(--color-bg-elevated);
    border: var(--border-ink-thin);
    border-left: 3px solid var(--color-border-brass);
    border-radius: var(--radius-xs);

    &:hover {
      background: var(--color-bg-hover);
    }
  }
}

.hero-gallery {
  position: relative;
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: var(--space-xs);
  padding-block: var(--space-sm);

  @include bp-md {
    gap: var(--space-sm);
    padding-block: var(--space-lg);
  }

  &__ritual {
    position: absolute;
    inset: -12px;
    z-index: 0;
    display: grid;
    place-items: center;
    overflow: hidden;
    pointer-events: none;

    @include bp-md {
      inset: -32px;
      overflow: visible;
    }
  }

  &__ring {
    grid-area: 1 / 1;
    mask-repeat: no-repeat;
    mask-position: center;
    mask-size: contain;

    &--outer {
      width: min(100%, 240px);
      aspect-ratio: 1;
      background-color: var(--color-border-brass);
      opacity: 0.16;
      mask-image: url('/game-assets/ornaments/brawl-sigil-outer.webp');
      animation: gallery-spin 150s linear infinite;

      @include bp-md {
        width: min(100%, 490px);
      }
    }

    &--inner {
      width: min(74%, 175px);
      aspect-ratio: 1;
      background-color: var(--color-text-muted);
      opacity: 0.14;
      mask-image: url('/game-assets/ornaments/brawl-sigil-inner.webp');
      animation: gallery-spin 100s linear infinite reverse;

      @include bp-md {
        width: min(74%, 350px);
      }
    }
  }
}

@keyframes gallery-spin {
  from {
    transform: rotate(0deg);
  }

  to {
    transform: rotate(360deg);
  }
}

.hero-strip {
  position: relative;
  z-index: 1;
  height: 168px;
  overflow: hidden;
  background: var(--color-art-well);
  border: var(--border-ink);
  border-radius: var(--radius-sm);
  box-shadow: var(--bevel-panel), var(--shadow-ink-md);
  transition:
    border-color var(--transition-fast),
    box-shadow var(--transition-fast);

  @include bp-sm {
    height: 240px;
  }

  @include bp-md {
    height: clamp(310px, 50dvh, 430px);
  }

  &--1 {
    transform: translateY(10px);

    @include bp-md {
      transform: translateY(18px);
    }
  }

  &--2 {
    transform: translateY(-6px);

    @include bp-md {
      transform: translateY(-12px);
    }
  }

  &--3 {
    transform: translateY(6px);

    @include bp-md {
      transform: translateY(12px);
    }
  }

  &--4 {
    transform: translateY(-10px);

    @include bp-md {
      transform: translateY(-18px);
    }
  }

  &__img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    filter: contrast(1.08) saturate(0.76) brightness(0.92);
    transition:
      transform var(--transition-base),
      filter var(--transition-base);
  }

  &__halftone {
    position: absolute;
    inset: 0;
    pointer-events: none;
    transition: opacity var(--transition-base);

    @include halftone-wash;
  }

  &__scrim {
    position: absolute;
    inset: 0;
    pointer-events: none;
    background: linear-gradient(
      to top,
      var(--color-art-well-scrim-strong) 0%,
      var(--color-art-well-scrim-soft) 34%,
      transparent 60%
    );
  }

  &__meta {
    position: absolute;
    inset-inline: var(--space-xs);
    bottom: var(--space-xs);
    display: flex;
    flex-direction: column;
    gap: 1px;
    pointer-events: none;
  }

  &__index {
    font-family: var(--font-mono);
    font-size: var(--text-2xs);
    font-weight: 600;
    letter-spacing: 0.08em;
    color: var(--color-art-well-accent);
    line-height: 1;
  }

  &__name {
    font-family: var(--font-display);
    font-size: var(--text-sm);
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--color-art-well-fg);
    line-height: 1.1;

    @include truncate;
  }

  &:hover {
    border-color: var(--color-border-brass);
    box-shadow: var(--shadow-ink-lg), inset 0 0 0 1px var(--color-border-brass);

    .hero-strip__img {
      transform: scale(1.05);
      filter: contrast(1.06) saturate(1.12) brightness(1.02);
    }

    .hero-strip__halftone {
      opacity: 0.15;
    }
  }
}
</style>
