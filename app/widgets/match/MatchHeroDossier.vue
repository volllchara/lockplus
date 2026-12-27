<script setup lang="ts">
import type { MatchBuildAnalysis } from '~~/shared/types/deadlock'
import { formatDuration, formatSoulsExact, formatTeamName } from '~/utils/formatters'

const props = withDefaults(
  defineProps<{
    analysis: MatchBuildAnalysis
    layout?: 'rail' | 'banner'
    headingTag?: 'h1' | 'h2'
    headingId?: string
    loading?: boolean
  }>(),
  {
    layout: 'rail',
    headingTag: 'h2',
    headingId: undefined,
    loading: false,
  },
)

const rankSampleSub = computed(() => {
  const { baselineSampleMatches, rankTierExpanded, timeWindowExpanded } = props.analysis.statsMeta
  const parts: string[] = []
  if (baselineSampleMatches > 0)
    parts.push(`${baselineSampleMatches.toLocaleString('ru-RU')} игр`)
  if (rankTierExpanded)
    parts.push('авто-расширение ранга')
  else if (timeWindowExpanded)
    parts.push('окно 30д')
  return parts.length > 0
    ? parts.join(' · ')
    : undefined
})
</script>

<template>
  <article
    class="match-hero-dossier"
    :class="[
      `match-hero-dossier--${layout}`,
      analysis.player.team === 0 ? 'match-hero-dossier--amber' : 'match-hero-dossier--sapphire',
      { 'match-hero-dossier--loading': loading },
    ]"
    :aria-labelledby="headingId"
    :aria-busy="loading ? 'true' : undefined"
  >
    <div v-if="analysis.player.hero.backgroundImage" class="match-hero-dossier__backdrop" aria-hidden="true">
      <img
        class="match-hero-dossier__bg"
        :src="analysis.player.hero.backgroundImage"
        alt=""
      >
    </div>

    <div class="match-hero-dossier__inner">
      <div class="match-hero-dossier__identity">
        <figure class="match-hero-dossier__portrait">
          <img
            v-if="analysis.player.hero.cardImage || analysis.player.hero.smallImage"
            :src="analysis.player.hero.cardImage || analysis.player.hero.smallImage"
            alt=""
            aria-hidden="true"
            width="64"
            height="80"
          >
        </figure>

        <div class="match-hero-dossier__titles">
          <p v-if="layout === 'banner'" class="match-hero-dossier__eyebrow">
            <span class="match-hero-dossier__brand">LOCK<span>+</span></span>
            <span aria-hidden="true">/</span>
            <span>Матч #{{ analysis.matchId }}</span>
            <span aria-hidden="true">/</span>
            <time :datetime="`PT${analysis.durationS}S`">{{ formatDuration(analysis.durationS) }}</time>
          </p>

          <component :is="headingTag" :id="headingId" class="match-hero-dossier__hero">
            {{ analysis.player.hero.name }}
          </component>

          <p class="match-hero-dossier__persona" :title="analysis.player.personaName">
            {{ analysis.player.personaName }}
          </p>

          <div class="match-hero-dossier__badges">
            <UiBadge :tone="analysis.player.won ? 'good' : 'danger'">
              {{ analysis.player.won ? 'Победа' : 'Поражение' }}
            </UiBadge>
            <UiBadge tone="neutral">
              {{ formatTeamName(analysis.player.team) }}
            </UiBadge>
          </div>
        </div>
      </div>

      <div class="match-hero-dossier__score-block">
        <div class="match-hero-dossier__score">
          <span class="match-hero-dossier__score-val">{{ analysis.buildAlignmentScore }}%</span>
          <span class="match-hero-dossier__score-lbl">Эффективность билда</span>
        </div>

        <dl v-if="analysis.efficiencyBreakdown" class="match-hero-dossier__breakdown">
          <UiStat
            label="Полезность"
            :value="`${analysis.efficiencyBreakdown.utilityRatioPct}%`"
            layout="inline"
            size="sm"
          />
          <UiStat
            label="Инвесты 4.8k"
            :value="`${analysis.efficiencyBreakdown.investmentEfficiencyPct}%`"
            layout="inline"
            size="sm"
          />
          <UiStat
            label="Покрытие угроз"
            :value="`${analysis.efficiencyBreakdown.threatCoveragePct}%`"
            layout="inline"
            size="sm"
          />
          <UiStat
            v-if="analysis.efficiencyBreakdown.recommendedEhp > 0"
            label="Эфф. HP билда"
            hint="Эффективное здоровье (EHP) - сколько урона выдерживает билд с учётом HP, барьеров и резистов против профиля урона врагов в этом матче."
            hint-align="right"
            :value="analysis.efficiencyBreakdown.actualEhp.toLocaleString('ru-RU')"
            :sub="`/ ${analysis.efficiencyBreakdown.recommendedEhp.toLocaleString('ru-RU')}`"
            layout="inline"
            size="sm"
          />
        </dl>
      </div>

      <dl class="match-hero-dossier__kpis">
        <UiStat
          label="K / D / A"
          :value="`${analysis.player.kills} / ${analysis.player.deaths} / ${analysis.player.assists}`"
          boxed
        />
        <UiStat label="Души" tone="soul" boxed>
          <SoulIcon :size="12" />
          {{ formatSoulsExact(analysis.player.netWorth) }}
        </UiStat>
        <UiStat
          label="Выборка ранга"
          :sub="rankSampleSub"
          boxed
        >
          <img
            v-if="analysis.statsFilterRank.imageUrl"
            :src="analysis.statsFilterRank.imageUrl"
            alt=""
            aria-hidden="true"
            width="14"
            height="14"
          >
          {{ analysis.statsFilterRank.label }}+
        </UiStat>
      </dl>

      <div v-if="$slots.controls" class="match-hero-dossier__controls">
        <slot name="controls" />
      </div>
    </div>
  </article>
