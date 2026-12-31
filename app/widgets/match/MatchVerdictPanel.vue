<script setup lang="ts">
import type {
  MatchOverviewSummary,
  MatchRosterPlayer,
  PlayerPerformanceRating,
} from '~~/shared/types/deadlock'
import type { MeterSegment } from '~/components/ui/Meter.vue'
import { AlertTriangle, ArrowRight, Award, ShieldAlert, TrendingUp } from '@lucide/vue'
import {
  formatDuration,
  formatDurationShort,
  formatRoleLabel,
  formatSouls,
  formatSoulsExact,
  formatTeamName,
  formatVerdictLabel,
  gradeToBadgeTone,
  severityToBadgeTone,
} from '~/utils/formatters'

const props = defineProps<{
  overview: MatchOverviewSummary
  players: MatchRosterPlayer[]
  winningTeam: 0 | 1
}>()

const emit = defineEmits<{
  selectPlayer: [accountId: number]
  focusWindow: [payload: { startTimeS: number, endTimeS: number, view?: 'timeline' | 'economy' }]
}>()

function focusForCause(category: MatchOverviewSummary['rootCausesByTeam'][0][number]['category']) {
  const maxS = props.overview.timeline.at(-1)?.timeS ?? 1800
  if (category === 'turning_point' && props.overview.turningPoint) {
    emit('focusWindow', {
      startTimeS: props.overview.turningPoint.startTimeS,
      endTimeS: props.overview.turningPoint.endTimeS,
      view: 'timeline',
    })
    return
  }
  if (category === 'laning') {
    emit('focusWindow', {
      startTimeS: 0,
      endTimeS: Math.min(maxS, 540),
      view: 'economy',
    })
    return
  }
  if (category === 'economy') {
    emit('focusWindow', { startTimeS: 0, endTimeS: maxS, view: 'economy' })
    return
  }
  if (category === 'mid_boss') {
    const mb = props.overview.events.find(e => e.kind === 'mid_boss' || e.kind === 'rejuvenator_steal')
    if (mb) {
      emit('focusWindow', {
        startTimeS: Math.max(0, mb.timeS - 90),
        endTimeS: Math.min(maxS, mb.timeS + 60),
        view: 'timeline',
      })
      return
    }
  }
  emit('focusWindow', {
    startTimeS: Math.min(maxS, 1200),
    endTimeS: maxS,
    view: 'timeline',
  })
}

function canFocusCause(category: MatchOverviewSummary['rootCausesByTeam'][0][number]['category']): boolean {
  if (category === 'turning_point')
    return Boolean(props.overview.turningPoint)
  if (category === 'laning')
    return !props.overview.isBrawlMode && props.overview.lanes.length > 0
  if (category === 'mid_boss')
    return props.overview.events.some(e => e.kind === 'mid_boss' || e.kind === 'rejuvenator_steal')
  return false
}

const losingTeam = computed<0 | 1>(() => (props.winningTeam === 0
  ? 1
  : 0))
const perspectiveTeam = ref<string>(String(losingTeam.value))

watch(
  () => props.winningTeam,
  (winner) => {
    perspectiveTeam.value = String(winner === 0
      ? 1
      : 0)
  },
)

const activeTeamIndex = computed<0 | 1>(() => (perspectiveTeam.value === '1'
  ? 1
  : 0))

const teamSwitchOptions = computed(() => [
  {
    value: '0',
    label: formatTeamName(0),
  },
  {
    value: '1',
    label: formatTeamName(1),
  },
])

const playerByAccount = computed(() => {
  const map = new Map<number, MatchRosterPlayer>()
  for (const p of props.players)
    map.set(p.accountId, p)
  return map
})

const ratingByAccount = computed(() => {
  const map = new Map<number, PlayerPerformanceRating>()
  for (const r of props.overview.ratings)
    map.set(r.accountId, r)
  return map
})

