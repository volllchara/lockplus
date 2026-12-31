<script setup lang="ts">
import type {
  MatchBuildAnalysis,
  PlayerPerformanceRating,
} from '~~/shared/types/deadlock'
import { ArrowUpRight, ChefHat } from '@lucide/vue'
import {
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

const primaryVerdict = computed(() => resolvePrimaryVerdict(props.rating ?? undefined))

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

const playerRankTitle = computed(() => {
  const rank = props.analysis.player.rank
  if (!rank)
    return undefined
  return props.analysis.player.rankSource === 'current'
    ? `Текущий ранг игрока: ${rank.label}`
    : `Ранг игрока в этом матче: ${rank.label}`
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
        <figure class="match-hero-dossier__portrait">
          <img
            v-if="analysis.player.hero.cardImage || analysis.player.hero.smallImage"
            :src="analysis.player.hero.cardImage || analysis.player.hero.smallImage"
            alt=""
            aria-hidden="true"
            width="84"
            height="106"
          >
        </figure>

        <div class="match-hero-dossier__titles">
          <component :is="headingTag" :id="headingId" class="match-hero-dossier__hero">
            {{ analysis.player.hero.name }}
          </component>

          <NuxtLink
            class="match-hero-dossier__persona-link"
            :to="`/player/${analysis.player.accountId}`"
            :title="`Открыть карточку игрока ${analysis.player.personaName}`"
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
          {{ analysis.player.won ? 'Победа' : 'Поражение' }}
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
      <section v-if="rating" class="match-hero-dossier__rating-block" aria-label="Оценка матча">
        <div class="match-hero-dossier__rating-head">
          <span class="match-hero-dossier__rating-lbl">Оценка в лобби</span>
          <strong class="match-hero-dossier__rating-score">{{ rating.score }} / 99</strong>
        </div>
        <p class="match-hero-dossier__rating-role">
          {{ formatRoleLabel(rating.roleProfile) }}
          · {{ rating.teamMedianDelta >= 0 ? '+' : '' }}{{ rating.teamMedianDelta }} от медианы команды
        </p>
      </section>

      <!-- Ledger Block: Build Efficiency & EHP -->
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
          <span v-if="analysis.statsFilterRank.imageUrl" class="match-hero-dossier__rank-well">
            <img
              :src="analysis.statsFilterRank.imageUrl"
              alt=""
              aria-hidden="true"
              width="14"
              height="14"
            >
          </span>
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

  &__portrait {
    width: 84px;
    height: 106px;
    overflow: hidden;
    background: var(--color-art-well);
    border: var(--border-ink);
    border-radius: var(--radius-xs);
    box-shadow: var(--shadow-ink-xs);

    img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      object-position: center 12%;
    }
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
    gap: 2px;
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
    margin: 2px 0 0;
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

  &__rank-well {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 18px;
    height: 18px;
    background: var(--color-art-well);
    border: 1px solid var(--color-border-ink);
    border-radius: var(--radius-xs);
    flex-shrink: 0;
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
