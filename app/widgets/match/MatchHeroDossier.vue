<script setup lang="ts">
import type {
  MatchBuildAnalysis,
  PlayerPerformanceRating,
  PlayerRatingPillarKey,
} from '~~/shared/types/deadlock'
import { ChefHat } from '@lucide/vue'
import {
  formatPillarLabel,
  formatRoleLabel,
  formatSoulsExact,
  formatVerdictLabel,
  gradeToBadgeTone,
  resolvePrimaryVerdict,
  verdictToBadgeTone,
} from '~/utils/formatters'

const props = withDefaults(
  defineProps<{
    analysis: MatchBuildAnalysis
    rating?: PlayerPerformanceRating | null
    headingTag?: 'h1' | 'h2'
    headingId?: string
    loading?: boolean
  }>(),
  {
    rating: null,
    headingTag: 'h2',
    headingId: undefined,
    loading: false,
  },
)

const PILLAR_ORDER: readonly PlayerRatingPillarKey[] = [
  'combat',
  'economy',
  'laning',
  'objectives',
  'survival',
  'utility',
]

const primaryVerdict = computed(() => resolvePrimaryVerdict(props.rating ?? undefined))

const chefTone = computed<'warn' | 'spirit'>(() =>
  props.analysis.player.team === 0
    ? 'warn'
    : 'spirit',
)

const activePillars = computed(() => {
  if (!props.rating)
    return []
  return PILLAR_ORDER
    .map(key => ({
      key,
      label: formatPillarLabel(key),
      score: props.rating!.pillars[key],
    }))
    .filter((entry): entry is { key: PlayerRatingPillarKey, label: string, score: number } => entry.score !== null)
})