const laningSummary = computed(() => {
  if (props.overview.isBrawlMode || props.overview.lanes.length === 0) {
    return null
  }

  let team0Wins = 0
  let team1Wins = 0
  let totalDiff = 0
  let earliestGuardian: { team: 0 | 1, timeS: number, laneName: string } | null = null

  for (const lane of props.overview.lanes) {
    if (lane.winner === 0)
      team0Wins++
    else if (lane.winner === 1)
      team1Wins++
    totalDiff += lane.netWorthDiffAt9m

    if (lane.guardianWinner !== null && lane.guardianTimeS !== null) {
      if (!earliestGuardian || lane.guardianTimeS < earliestGuardian.timeS) {
        earliestGuardian = {
          team: lane.guardianWinner,
          timeS: lane.guardianTimeS,
          laneName: lane.laneName,
        }
      }
    }
  }

  const leaderTeam: 0 | 1 | null = totalDiff > 600
    ? 0
    : totalDiff < -600
      ? 1
      : null

  const headline = leaderTeam === null
    ? `Равный лайнинг к 9:00 (${team0Wins}:${team1Wins} по линиям)`
    : `${formatTeamName(leaderTeam)} +${formatSoulsExact(Math.abs(totalDiff))} к 9:00`

  return {
    headline,
    subline: `Линии: ${formatTeamName(0)} ${team0Wins} : ${team1Wins} ${formatTeamName(1)}`,
    lanes: props.overview.lanes,
    firstGuardianText: earliestGuardian
      ? `Первый Guardian: ${formatTeamName(earliestGuardian.team)} (${earliestGuardian.laneName}, ${formatDuration(earliestGuardian.timeS)})`
      : null,
  }
})

interface HighlightCard {
  key: string
  tag: 'mvp' | 'svp' | 'ruiner'
  label: string
  tone: 'soul' | 'accent' | 'danger'
  player: MatchRosterPlayer
  rating: PlayerPerformanceRating
  reasons: string[]
}

const highlightCards = computed<HighlightCard[]>(() => {
  const cards: HighlightCard[] = []
  const pushCard = (accountId: number | null, tag: 'mvp' | 'svp' | 'ruiner', label: string, tone: 'soul' | 'accent' | 'danger') => {
    if (!accountId)
      return
    const player = playerByAccount.value.get(accountId)
    const rating = ratingByAccount.value.get(accountId)
    if (!player || !rating)
      return
    const reasons = tag === 'ruiner'
      ? rating.ruinReasons
      : rating.factors
          .filter(f => f.direction === 'positive')
          .slice(0, 2)
          .map(f => `${f.label}: ${f.detail}`)
    cards.push({
      key: `${tag}-${accountId}`,
      tag,
      label,
      tone,
      player,
      rating,
      reasons,
    })
  }

  pushCard(props.overview.mvpAccountId, 'mvp', 'MVP матча', 'accent')
  pushCard(props.overview.svpAccountId, 'svp', 'SVP проигравших', 'soul')
  for (const ruinerId of props.overview.ruinerAccountIds) {
    const rating = ratingByAccount.value.get(ruinerId)
    const label = rating?.verdicts.includes('leaver')
      ? formatVerdictLabel('leaver', rating.abandonMatchTimeS)
      : 'Низкий импакт'
    pushCard(ruinerId, 'ruiner', label, 'danger')
  }
  return cards
})

const isWinningPerspective = computed(() => activeTeamIndex.value === props.winningTeam)
const activeCauses = computed(() => props.overview.rootCausesByTeam[activeTeamIndex.value])

function causeBadgeTone(severity: MatchOverviewSummary['rootCausesByTeam'][0][number]['severity']) {
  if (!isWinningPerspective.value)
    return severityToBadgeTone(severity)
  if (severity === 'high')
    return 'good' as const
  if (severity === 'medium')
    return 'accent' as const
  return 'neutral' as const
}

function causeModifierClass(severity: MatchOverviewSummary['rootCausesByTeam'][0][number]['severity']) {
  return isWinningPerspective.value
    ? `verdict-cause--positive-${severity}`
    : `verdict-cause--${severity}`
}

