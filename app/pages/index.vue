<script setup lang="ts">
import { BookOpen, History, Scale, ShieldAlert } from '@lucide/vue'
import { resolveHeroCardImage } from '~~/shared/utils/local-assets'

useHead({
  title: 'LOCK+ - Анализ матчей Deadlock',
})

const { recentMatches } = useRecentMatches()

const SPLASH_HEROES = [
  { name: 'Abrams', caption: 'ДЕЛО №01 · ABRAMS', className: 'hero_atlas' },
  { name: 'Haze', caption: 'ДЕЛО №02 · HAZE', className: 'hero_haze' },
  { name: 'Paradox', caption: 'ДЕЛО №03 · PARADOX', className: 'hero_chrono' },
  { name: 'Lash', caption: 'ДЕЛО №04 · LASH', className: 'hero_lash' },
]

const splashPanels = SPLASH_HEROES
  .map(hero => ({
    ...hero,
    src: resolveHeroCardImage(hero.className, ''),
  }))
  .filter(hero => Boolean(hero.src))

const featureTheses = [
  {
    key: 'acts',
    icon: BookOpen,
    title: '3 акта матча',
    desc: 'Лайнинг 0-9м, точка перелома и гравюра перевеса душ',
  },
  {
    key: 'grade',
    icon: Scale,
    title: 'Штамп S+..F',
    desc: '6-осевой рейтинг всех 12 игроков, MVP и просадки',
  },
  {
    key: 'shop',
    icon: ShieldAlert,
    title: 'Лавка 4.8k',
    desc: 'Оптимальный билд против вражеского пика и пороги веток',
  },
]
</script>

<template>
  <div class="container home-cover">
    <div class="home-cover__spread">
      <!-- Left Column: 4-Panel Comic Splash Collage (fixed row heights -> 0 CLS) -->
      <section class="comic-splash" aria-hidden="true">
        <span class="comic-splash__issue">ВЫПУСК №49 · THE CURSED APPLE</span>
        <div class="comic-splash__grid">
          <figure
            v-for="(hero, idx) in splashPanels"
            :key="hero.name"
            class="splash-cell"
            :class="`splash-cell--${idx + 1}`"
          >
            <img
              class="splash-cell__img"
              :src="hero.src"
              alt=""
              width="280"
              height="360"
              :loading="idx === 0 ? 'eager' : 'lazy'"
              :fetchpriority="idx === 0 ? 'high' : undefined"
              decoding="async"
            >
            <span class="splash-cell__halftone" />
            <figcaption class="splash-cell__tag">
              {{ hero.caption }}
            </figcaption>
          </figure>
        </div>
      </section>

      <!-- Right Column: Detective Case Desk & Match Lookup -->
      <UiPanel
        as="section"
        class="search-dossier"
        caption="КАНЦЕЛЯРИЯ ДЕТЕКТИВА"
        heading-id="hero-heading"
        padding="lg"
        halftone
      >
        <div class="search-dossier__head">
          <p class="search-dossier__kicker">
            CURSED APPLE CHRONICLE · POST-MATCH DOSSIER
          </p>
          <h1 id="hero-heading" class="search-dossier__title">
            Разбор матчей Deadlock
          </h1>
          <p class="search-dossier__lead">
            Введите Match ID, чтобы получить раскладку по 3 актам, оценки S+..F, оптимальный билд против вражеского пика и 6-осевой коучинг.
          </p>
        </div>

        <ul class="search-dossier__theses" aria-label="Ключевые разделы разбора">
          <li v-for="thesis in featureTheses" :key="thesis.key" class="thesis-item">
            <span class="thesis-item__icon" aria-hidden="true">
              <component :is="thesis.icon" :size="15" :stroke-width="2.1" />
            </span>
            <div class="thesis-item__copy">
              <strong class="thesis-item__title">{{ thesis.title }}</strong>
              <span class="thesis-item__desc">{{ thesis.desc }}</span>
            </div>
          </li>
        </ul>

        <div class="search-dossier__form">
          <MatchSearchForm />
        </div>

        <nav
          v-if="recentMatches.length > 0"
          class="recent-tickets"
          aria-label="Недавние дела"
        >
          <span class="recent-tickets__label">
            <History :size="13" :stroke-width="2.1" aria-hidden="true" />
            Недавние дела:
          </span>
          <ul class="recent-tickets__list">
            <li v-for="id in recentMatches" :key="id">
              <NuxtLink class="recent-tickets__stub" :to="`/match/${id}`">
                <span class="recent-tickets__prefix">№</span>{{ id }}
              </NuxtLink>
            </li>
          </ul>
        </nav>
      </UiPanel>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.home-cover {
  flex: 1;
  display: grid;
  align-items: center;

  &__spread {
    width: 100%;
    max-width: 1120px;
    margin-inline: auto;
    display: grid;
    grid-template-columns: 1fr;
    gap: var(--space-lg);
    align-items: stretch;

    @include bp-md {
      grid-template-columns: minmax(0, 1.02fr) minmax(0, 1fr);
      gap: var(--space-xl);
    }
  }
}

