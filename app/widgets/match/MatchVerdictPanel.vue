<script setup lang="ts">
import type {
  MatchOverviewSummary,
  MatchRosterPlayer,
  PlayerPerformanceRating,
} from '~~/shared/types/deadlock'
import type { MeterSegment } from '~/components/ui/Meter.vue'
import { AlertTriangle, ArrowRight, Award, Flame, ShieldAlert, TrendingUp } from '@lucide/vue'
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

function focusTurningPoint() {
  const tp = props.overview.turningPoint
  if (tp) {
    emit('focusWindow', {
      startTimeS: tp.startTimeS,
      endTimeS: tp.endTimeS,
      view: 'timeline',
    })
    return
  }
  const maxS = props.overview.timeline.at(-1)?.timeS ?? 1800
  emit('focusWindow', {
    startTimeS: Math.round(maxS * 0.4),
    endTimeS: Math.round(maxS * 0.7),
    view: 'timeline',
  })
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

const actOneSummary = computed(() => {
  if (props.overview.isBrawlMode || props.overview.lanes.length === 0) {
    const t0 = props.overview.teams[0]
    const t1 = props.overview.teams[1]
    const dmgLeader: 0 | 1 = t0.playerDamage >= t1.playerDamage
      ? 0
      : 1
    const dmgDiff = Math.abs(t0.playerDamage - t1.playerDamage)
    return {
      isBrawl: true,
      kicker: 'АКТ I · ТЕМП БОЯ И УРОН',
      headline: `${formatTeamName(dmgLeader)} диктует темп (+${formatSouls(dmgDiff)} урона)`,
      subline: `Hard CC: ${t0.hardCcSeconds} с против ${t1.hardCcSeconds} с · Таверна: ${formatDurationShort(t0.totalDeadTimeS)} vs ${formatDurationShort(t1.totalDeadTimeS)}`,
      lanes: [] as typeof props.overview.lanes,
      firstGuardianText: null as string | null,
    }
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
    isBrawl: false,
    kicker: 'АКТ I · 00:00 - 09:00 · РИТУАЛ ЛИНИЙ',
    headline,
    subline: `Счет линий: ${formatTeamName(0)} ${team0Wins} : ${team1Wins} ${formatTeamName(1)}`,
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

const activeCauses = computed(() => props.overview.rootCausesByTeam[activeTeamIndex.value])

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
    title="Хроника матча в 3 актах и ключевые факторы"
    :subtitle="overview.scenarioDetail"
    caption="СВОДКА МАТЧА"
    heading-id="match-verdict-heading"
    tone="accent"
    halftone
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

    <!-- Upper Tier: 3-Act Comic Storyboard -->
    <div class="verdict-acts">
      <!-- Act I: Laning / Brawl Tempo -->
      <article class="act-frame">
        <span class="act-frame__caption">{{ actOneSummary.kicker }}</span>
        <h3 class="act-frame__headline">
          {{ actOneSummary.headline }}
        </h3>
        <p class="act-frame__sub">
          {{ actOneSummary.subline }}
        </p>

        <ul v-if="actOneSummary.lanes.length > 0" class="act-lanes">
          <li v-for="lane in actOneSummary.lanes" :key="lane.laneIndex" class="act-lanes__row">
            <span class="act-lanes__name">{{ lane.laneName }}</span>
            <span
              class="act-lanes__diff"
              :class="lane.winner === 0 ? 'act-lanes__diff--amber' : lane.winner === 1 ? 'act-lanes__diff--sapphire' : ''"
            >
              {{ lane.winner === null ? 'Ровно' : `${formatTeamName(lane.winner)} +${formatSouls(Math.abs(lane.netWorthDiffAt9m))}` }}
            </span>
          </li>
        </ul>

        <p v-if="actOneSummary.firstGuardianText" class="act-frame__foot-note">
          {{ actOneSummary.firstGuardianText }}
        </p>
      </article>

      <!-- Act II: Climax / Turning Point -->
      <article class="act-frame act-frame--climax">
        <span class="act-frame__caption act-frame__caption--brass">
          <Flame :size="12" :stroke-width="2.2" aria-hidden="true" />
          АКТ II · ПЕРЕЛОМ РИТУАЛА
        </span>

        <h3 class="act-frame__headline">
          {{ overview.turningPoint ? `${overview.turningPoint.startMinute}-${overview.turningPoint.endMinute} мин · ${overview.scenarioLabel}` : overview.scenarioLabel }}
        </h3>

        <p class="act-frame__detail">
          {{ overview.turningPoint?.summary || overview.scenarioDetail }}
        </p>

        <div class="act-frame__actions">
          <UiButton variant="secondary" size="sm" @click="focusTurningPoint">
            <span>Отметить на гравюре и реплее</span>
            <ArrowRight :size="13" :stroke-width="2.2" aria-hidden="true" />
          </UiButton>
        </div>
      </article>

      <!-- Act III: Patron's Verdict (MVP / SVP / Low Impact) -->
      <article class="act-frame act-frame--verdict">
        <span class="act-frame__caption">АКТ III · ВЕРДИКТ ПАТРОНА</span>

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
                <strong class="figure-card__hero">{{ card.player.hero.name }}</strong>
                <span class="figure-card__meta">
                  {{ card.player.personaName }} · {{ card.player.kills }}/{{ card.player.deaths }}/{{ card.player.assists }}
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
      </article>
    </div>

    <!-- Lower Tier: Root Causes Ledger + Faction Macro Duel -->
    <div class="verdict-body">
      <section class="verdict-causes" aria-labelledby="verdict-causes-heading">
        <header class="verdict-causes__head">
          <h3 id="verdict-causes-heading" class="verdict-causes__title">
            {{ activeTeamIndex === winningTeam ? `За счет чего победила ${formatTeamName(activeTeamIndex)}` : `Чего не хватило ${formatTeamName(activeTeamIndex)} для победы` }}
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
            :class="`verdict-cause--${cause.severity}`"
          >
            <div class="verdict-cause__head">
              <strong class="verdict-cause__title">
                <AlertTriangle v-if="cause.severity === 'high'" :size="14" :stroke-width="2.1" aria-hidden="true" />
                {{ cause.title }}
              </strong>
              <UiBadge variant="tag" :tone="severityToBadgeTone(cause.severity)" size="sm">
                {{ cause.metricLabel }}
              </UiBadge>
            </div>
            <p class="verdict-cause__detail">
              {{ cause.detail }}
            </p>
            <div class="verdict-cause__foot">
              <UiButton
                variant="ghost"
                size="sm"
                @click="focusForCause(cause.category)"
              >
                Показать на графике и реплее
                <ArrowRight :size="13" :stroke-width="2" aria-hidden="true" />
              </UiButton>
            </div>
          </li>
        </ul>
      </section>

      <section class="verdict-compare" aria-labelledby="verdict-compare-heading">
        <header class="verdict-compare__head">
          <h3 id="verdict-compare-heading" class="verdict-compare__title">
            Макро-дуэль фракций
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
      </section>
    </div>
  </UiPanel>
</template>

<style lang="scss" scoped>
.verdict-acts {
  display: grid;
  grid-template-columns: 1fr;
  gap: var(--space-md);
  align-items: start;

  @include bp-lg {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.05fr) minmax(0, 1.25fr);
  }
}

.act-frame {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  padding: var(--space-md);
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border-default);
  border-radius: var(--radius-sm);

  &--climax {
    background-color: var(--color-bg-elevated);
    border-color: var(--color-border-strong);
    border-top: 3px solid var(--color-border-brass);
  }

  &__caption {
    @include caption-plate;

    align-self: flex-start;

    &--brass {
      background: var(--color-stamp-gold-bg);
      color: var(--color-stamp-gold-fg);
    }
  }

  &__headline {
    font-family: var(--font-display);
    font-size: var(--text-base);
    font-weight: 700;
    letter-spacing: 0.04em;
    line-height: 1.2;
    text-transform: uppercase;
    color: var(--color-text-primary);
  }

  &__sub {
    @include tabular-nums;

    font-size: var(--text-2xs);
    color: var(--color-text-muted);
  }

  &__detail {
    font-size: var(--text-xs);
    line-height: 1.5;
    color: var(--color-text-secondary);
    flex: 1;
  }

  &__actions {
    margin-top: auto;
    padding-top: var(--space-xs);
  }

  &__foot-note {
    @include tabular-nums;

    margin-top: auto;
    padding-top: var(--space-xs);
    border-top: 1px dashed var(--color-border-default);
    font-size: var(--text-2xs);
    color: var(--color-text-secondary);
  }
}

.act-lanes {
  display: flex;
  flex-direction: column;
  gap: var(--space-3xs);
  margin-top: var(--space-2xs);

  &__row {
    @include tabular-nums;

    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-xs);
    padding: var(--space-3xs) var(--space-xs);
    background: var(--color-bg-inset);
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-xs);
    font-size: var(--text-2xs);
  }

  &__name {
    font-weight: 600;
    color: var(--color-text-secondary);
  }

  &__diff {
    font-weight: 600;
    color: var(--color-text-muted);

    &--amber {
      color: var(--color-team-amber-text);
    }

    &--sapphire {
      color: var(--color-team-sapphire-text);
    }
  }
}

.verdict-figures {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
}

.figure-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  padding: var(--space-xs) var(--space-sm);
  background: var(--color-bg-surface);
  border: 1px solid var(--color-border-default);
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
    gap: 2px;
    min-width: 0;
  }

  &__hero {
    font-family: var(--font-display);
    font-size: var(--text-sm);
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--color-text-primary);

    @include truncate;
  }

  &__meta {
    @include tabular-nums;

    font-size: var(--text-2xs);
    color: var(--color-text-secondary);

    @include truncate;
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
    gap: 2px;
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
  border-top: 4px double var(--color-border-default);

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
    font-family: var(--font-display);
    font-size: var(--text-base);
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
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
    font-family: var(--font-display);
    font-size: var(--text-base);
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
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