const team0 = computed(() => props.overview.teams[0])
const team1 = computed(() => props.overview.teams[1])

function splitMeter(v0: number, v1: number): MeterSegment[] {
  const total = Math.max(1, v0 + v1)
  const pct0 = Math.round((v0 / total) * 100)
  return [
    { key: 'team0', pct: pct0, tone: 'weapon' },
    { key: 'team1', pct: 100 - pct0, tone: 'sapphire' },
  ]
}

const comparisonBars = computed(() => {
  const rows = [
    {
      key: 'souls',
      label: 'Души команды',
      v0Label: formatSouls(team0.value.netWorth),
      v1Label: formatSouls(team1.value.netWorth),
      segments: splitMeter(team0.value.netWorth, team1.value.netWorth),
    },
    {
      key: 'damage',
      label: 'Урон по героям',
      v0Label: formatSouls(team0.value.playerDamage),
      v1Label: formatSouls(team1.value.playerDamage),
      segments: splitMeter(team0.value.playerDamage, team1.value.playerDamage),
    },
    {
      key: 'cc',
      label: 'Hard CC (сек)',
      v0Label: `${team0.value.hardCcSeconds} с`,
      v1Label: `${team1.value.hardCcSeconds} с`,
      segments: splitMeter(team0.value.hardCcSeconds, team1.value.hardCcSeconds),
    },
    {
      key: 'tavern',
      label: 'Время в таверне',
      v0Label: formatDurationShort(team0.value.totalDeadTimeS),
      v1Label: formatDurationShort(team1.value.totalDeadTimeS),
      segments: splitMeter(team0.value.totalDeadTimeS, team1.value.totalDeadTimeS),
    },
  ]
  if (!props.overview.isBrawlMode) {
    rows.splice(2, 0, {
      key: 'boss',
      label: 'Урон по объектам',
      v0Label: formatSouls(team0.value.bossDamage),
      v1Label: formatSouls(team1.value.bossDamage),
      segments: splitMeter(team0.value.bossDamage, team1.value.bossDamage),
    })
  }
  return rows
})
</script>