.comic-splash {
  position: relative;
  display: flex;
  flex-direction: column;
  margin-top: var(--space-caption-clearance);
  padding: var(--space-xs);
  background: var(--color-bg-inset);
  border: var(--border-ink);
  border-radius: var(--radius-md);
  box-shadow: var(--bevel-panel), var(--shadow-ink-md);

  &__issue {
    @include caption-plate;

    position: absolute;
    top: -12px;
    left: 14px;
    z-index: 2;
  }

  &__grid {
    display: grid;
    grid-template-columns: 1.15fr 0.85fr;
    grid-template-rows: 170px 130px;
    gap: var(--space-xs);
    flex: 1;

    @include bp-md {
      grid-template-rows: minmax(220px, 1.2fr) minmax(180px, 1fr);
    }
  }
}

.splash-cell {
  position: relative;
  min-height: 0;
  overflow: hidden;
  background: var(--color-art-well);
  border: var(--border-ink);
  border-radius: var(--radius-xs);
  box-shadow: var(--shadow-ink-xs);

  &__img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: center 26%;
    filter: contrast(1.08) saturate(0.88);
  }

  &__halftone {
    position: absolute;
    inset: 0;
    pointer-events: none;

    @include halftone-wash;
  }

  &__tag {
    position: absolute;
    left: var(--space-2xs);
    bottom: var(--space-2xs);
    max-width: calc(100% - 2 * var(--space-2xs));
    padding: 2px 6px;
    background: var(--color-caption-bg);
    color: var(--color-caption-fg);
    border: var(--border-ink-thin);
    border-radius: var(--radius-xs);
    font-family: var(--font-mono);
    font-size: var(--text-2xs);
    font-weight: 600;
    letter-spacing: 0.05em;
    line-height: 1.1;

    @include truncate;
  }

  &--1 .splash-cell__img {
    object-position: center 22%;
  }

  &--4 {
    border-color: var(--color-border-ink);
    box-shadow: var(--shadow-ink-xs), inset 0 0 0 2px var(--color-border-brass);
  }
}

.search-dossier {
  justify-content: center;

  &__head {
    display: flex;
    flex-direction: column;
    gap: var(--space-xs);
  }

  &__kicker {
    @include eyebrow-label;

    color: var(--color-brass-text);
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

  &__lead {
    max-width: 52ch;
    font-size: var(--text-sm);
    color: var(--color-text-secondary);
    line-height: 1.5;
  }

  &__theses {
    display: grid;
    grid-template-columns: 1fr;
    gap: var(--space-xs);
    padding-block: var(--space-sm);
    border-top: 4px double var(--color-border-default);
    border-bottom: 1px solid var(--color-border-subtle);

    @include bp-sm {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }

  &__form {
    padding-top: var(--space-2xs);
  }
}

.thesis-item {
  display: flex;
  align-items: flex-start;
  gap: var(--space-xs);
  padding: var(--space-xs);
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border-default);
  border-radius: var(--radius-xs);

  &__icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 26px;
    background: var(--color-bg-inset);
    color: var(--color-brass-text);
    border: var(--border-ink-thin);
    border-radius: var(--radius-xs);
    flex-shrink: 0;
  }

  &__copy {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  &__title {
    font-family: var(--font-display);
    font-size: var(--text-xs);
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--color-text-primary);
  }

  &__desc {
    font-size: var(--text-2xs);
    line-height: 1.35;
    color: var(--color-text-secondary);
  }
}

.recent-tickets {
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

  &__stub {
    @include tabular-nums;
    @include focus-ring;
    @include tactile-press(var(--shadow-ink-xs), var(--shadow-ink-sm));

    display: inline-flex;
    align-items: center;
    gap: 2px;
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

  &__prefix {
    color: var(--color-brass-text);
  }
}
</style>