const archetypeSummary = computed(() => {
  const flair = props.analysis.offMetaFlair
  if (flair) {
    return flair.kind === 'chef'
      ? `${flair.detail} - рекомендации и оценка билда адаптированы под этот архетип.`
      : `Экспериментальный билд: ${flair.detail}. Рекомендации адаптированы под выбранный архетип.`
  }

  const inv = props.analysis.investments.actual
  const total = Math.max(1, inv.weapon.souls + inv.vitality.souls + inv.spirit.souls)
  const wPct = Math.round((inv.weapon.souls / total) * 100)
  const vPct = Math.round((inv.vitality.souls / total) * 100)
  const sPct = Math.round((inv.spirit.souls / total) * 100)

  const archLabels: Record<string, string> = {
    weapon: 'Ган-билд',
    spirit: 'Спирит-билд',
    vitality: 'Выживаемость',
    hybrid: 'Гибрид',
  }
  const arch = archLabels[props.analysis.threatProfile.context.playerArchetype] ?? 'Гибрид'
  return `Архетип: ${arch} (W ${wPct}% / V ${vPct}% / S ${sPct}%)`
})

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
        loading="lazy"
        decoding="async"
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
            <UiBadge
              v-if="primaryVerdict"
              :tone="verdictToBadgeTone(primaryVerdict)"
            >
              {{ formatVerdictLabel(primaryVerdict, rating?.abandonMatchTimeS) }}
            </UiBadge>
            <UiBadge
              v-if="analysis.offMetaFlair?.kind === 'chef'"
              :tone="chefTone"
              :title="analysis.offMetaFlair.detail"
            >
              <ChefHat :size="12" :stroke-width="2" aria-hidden="true" />
              {{ analysis.offMetaFlair.label }}
            </UiBadge>
            <TeamLogo :team="analysis.player.team" size="sm" />
          </div>
        </div>
      </div>

      <!-- Primary block: Match Performance Rating (bridges Overview -> Player Detail) -->
      <section v-if="rating" class="match-hero-dossier__rating-block" aria-label="Оценка матча">
        <div class="match-hero-dossier__rating-head">
          <UiBadge :tone="gradeToBadgeTone(rating.grade)" size="md">
            <span class="match-hero-dossier__grade">{{ rating.grade }}</span>
          </UiBadge>
          <div class="match-hero-dossier__rating-meta">
            <div class="match-hero-dossier__rating-top">
              <span class="match-hero-dossier__rating-score">{{ rating.score }} / 99</span>
              <span class="match-hero-dossier__rating-lbl">Оценка матча</span>
            </div>
            <span class="match-hero-dossier__rating-role">
              {{ formatRoleLabel(rating.roleProfile) }}
              · {{ rating.teamMedianDelta >= 0 ? '+' : '' }}{{ rating.teamMedianDelta }} от медианы
            </span>
          </div>
        </div>

        <ul v-if="activePillars.length > 0" class="match-hero-dossier__pillars">
          <li v-for="p in activePillars" :key="p.key" class="match-hero-dossier__pillar">
            <span>{{ p.label }}</span>
            <strong>{{ p.score }}</strong>
          </li>
        </ul>
      </section>

      <p class="match-hero-dossier__archetype">
        {{ archetypeSummary }}
      </p>

      <!-- Secondary compact block: Build Efficiency -->
      <section class="match-hero-dossier__build-block" aria-label="Эффективность билда">
        <div class="match-hero-dossier__build-head">
          <span class="match-hero-dossier__build-lbl">Эффективность билда</span>
          <strong class="match-hero-dossier__build-val">{{ analysis.buildAlignmentScore }}%</strong>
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
      </section>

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
    gap: var(--space-sm);
    padding: var(--space-md);
    border-radius: inherit;
    background: linear-gradient(180deg, var(--color-scrim-mid), var(--color-scrim-strong));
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
    align-items: center;
    gap: var(--space-2xs);
    margin-top: var(--space-3xs);
  }

  &__rating-block {
    display: flex;
    flex-direction: column;
    gap: var(--space-xs);
    padding: var(--space-sm);
    background: var(--color-bg-inset);
    border: 1px solid var(--color-border-default);
    border-left: 2px solid var(--color-soul);
    border-radius: var(--radius-xs);
  }

  &__rating-head {
    display: flex;
    align-items: center;
    gap: var(--space-xs);
    padding-bottom: var(--space-xs);
    border-bottom: 1px solid var(--color-border-subtle);
  }

  &__grade {
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: 700;
    line-height: 1;
  }

  &__rating-meta {
    display: flex;
    flex-direction: column;
    flex: 1;
    gap: var(--space-3xs);
    min-width: 0;
  }

  &__rating-top {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-xs);
  }

  &__rating-score {
    @include tabular-nums;

    font-size: var(--text-sm);
    font-weight: 700;
    color: var(--color-text-primary);
  }

  &__rating-role {
    font-size: var(--text-2xs);
    line-height: 1.3;
    color: var(--color-text-muted);
  }

  &__rating-lbl {
    @include eyebrow-label;

    flex-shrink: 0;
    text-align: right;
  }

  &__pillars {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-3xs) var(--space-sm);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  &__pillar {
    @include tabular-nums;

    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2xs);
    font-size: var(--text-xs);
    color: var(--color-text-muted);

    strong {
      font-weight: 600;
      color: var(--color-text-primary);
    }
  }

  &__archetype {
    margin: 0;
    padding: var(--space-xs) var(--space-sm);
    font-size: var(--text-xs);
    line-height: 1.45;
    color: var(--color-text-secondary);
    background: var(--color-bg-inset);
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-xs);
  }

  &__build-block {
    display: flex;
    flex-direction: column;
    gap: var(--space-xs);
    padding: var(--space-xs) var(--space-sm);
    background: var(--color-bg-inset);
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-xs);
  }

  &__build-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-xs);
    padding-bottom: var(--space-2xs);
    border-bottom: 1px solid var(--color-border-subtle);
  }

  &__build-lbl {
    @include eyebrow-label;
  }

  &__build-val {
    @include tabular-nums;

    font-size: var(--text-sm);
    font-weight: 700;
    color: var(--color-text-primary);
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

  &__controls {
    display: flex;
    flex-direction: column;
    gap: var(--space-xs);
    padding-top: var(--space-xs);
    border-top: 1px solid var(--color-border-subtle);
  }
}
</style>