<template>
  <UiPanel
    title="Итоги и ключевые факторы"
    :subtitle="overview.scenarioDetail"
    caption="СВОДКА МАТЧА"
    heading-id="match-verdict-heading"
    tone="accent"
  >
    <template #actions>
      <UiBadge variant="stamp" tone="accent" size="md">
        <TrendingUp :size="13" :stroke-width="2.2" aria-hidden="true" />
        {{ overview.scenarioLabel }}
      </UiBadge>
      <UiBadge
        v-if="overview.ruinerAccountIds.length === 0"
        variant="tag"
        tone="neutral"
        size="md"
      >
        Критических просадок нет
      </UiBadge>
    </template>

    <!-- Upper Tier: Balanced Row of Key Players (MVP / SVP / Low Impact) -->
    <div v-if="highlightCards.length > 0" class="verdict-figures">
      <div
        v-for="card in highlightCards"
        :key="card.key"
        class="figure-card"
        :class="`figure-card--${card.tone}`"
      >
        <div class="figure-card__head">
          <UiBadge variant="stamp" :tone="card.tone" size="sm">
            <ShieldAlert v-if="card.tag === 'ruiner'" :size="11" :stroke-width="2.2" aria-hidden="true" />
            <Award v-else :size="11" :stroke-width="2.2" aria-hidden="true" />
            {{ card.label }}
          </UiBadge>
          <UiBadge
            class="figure-card__grade"
            variant="stamp"
            :tone="gradeToBadgeTone(card.rating.grade)"
            size="sm"
            tilted
          >
            {{ card.rating.grade }}
          </UiBadge>
        </div>

        <button
          type="button"
          class="figure-card__hero-btn"
          @click="emit('selectPlayer', card.player.accountId)"
        >
          <span class="figure-card__portrait">
            <img
              v-if="card.player.hero.cardImage || card.player.hero.smallImage"
              :src="card.player.hero.cardImage || card.player.hero.smallImage"
              alt=""
              aria-hidden="true"
              width="44"
              height="54"
            >
          </span>
          <span class="figure-card__identity">
            <strong class="figure-card__hero" :title="card.player.hero.name">{{ card.player.hero.name }}</strong>
            <span
              class="figure-card__meta"
              :title="`${card.player.personaName} · ${card.player.kills}/${card.player.deaths}/${card.player.assists}`"
            >
              <span class="figure-card__persona">{{ card.player.personaName }}</span>
              <span class="figure-card__kda">· {{ card.player.kills }}/{{ card.player.deaths }}/{{ card.player.assists }}</span>
            </span>
            <span class="figure-card__role">{{ formatRoleLabel(card.rating.roleProfile) }}</span>
          </span>
        </button>

        <div v-if="card.reasons.length > 0" class="figure-card__reasons">
          <p v-if="card.tag === 'ruiner'" class="figure-card__reasons-title">
            Ключевые просадки:
          </p>
          <ul class="figure-card__list">
            <li v-for="reason in card.reasons" :key="reason">
              {{ reason }}
            </li>
          </ul>
        </div>
      </div>
    </div>

    <!-- Lower Tier: Root Causes + Team Comparison & Laning -->
    <div class="verdict-body">
      <section class="verdict-causes" aria-labelledby="verdict-causes-heading">
        <header class="verdict-causes__head">
          <h3 id="verdict-causes-heading" class="verdict-causes__title">
            {{ isWinningPerspective ? `За счёт чего победила ${formatTeamName(activeTeamIndex)}` : `Чего не хватило ${formatTeamName(activeTeamIndex)} для победы` }}
          </h3>
          <UiSegmented
            v-model="perspectiveTeam"
            :options="teamSwitchOptions"
            legend="Выбор перспективы команды"
            size="sm"
          />
        </header>

        <ul class="verdict-causes__list">
          <li
            v-for="cause in activeCauses"
            :key="cause.id"
            class="verdict-cause"
            :class="causeModifierClass(cause.severity)"
          >
            <div class="verdict-cause__head">
              <strong class="verdict-cause__title">
                <TrendingUp
                  v-if="isWinningPerspective && cause.severity !== 'low'"
                  class="verdict-cause__icon verdict-cause__icon--positive"
                  :size="14"
                  :stroke-width="2.1"
                  aria-hidden="true"
                />
                <AlertTriangle
                  v-else-if="!isWinningPerspective && cause.severity === 'high'"
                  :size="14"
                  :stroke-width="2.1"
                  aria-hidden="true"
                />
                {{ cause.title }}
              </strong>
              <UiBadge variant="tag" :tone="causeBadgeTone(cause.severity)" size="sm">
                {{ cause.metricLabel }}
              </UiBadge>
            </div>
            <p class="verdict-cause__detail">
              {{ cause.detail }}
            </p>
            <div v-if="canFocusCause(cause.category)" class="verdict-cause__foot">
              <UiButton
                variant="ghost"
                size="sm"
                @click="focusForCause(cause.category)"
              >
                Показать на графике
                <ArrowRight :size="13" :stroke-width="2" aria-hidden="true" />
              </UiButton>
            </div>
          </li>
        </ul>
      </section>

      <section class="verdict-compare" aria-labelledby="verdict-compare-heading">
        <header class="verdict-compare__head">
          <h3 id="verdict-compare-heading" class="verdict-compare__title">
            Сравнение команд
          </h3>
          <div class="verdict-compare__teams">
            <span class="verdict-compare__team verdict-compare__team--amber">
              <TeamLogo :team="0" size="xs" />
            </span>
            <span class="verdict-compare__vs">vs</span>
            <span class="verdict-compare__team verdict-compare__team--sapphire">
              <TeamLogo :team="1" size="xs" />
            </span>
          </div>
        </header>

        <dl v-if="!overview.isBrawlMode" class="verdict-compare__kpis">
          <UiStat
            label="Walker'ы"
            :value="`${team0.walkersDestroyed} : ${team1.walkersDestroyed}`"
            boxed
            size="sm"
          />
          <UiStat
            label="Flex-слоты"
            :value="`${team0.unlockedFlexSlots} : ${team1.unlockedFlexSlots}`"
            boxed
            size="sm"
          />
          <UiStat
            label="Rejuvenator"
            :value="`${team0.midBossClaims} : ${team1.midBossClaims}`"
            boxed
            size="sm"
          />
        </dl>

        <ul class="verdict-compare__bars">
          <li v-for="bar in comparisonBars" :key="bar.key" class="verdict-bar">
            <div class="verdict-bar__row">
              <span class="verdict-bar__val verdict-bar__val--amber">{{ bar.v0Label }}</span>
              <span class="verdict-bar__label">{{ bar.label }}</span>
              <span class="verdict-bar__val verdict-bar__val--sapphire">{{ bar.v1Label }}</span>
            </div>
            <UiMeter
              :segments="bar.segments"
              height="sm"
              striped
              :aria-label="`${bar.label}: ${formatTeamName(0)} ${bar.v0Label}, ${formatTeamName(1)} ${bar.v1Label}`"
            />
          </li>
        </ul>

        <div v-if="laningSummary" class="verdict-laning">
          <div class="verdict-laning__head">
            <span class="verdict-laning__label">Лайнинг (0-9 мин)</span>
            <strong class="verdict-laning__headline">{{ laningSummary.headline }}</strong>
          </div>
          <p class="verdict-laning__foot">
            {{ laningSummary.subline }}<template v-if="laningSummary.firstGuardianText">
              · {{ laningSummary.firstGuardianText }}
            </template>
          </p>
        </div>
      </section>
    </div>
  </UiPanel>
