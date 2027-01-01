<script setup lang="ts">
import type {
  MatchBuildAnalysis,
  PlayerPerformanceRating,
} from '~~/shared/types/deadlock'
import { ArrowUpRight, ChefHat } from '@lucide/vue'
import {
  formatNumber,
  formatPlayerRankTooltip,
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

const { t } = useI18n()

const primaryVerdict = computed(() => resolvePrimaryVerdict(props.rating ?? undefined))

const archetypeSummary = computed(() => {
  const flair = props.analysis.offMetaFlair
  if (flair) {
    return flair.kind === 'chef'
      ? t('match.dossier.offMetaChef', { detail: flair.detail })
      : t('match.dossier.offMetaExperimental', { detail: flair.detail })
  }

  const inv = props.analysis.investments.actual
  const total = Math.max(1, inv.weapon.souls + inv.vitality.souls + inv.spirit.souls)
  const wPct = Math.round((inv.weapon.souls / total) * 100)
  const vPct = Math.round((inv.vitality.souls / total) * 100)
  const sPct = Math.round((inv.spirit.souls / total) * 100)

  const archLabels: Record<string, string> = {
    weapon: t('match.dossier.archetypeWeapon'),
    spirit: t('match.dossier.archetypeSpirit'),
    vitality: t('match.dossier.archetypeVitality'),
    hybrid: t('match.dossier.archetypeHybrid'),
  }
  const arch = archLabels[props.analysis.threatProfile.context.playerArchetype] ?? t('match.dossier.archetypeHybrid')
  return t('match.dossier.archetypeSummary', { arch, w: wPct, v: vPct, s: sPct })
})

const playerRankTitle = computed(() =>
  formatPlayerRankTooltip(props.analysis.player.rank, props.analysis.player.rankSource),
)

const rankSampleSub = computed(() => {
  const { baselineSampleMatches, rankTierExpanded, timeWindowExpanded } = props.analysis.statsMeta
  const parts: string[] = []
  if (baselineSampleMatches > 0) {
    parts.push(t('match.dossier.sampleGames', {
      count: formatNumber(baselineSampleMatches),
    }))
  }
  if (rankTierExpanded)
    parts.push(t('match.dossier.rankTierExpanded'))
  else if (timeWindowExpanded)
    parts.push(t('match.dossier.timeWindowExpanded'))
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
    <!-- Corner Wax/Ink Grade Stamp (reserved padding-right prevents layout wrap) -->
    <div v-if="rating" class="match-hero-dossier__corner-stamp">
      <UiBadge
        variant="stamp"
        :tone="gradeToBadgeTone(rating.grade)"
        size="md"
        tilted
      >
        <span class="match-hero-dossier__grade">{{ rating.grade }}</span>
      </UiBadge>
    </div>

    <div class="match-hero-dossier__inner">
      <div class="match-hero-dossier__identity">
        <AvatarWell
          :src="analysis.player.hero.cardImage || analysis.player.hero.smallImage"
          :fallback="analysis.player.hero.name"
          kind="hero"
          size="xl"
          elevated
        />

        <div class="match-hero-dossier__titles">
          <component :is="headingTag" :id="headingId" class="match-hero-dossier__hero">
            {{ analysis.player.hero.name }}
          </component>

          <NuxtLink
            class="match-hero-dossier__persona-link"
            :to="`/player/${analysis.player.accountId}`"
            :title="t('match.dossier.openPlayerCardTitle', { name: analysis.player.personaName })"
          >
            <span class="match-hero-dossier__persona">{{ analysis.player.personaName }}</span>
            <ArrowUpRight class="match-hero-dossier__persona-arrow" :size="12" :stroke-width="2" aria-hidden="true" />
          </NuxtLink>

          <div class="match-hero-dossier__faction">
            <TeamLogo :team="analysis.player.team" size="xs" />
            <RankBadge
              v-if="analysis.player.rank"
              :rank="analysis.player.rank"
              size="xs"
              variant="tag"
              :title="playerRankTitle"
            />
          </div>
        </div>
      </div>

      <div class="match-hero-dossier__badges">
        <UiBadge
          variant="stamp"
          :tone="analysis.player.won ? 'good' : 'danger'"
        >
          {{ analysis.player.won ? t('match.dossier.win') : t('match.dossier.loss') }}
        </UiBadge>
        <UiBadge
          v-if="primaryVerdict"
          variant="stamp"
          :tone="verdictToBadgeTone(primaryVerdict)"
        >
          {{ formatVerdictLabel(primaryVerdict, rating?.abandonMatchTimeS) }}
        </UiBadge>
        <UiBadge
          v-if="analysis.offMetaFlair?.kind === 'chef'"
          variant="tag"
          tone="neutral"
          :title="analysis.offMetaFlair.detail"
        >
          <ChefHat :size="12" :stroke-width="2" aria-hidden="true" />
          {{ analysis.offMetaFlair.label }}
        </UiBadge>
      </div>

      <!-- Comic Callout Bubble for Archetype / Verdict Summary -->
      <p class="match-hero-dossier__bubble">
        {{ archetypeSummary }}
      </p>

      <!-- Compact Match Rating Summary (detailed pillar breakdown lives in Overview) -->
      <section v-if="rating" class="match-hero-dossier__rating-block" :aria-label="t('match.dossier.ratingAria')">
        <div class="match-hero-dossier__rating-head">
          <span class="match-hero-dossier__rating-lbl">{{ t('match.dossier.lobbyRating') }}</span>
          <strong class="match-hero-dossier__rating-score">{{ rating.score }} / 99</strong>
        </div>
        <p class="match-hero-dossier__rating-role">
          {{ t('match.dossier.teamMedianDelta', { role: formatRoleLabel(rating.roleProfile), delta: `${rating.teamMedianDelta >= 0 ? '+' : ''}${rating.teamMedianDelta}` }) }}
        </p>
      </section>

      <!-- Ledger Block: Build Efficiency & EHP -->
      <section class="match-hero-dossier__build-block" :aria-label="t('match.dossier.buildEfficiencyAria')">
        <div class="match-hero-dossier__build-head">
          <span class="match-hero-dossier__build-lbl">{{ t('match.dossier.buildEfficiency') }}</span>
          <strong class="match-hero-dossier__build-val">{{ analysis.buildAlignmentScore }}%</strong>
        </div>

        <dl v-if="analysis.efficiencyBreakdown" class="match-hero-dossier__breakdown">
          <UiStat
            :label="t('match.dossier.utilityRatio')"
            :value="`${analysis.efficiencyBreakdown.utilityRatioPct}%`"
            layout="inline"
            size="sm"
          />
          <UiStat
            :label="t('match.dossier.investments4800')"
            :value="`${analysis.efficiencyBreakdown.investmentEfficiencyPct}%`"
            layout="inline"
            size="sm"
          />
          <UiStat
            :label="t('match.dossier.threatCoverage')"
            :value="`${analysis.efficiencyBreakdown.threatCoveragePct}%`"
            layout="inline"
            size="sm"
          />
          <UiStat
            v-if="analysis.efficiencyBreakdown.recommendedEhp > 0"
            :label="t('match.dossier.buildEhp')"
            :hint="t('match.dossier.buildEhpHint')"
            hint-align="right"
            :value="formatNumber(analysis.efficiencyBreakdown.actualEhp)"
            :sub="`/ ${formatNumber(analysis.efficiencyBreakdown.recommendedEhp)}`"
            layout="inline"
            size="sm"
          />
        </dl>
      </section>

      <dl class="match-hero-dossier__kpis">
        <UiStat
          :label="t('match.dossier.kpiKda')"
          :value="`${analysis.player.kills} / ${analysis.player.deaths} / ${analysis.player.assists}`"
          boxed
        />
        <UiStat :label="t('match.dossier.kpiSouls')" tone="soul" boxed>
          <SoulIcon :size="12" />
          {{ formatSoulsExact(analysis.player.netWorth) }}
        </UiStat>
        <UiStat
          :label="t('match.dossier.kpiRankSample')"
          :sub="rankSampleSub"
          boxed
        >
          <RankBadge
            :rank="analysis.statsFilterRank"
            label-suffix="+"
            size="xs"
            variant="inline"
          />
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

  @include comic-panel(var(--shadow-ink-md));

  border-top: 3px solid var(--color-border-brass);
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

  &__corner-stamp {
    position: absolute;
    top: var(--space-sm);
    right: var(--space-sm);
    z-index: 2;
  }

  &__grade {
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: 700;
    line-height: 1;
    min-width: 28px;
    text-align: center;
  }

  &__inner {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: var(--space-sm);
    padding: var(--space-md);
  }

  &__identity {
    display: grid;
    grid-template-columns: 84px minmax(0, 1fr);
    align-items: start;
    gap: var(--space-sm);
    padding-right: 58px;
    min-width: 0;
  }

  &__titles {
    display: flex;
    flex-direction: column;
    gap: var(--space-3xs);
    min-width: 0;
  }

  &__hero {
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: 700;
    letter-spacing: 0.015em;
    line-height: 1.15;
    color: var(--color-text-primary);
  }

  &__persona-link {
    display: inline-flex;
    align-items: center;
    gap: var(--space-3xs);
    min-height: 24px;
    max-width: 100%;
    color: var(--color-text-muted);
    border-radius: var(--radius-xs);
    transition: color var(--transition-fast);

    @include focus-ring;

    &:hover {
      color: var(--color-brass-text);
    }
  }

  &__persona {
    font-size: var(--text-xs);
    color: inherit;

    @include truncate;
  }

  &__persona-arrow {
    flex-shrink: 0;
  }

  &__badges {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2xs);
  }

  &__faction {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-xs);
    margin-top: var(--space-2xs);
  }

  &__bubble {
    position: relative;
    margin: var(--space-3xs) 0 0;
    padding: var(--space-xs) var(--space-sm);
    font-size: var(--text-xs);
    line-height: 1.45;
    color: var(--color-text-secondary);
    background: var(--color-bg-elevated);
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-xs);

    &::before {
      content: '';
      position: absolute;
      top: -6px;
      left: 34px;
      width: 10px;
      height: 10px;
      background: var(--color-bg-elevated);
      border-left: 1px solid var(--color-border-subtle);
      border-top: 1px solid var(--color-border-subtle);
      transform: rotate(45deg);
    }
  }

  &__rating-block {
    display: flex;
    flex-direction: column;
    gap: var(--space-xs);
    padding: var(--space-sm);
    background: var(--color-bg-inset);
    border-left: 3px solid var(--color-border-brass);
    border-radius: var(--radius-xs);
  }

  &__rating-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-xs);
  }

  &__rating-lbl {
    @include eyebrow-label;
  }

  &__rating-score {
    @include tabular-nums;

    font-family: var(--font-display);
    font-size: var(--text-base);
    font-weight: 700;
    color: var(--color-text-primary);
  }

  &__rating-role {
    @include tabular-nums;

    font-size: var(--text-2xs);
    line-height: 1.3;
    color: var(--color-text-muted);
  }

  &__build-block {
    display: flex;
    flex-direction: column;
    gap: var(--space-xs);
    padding: var(--space-sm);
    background: var(--color-bg-inset);
    border-radius: var(--radius-xs);
  }

  &__build-head {
    display: flex;
    align-items: baseline;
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

    font-family: var(--font-display);
    font-size: var(--text-base);
    font-weight: 700;
    color: var(--color-brass-text);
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