</template>

<style lang="scss" scoped>
.match-hero-dossier {
  position: relative;

  @include dossier-surface;

  border-top: 3px solid var(--color-weapon);
  transition: opacity var(--transition-base);

  &--loading {
    opacity: 0.65;
  }

  &--amber {
    border-top-color: var(--color-team-amber);
  }

  &--sapphire {
    border-top-color: var(--color-team-sapphire);
  }

  &__backdrop {
    position: absolute;
    inset: 0;
    overflow: hidden;
    border-radius: inherit;
    pointer-events: none;
  }

  &__bg {
    width: 100%;
    height: 100%;
    object-fit: cover;
    opacity: 0.1;
    filter: saturate(0.6);
  }

  &__inner {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: var(--space-md);
    padding: var(--space-md);
    border-radius: inherit;
    background: linear-gradient(180deg, var(--color-scrim-mid), var(--color-scrim-strong));
  }

  &--banner .match-hero-dossier__inner {
    @include bp-md {
      display: grid;
      grid-template-columns: minmax(0, 1.4fr) minmax(220px, 0.8fr);
      gap: var(--space-md) var(--space-lg);
      padding: var(--space-lg);
      background: linear-gradient(90deg, var(--color-scrim-strong), var(--color-scrim-mid));
    }
  }

  &__identity {
    display: flex;
    align-items: center;
    gap: var(--space-sm);
    min-width: 0;
  }

  &__portrait {
    flex-shrink: 0;
    width: 64px;
    height: 80px;
    overflow: hidden;
    border-radius: var(--radius-xs);
    border: 1px solid var(--color-border-brass);
    background: var(--color-bg-inset);

    img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
  }

  &__titles {
    display: flex;
    flex-direction: column;
    gap: var(--space-2xs);
    min-width: 0;
  }

  &__eyebrow {
    @include tabular-nums;

    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2xs);
    font-size: var(--text-2xs);
    color: var(--color-text-secondary);
  }

  &__brand {
    font-family: var(--font-display);
    letter-spacing: 0.1em;
    color: var(--color-text-primary);

    span {
      color: var(--color-weapon);
    }
  }

  &__hero {
    font-family: var(--font-display);
    font-size: var(--text-2xl);
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    line-height: 1.05;
    color: var(--color-text-primary);
  }

  &__persona {
    font-size: var(--text-xs);
    color: var(--color-text-muted);

    @include truncate;
  }

  &__badges {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2xs);
    margin-top: var(--space-3xs);
  }

  &__score-block {
    display: flex;
    flex-direction: column;
    gap: var(--space-xs);
    padding: var(--space-sm);
    background: var(--color-bg-inset);
    border: 1px solid var(--color-border-default);
    border-left: 2px solid var(--color-soul);
    border-radius: var(--radius-xs);
  }

  &__score {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-xs);
    padding-bottom: var(--space-xs);
    border-bottom: 1px solid var(--color-border-subtle);
  }

  &__score-val {
    @include tabular-nums;

    font-family: var(--font-display);
    font-size: var(--text-2xl);
    line-height: 1;
    color: var(--color-soul);
  }

  &__score-lbl {
    @include eyebrow-label;

    text-align: right;
  }

  &__breakdown {
    display: flex;
    flex-direction: column;
    gap: var(--space-2xs);
  }

  &__kpis {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-xs);

    > :last-child {
      grid-column: 1 / -1;
    }
  }

  &--banner .match-hero-dossier__kpis {
    grid-column: 1 / -1;

    @include bp-sm {
      grid-template-columns: repeat(3, minmax(0, 1fr));

      > :last-child {
        grid-column: auto;
      }
    }
  }

  &__controls {
    display: flex;
    flex-direction: column;
    gap: var(--space-xs);
    padding-top: var(--space-xs);
    border-top: 1px solid var(--color-border-subtle);
  }
}
</style>