</template>

<style lang="scss" scoped>
.verdict-figures {
  display: grid;
  grid-template-columns: 1fr;
  gap: var(--space-sm);
  align-items: stretch;

  @include bp-md {
    grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  }
}

.verdict-laning {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  margin-top: var(--space-xs);
  padding-top: var(--space-sm);
  border-top: 1px solid var(--color-border-subtle);

  &__head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-2xs) var(--space-xs);
  }

  &__label {
    @include eyebrow-label;
  }

  &__headline {
    @include tabular-nums;

    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--color-text-primary);
  }

  &__foot {
    @include tabular-nums;

    font-size: var(--text-2xs);
    color: var(--color-text-muted);
  }
}

.figure-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  padding: var(--space-sm);
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border-subtle);
  border-left-width: 4px;
  border-radius: var(--radius-xs);

  &--accent {
    border-left-color: var(--color-border-brass);
  }

  &--soul {
    border-left-color: var(--color-team-sapphire);
  }

  &--danger {
    border-left-color: var(--color-status-danger);
  }

  &__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-xs);
  }

  &__grade {
    min-width: 36px;
    padding-inline: var(--space-2xs);
  }

  &__hero-btn {
    display: flex;
    align-items: center;
    gap: var(--space-sm);
    width: 100%;
    padding: var(--space-3xs);
    margin: calc(var(--space-3xs) * -1);
    text-align: left;
    background: transparent;
    border: 0;
    border-radius: var(--radius-xs);
    transition: background-color var(--transition-fast);

    @include focus-ring;

    &:hover {
      background: var(--color-bg-hover);
    }
  }

  &__portrait {
    display: block;
    width: 44px;
    height: 54px;
    flex-shrink: 0;
    background: var(--color-art-well);
    border: var(--border-ink-thin);
    border-radius: var(--radius-xs);
    box-shadow: var(--shadow-ink-xs);
    overflow: hidden;

    img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      object-position: center 12%;
    }
  }

  &__identity {
    display: flex;
    flex-direction: column;
    gap: var(--space-3xs);
    min-width: 0;
  }

  &__hero {
    @include type-card-title;
    @include truncate;
  }

  &__meta {
    @include tabular-nums;

    display: flex;
    align-items: baseline;
    gap: var(--space-3xs);
    min-width: 0;
    font-size: var(--text-2xs);
    color: var(--color-text-secondary);
  }

  &__persona {
    min-width: 0;

    @include truncate;
  }

  &__kda {
    flex-shrink: 0;
    white-space: nowrap;
  }

  &__role {
    font-family: var(--font-mono);
    font-size: var(--text-2xs);
    color: var(--color-text-muted);
  }

  &__reasons {
    padding-top: var(--space-2xs);
    border-top: 1px dashed var(--color-border-default);
  }

  &__reasons-title {
    font-size: var(--text-2xs);
    font-weight: 600;
    color: var(--color-danger-text);
    margin-bottom: var(--space-3xs);
  }

  &__list {
    display: flex;
    flex-direction: column;
    gap: var(--space-3xs);
    font-size: var(--text-2xs);
    color: var(--color-text-secondary);
    padding-left: var(--space-md);
    list-style: disc;
  }
}

.verdict-body {
  display: grid;
  grid-template-columns: 1fr;
  gap: var(--space-lg);
  padding-top: var(--space-sm);
  border-top: 1px solid var(--color-border-subtle);

  @include bp-lg {
    grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr);
  }
}

.verdict-causes {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);

  &__head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-xs);
  }

  &__title {
    font-size: var(--text-base);
    font-weight: 600;
    line-height: 1.3;
    color: var(--color-text-primary);
  }

  &__list {
    display: flex;
    flex-direction: column;
    gap: var(--space-xs);
  }
}

.verdict-cause {
  display: flex;
  flex-direction: column;
  gap: var(--space-2xs);
  padding: var(--space-sm);
  background: var(--color-bg-inset);
  border: 1px solid var(--color-border-default);
  border-left-width: 4px;
  border-radius: var(--radius-xs);

  &--high {
    border-left-color: var(--color-status-danger);
  }

  &--medium {
    border-left-color: var(--color-border-brass);
  }

  &--low {
    border-left-color: var(--color-text-muted);
  }

  &--positive-high {
    border-left-color: var(--color-vitality);
  }

  &--positive-medium {
    border-left-color: var(--color-border-brass);
  }

  &--positive-low {
    border-left-color: var(--color-vitality);
  }

  &__icon {
    flex-shrink: 0;

    &--positive {
      color: var(--color-good-text);
    }
  }

  &__head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-xs);
  }

  &__title {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2xs);
    font-size: var(--text-sm);
    font-weight: 600;
    color: var(--color-text-primary);
  }

  &__detail {
    font-size: var(--text-xs);
    color: var(--color-text-secondary);
    line-height: 1.45;
  }

  &__foot {
    display: flex;
    justify-content: flex-end;
  }
}

.verdict-compare {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);

  &__head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-xs);
  }

  &__title {
    font-size: var(--text-base);
    font-weight: 600;
    line-height: 1.3;
    color: var(--color-text-primary);
  }

  &__teams {
    display: inline-flex;
    align-items: center;
    gap: var(--space-xs);
    font-size: var(--text-2xs);
    color: var(--color-text-muted);
  }

  &__team {
    display: inline-flex;
    align-items: center;
    font-weight: 600;

    &--amber {
      color: var(--color-team-amber-text);
    }

    &--sapphire {
      color: var(--color-team-sapphire-text);
    }
  }

  &__kpis {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: var(--space-xs);
  }

  &__bars {
    display: flex;
    flex-direction: column;
    gap: var(--space-sm);
  }
}

.verdict-bar {
  display: flex;
  flex-direction: column;
  gap: var(--space-3xs);

  &__row {
    @include tabular-nums;

    display: grid;
    grid-template-columns: 1fr auto 1fr;
    align-items: baseline;
    gap: var(--space-xs);
    font-size: var(--text-xs);
  }

  &__label {
    color: var(--color-text-muted);
    font-size: var(--text-2xs);
  }

  &__val {
    font-weight: 600;

    &--amber {
      color: var(--color-team-amber-text);
      text-align: left;
    }

    &--sapphire {
      color: var(--color-team-sapphire-text);
      text-align: right;
    }
  }
}
</style>
