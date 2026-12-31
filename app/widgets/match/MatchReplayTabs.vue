<script setup lang="ts">
import type {
  MatchOverviewInteractions,
  MatchReplayEvent,
  MatchReplayPlayerSnapshot,
  MatchRosterPlayer,
} from '~~/shared/types/deadlock'
import { Swords, Trophy } from '@lucide/vue'
import { formatDuration, formatSouls, formatSoulsExact, formatTeamName } from '~/utils/formatters'

const props = defineProps<{
  interactions: MatchOverviewInteractions
  playerByAccount: Map<number, MatchRosterPlayer>
  currentTimeS: number
  focusedHeroId: number | null
}>()

const emit = defineEmits<{
  selectPlayer: [accountId: number]
  clearFocusHero: []
}>()

const activeTab = ref<string>('events')
const eventFilter = ref<string>('all')

const tabOptions = [
  { value: 'events', label: 'События' },
  { value: 'stats', label: 'Показатели' },
  { value: 'networth', label: 'Души' },
]

const eventFilterOptions = [
  { value: 'all', label: 'Все' },
  { value: 'items', label: 'Предметы' },
  { value: 'ability', label: 'Скиллы' },
  { value: 'kill', label: 'Убийства' },
  { value: 'objective', label: 'Объекты' },
]

function matchesEventFilter(ev: MatchReplayEvent): boolean {
  if (props.focusedHeroId && ev.actorAccountId !== props.focusedHeroId && ev.targetAccountId !== props.focusedHeroId)
    return false
  if (eventFilter.value === 'all')
    return true
  if (eventFilter.value === 'items')
    return ev.kind === 'purchase' || ev.kind === 'sell'
  if (eventFilter.value === 'objective')
    return ev.kind === 'objective' || ev.kind === 'mid_boss'
  return ev.kind === eventFilter.value
}

function eventVerb(kind: MatchReplayEvent['kind']): string {
  if (kind === 'purchase')
    return 'купил'
  if (kind === 'sell')
    return 'продал'
  if (kind === 'ability')
    return 'прокачал'
  if (kind === 'kill')
    return 'убил'
  return ''
}

function findLastEventIndexAtOrBefore(list: MatchReplayEvent[], targetS: number): number {
  let lo = 0
  let hi = list.length - 1
  let ans = -1
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1
    if (list[mid]!.timeS <= targetS) {
      ans = mid
      lo = mid + 1
    }
    else {
      hi = mid - 1
    }
  }
  return ans
}

const visibleEventRows = computed(() => {
  const list = props.interactions.events
  const startIdx = findLastEventIndexAtOrBefore(list, props.currentTimeS)
  const rows: Array<{
    event: MatchReplayEvent
    actor: MatchRosterPlayer | null
    target: MatchRosterPlayer | null
    verb: string
  }> = []

  for (let i = startIdx; i >= 0; i--) {
    const ev = list[i]!
    if (!matchesEventFilter(ev))
      continue
    rows.push({
      event: ev,
      actor: ev.actorAccountId
        ? props.playerByAccount.get(ev.actorAccountId) ?? null
        : null,
      target: ev.targetAccountId
        ? props.playerByAccount.get(ev.targetAccountId) ?? null
        : null,
      verb: eventVerb(ev.kind),
    })
    if (rows.length >= 60)
      break
  }
  return rows
})

function interpolatePlayerState(snaps: MatchReplayPlayerSnapshot[], targetS: number): MatchReplayPlayerSnapshot {
  if (snaps.length === 0) {
    return {
      minute: 0,
      timeS: targetS,
      kills: 0,
      deaths: 0,
      assists: 0,
      netWorth: 0,
      creepKills: 0,
      denies: 0,
      playerDamage: 0,
    }
  }
  let lo = snaps[0]!
  let hi = snaps.at(-1)!
  for (const s of snaps) {
    if (s.timeS <= targetS)
      lo = s
    if (s.timeS >= targetS) {
      hi = s
      break
    }
  }
  if (lo.timeS === hi.timeS)
    return lo
  const frac = Math.max(0, Math.min(1, (targetS - lo.timeS) / (hi.timeS - lo.timeS)))
  const lerp = (a: number, b: number) => Math.round(a + (b - a) * frac)
  return {
    minute: Math.round(targetS / 60),
    timeS: targetS,
    kills: lerp(lo.kills, hi.kills),
    deaths: lerp(lo.deaths, hi.deaths),
    assists: lerp(lo.assists, hi.assists),
    netWorth: lerp(lo.netWorth, hi.netWorth),
    creepKills: lerp(lo.creepKills, hi.creepKills),
    denies: lerp(lo.denies, hi.denies),
    playerDamage: lerp(lo.playerDamage, hi.playerDamage),
  }
}

const livePlayerStats = computed(() => {
  const t = props.currentTimeS
  return props.interactions.playerStates
    .map((st) => {
      const player = props.playerByAccount.get(st.accountId)
      if (!player)
        return null
      return {
        player,
        snap: interpolatePlayerState(st.snapshots, t),
      }
    })
    .filter((x): x is { player: MatchRosterPlayer, snap: MatchReplayPlayerSnapshot } => x !== null)
})

const liveNetWorthSorted = computed(() =>
  [...livePlayerStats.value].sort((a, b) => b.snap.netWorth - a.snap.netWorth),
)

const maxLiveNetWorth = computed(() =>
  Math.max(1000, ...liveNetWorthSorted.value.map(r => r.snap.netWorth)),
)

const liveTeamTotals = computed(() => {
  let nw0 = 0
  let nw1 = 0
  for (const row of livePlayerStats.value) {
    if (row.player.team === 0)
      nw0 += row.snap.netWorth
    else
      nw1 += row.snap.netWorth
  }
  return { nw0, nw1, diff: nw0 - nw1 }
})
</script>

<template>
  <div class="replay-tabs-panel">
    <UiSegmented
      v-model="activeTab"
      :options="tabOptions"
      id-prefix="match-replay"
      legend="Вкладки реплея"
      variant="tabs"
      size="sm"
    />

    <!-- Tab 1: Printed Events Chronicle -->
    <div
      v-if="activeTab === 'events'"
      id="match-replay-panel-events"
      class="replay-events"
      role="tabpanel"
      aria-labelledby="match-replay-tab-events"
    >
      <div class="replay-events__filters">
        <UiSegmented
          v-model="eventFilter"
          :options="eventFilterOptions"
          legend="Фильтр типов событий"
          size="sm"
        />
        <UiButton
          v-if="focusedHeroId !== null"
          variant="ghost"
          size="sm"
          @click="emit('clearFocusHero')"
        >
          Сбросить героя
        </UiButton>
      </div>

      <ul v-if="visibleEventRows.length > 0" class="event-feed">
        <li
          v-for="row in visibleEventRows"
          :key="row.event.id"
          class="event-row"
          :class="[
            row.event.team === 0 ? 'event-row--amber' : 'event-row--sapphire',
            `event-row--${row.event.kind}`,
          ]"
        >
          <span class="event-row__time">{{ formatDuration(row.event.timeS) }}</span>

          <span v-if="row.actor?.hero.smallImage || row.actor?.hero.cardImage" class="event-row__avatar-well">
            <img
              class="event-row__avatar"
              :src="row.actor.hero.smallImage || row.actor.hero.cardImage"
              alt=""
              aria-hidden="true"
              width="24"
              height="24"
              loading="lazy"
            >
          </span>
          <span v-else class="event-row__icon-badge" aria-hidden="true">
            <Trophy v-if="row.event.kind === 'mid_boss'" :size="13" />
            <Swords v-else :size="13" />
          </span>

          <div class="event-row__text">
            <button
              v-if="row.actor"
              type="button"
              class="event-row__actor"
              @click="emit('selectPlayer', row.actor.accountId)"
            >
              {{ row.actor.personaName }}
            </button>
            <span v-else class="event-row__team-actor">{{ formatTeamName(row.event.team) }}</span>

            <span v-if="row.verb" class="event-row__verb">{{ row.verb }}</span>

            <template v-if="row.event.itemName">
              <span v-if="row.event.itemImage" class="event-row__asset-well">
                <img
                  class="event-row__asset"
                  :src="row.event.itemImage"
                  alt=""
                  aria-hidden="true"
                  width="20"
                  height="20"
                  loading="lazy"
                >
              </span>
              <strong class="event-row__subject">{{ row.event.itemName }}</strong>
            </template>

            <template v-else-if="row.event.abilityName">
              <span v-if="row.event.abilityImage" class="event-row__asset-well">
                <img
                  class="event-row__asset"
                  :src="row.event.abilityImage"
                  alt=""
                  aria-hidden="true"
                  width="20"
                  height="20"
                  loading="lazy"
                >
              </span>
              <strong class="event-row__subject">{{ row.event.abilityName }}</strong>
              <span v-if="row.event.abilityLevel" class="event-row__lvl">T{{ row.event.abilityLevel }}</span>
            </template>

            <template v-else-if="row.event.kind === 'kill' && row.target">
              <span v-if="row.target.hero.smallImage || row.target.hero.cardImage" class="event-row__avatar-well event-row__avatar-well--sm">
                <img
                  class="event-row__avatar"
                  :src="row.target.hero.smallImage || row.target.hero.cardImage"
                  alt=""
                  aria-hidden="true"
                  width="20"
                  height="20"
                  loading="lazy"
                >
              </span>
              <strong class="event-row__subject">{{ row.target.hero.name }}</strong>
            </template>

            <strong v-else class="event-row__subject">{{ row.event.label }}</strong>
          </div>
        </li>
      </ul>

      <p v-else class="replay-empty">
        На отметке {{ formatDuration(currentTimeS) }} подходящих событий нет - сдвиньте ползунок вперед.
      </p>
    </div>

    <!-- Tab 2: Live Stats Ledger at Time T -->
    <div
      v-else-if="activeTab === 'stats'"
      id="match-replay-panel-stats"
      class="replay-stats-wrap"
      role="tabpanel"
      aria-labelledby="match-replay-tab-stats"
      tabindex="0"
    >
      <table class="replay-stats-table">
        <thead>
          <tr>
            <th scope="col">
              Герой
            </th>
            <th scope="col" class="replay-stats-table__num">
              K / D / A
            </th>
            <th scope="col" class="replay-stats-table__num">
              Души
            </th>
            <th scope="col" class="replay-stats-table__num">
              CS / Ден.
            </th>
            <th scope="col" class="replay-stats-table__num">
              Урон
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="row in livePlayerStats"
            :key="row.player.accountId"
            class="replay-stats-row"
            :class="row.player.team === 0 ? 'replay-stats-row--amber' : 'replay-stats-row--sapphire'"
          >
            <td>
              <button
                type="button"
                class="replay-stats-hero"
                @click="emit('selectPlayer', row.player.accountId)"
              >
                <span v-if="row.player.hero.cardImage || row.player.hero.smallImage" class="replay-stats-hero__well">
                  <img
                    :src="row.player.hero.cardImage || row.player.hero.smallImage"
                    alt=""
                    aria-hidden="true"
                    width="22"
                    height="26"
                  >
                </span>
                <span>{{ row.player.hero.name }}</span>
                <span class="sr-only">({{ formatTeamName(row.player.team) }})</span>
              </button>
            </td>
            <td class="replay-stats-table__num">
              {{ row.snap.kills }} / {{ row.snap.deaths }} / {{ row.snap.assists }}
            </td>
            <td class="replay-stats-table__num replay-stats-table__souls">
              {{ formatSouls(row.snap.netWorth) }}
            </td>
            <td class="replay-stats-table__num">
              {{ row.snap.creepKills }} / {{ row.snap.denies }}
            </td>
            <td class="replay-stats-table__num">
              {{ formatSouls(row.snap.playerDamage) }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- Tab 3: Live Net Worth Ranking at Time T -->
    <div
      v-else
      id="match-replay-panel-networth"
      class="replay-nw"
      role="tabpanel"
      aria-labelledby="match-replay-tab-networth"
    >
      <div class="replay-nw__summary">
        <span class="replay-nw__team replay-nw__team--amber">
          {{ formatTeamName(0) }}: {{ formatSouls(liveTeamTotals.nw0) }}
        </span>
        <span class="replay-nw__delta">
          {{ liveTeamTotals.diff >= 0 ? `${formatTeamName(0)} +${formatSoulsExact(liveTeamTotals.diff)}` : `${formatTeamName(1)} +${formatSoulsExact(Math.abs(liveTeamTotals.diff))}` }}
        </span>
        <span class="replay-nw__team replay-nw__team--sapphire">
          {{ formatTeamName(1) }}: {{ formatSouls(liveTeamTotals.nw1) }}
        </span>
      </div>

      <ul class="replay-nw__list">
        <li
          v-for="row in liveNetWorthSorted"
          :key="row.player.accountId"
          class="nw-bar-row"
        >
          <button
            type="button"
            class="nw-bar-row__hero"
            :title="row.player.hero.name"
            @click="emit('selectPlayer', row.player.accountId)"
          >
            <span v-if="row.player.hero.cardImage || row.player.hero.smallImage" class="nw-bar-row__well">
              <img
                :src="row.player.hero.cardImage || row.player.hero.smallImage"
                alt=""
                aria-hidden="true"
                width="22"
                height="26"
              >
            </span>
            <span class="nw-bar-row__name">{{ row.player.hero.name }}</span>
          </button>
          <UiMeter
            :value="Math.max(4, Math.round((row.snap.netWorth / maxLiveNetWorth) * 100))"
            :tone="row.player.team === 0 ? 'weapon' : 'sapphire'"
            height="sm"
            striped
            :aria-label="`${row.player.hero.name}: ${formatSoulsExact(row.snap.netWorth)} душ`"
          />
          <span class="nw-bar-row__val">{{ formatSoulsExact(row.snap.netWorth) }}</span>
        </li>
      </ul>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.replay-tabs-panel {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
  flex: 1 1 0;
  min-height: 0;
}

.replay-events {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  flex: 1 1 0;
  min-height: 0;

  &__filters {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-xs);
  }
}

.event-feed {
  display: flex;
  flex-direction: column;
  gap: var(--space-2xs);
  max-height: 340px;
  overflow-y: auto;
  padding-right: var(--space-3xs);

  @include bp-lg {
    flex: 1 1 0;
    min-height: 0;
    max-height: none;
  }
}

.event-row {
  display: flex;
  align-items: center;
  gap: var(--space-xs);
  padding: var(--space-xs) var(--space-sm);
  background: var(--color-bg-inset);
  border: var(--border-ink-thin);
  border-left-width: 4px;
  border-radius: var(--radius-xs);
  font-size: var(--text-xs);

  &--amber {
    border-left-color: var(--color-team-amber);
  }

  &--sapphire {
    border-left-color: var(--color-team-sapphire);
  }

  &--kill {
    border-right: 3px solid var(--color-status-danger);
  }

  &--mid_boss {
    border-right: 3px solid var(--color-border-brass);
  }

  &__time {
    @include tabular-nums;

    min-width: 38px;
    font-size: var(--text-2xs);
    font-weight: 600;
    color: var(--color-text-muted);
  }

  &__avatar-well {
    display: inline-flex;
    width: 24px;
    height: 24px;
    background: var(--color-art-well);
    border: 1px solid var(--color-border-ink);
    border-radius: var(--radius-xs);
    overflow: hidden;
    flex-shrink: 0;

    &--sm {
      width: 20px;
      height: 20px;
    }
  }

  &__avatar {
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: center top;
  }

  &__icon-badge {
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    border-radius: var(--radius-xs);
    border: 1px solid var(--color-border-ink);
    background: var(--color-bg-elevated);
    color: var(--color-brass-text);
    flex-shrink: 0;
  }

  &__text {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2xs);
    min-width: 0;
  }

  &__actor {
    display: inline-flex;
    align-items: center;
    min-height: 24px;
    padding: 0;
    background: transparent;
    border: 0;
    font-weight: 600;
    color: var(--color-text-primary);
    border-radius: var(--radius-xs);

    @include focus-ring;

    &:hover {
      color: var(--color-brass-text);
    }
  }

  &__team-actor {
    font-weight: 600;
    color: var(--color-text-primary);
  }

  &__verb {
    color: var(--color-text-muted);
    font-size: var(--text-xs);
  }

  &__asset-well {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 20px;
    height: 20px;
    background: var(--color-art-well);
    border: 1px solid var(--color-border-ink);
    border-radius: var(--radius-xs);
    overflow: hidden;
    flex-shrink: 0;
  }

  &__asset {
    width: 20px;
    height: 20px;
    object-fit: cover;
  }

  &__subject {
    color: var(--color-text-primary);
    font-weight: 600;
  }

  &__lvl {
    @include tabular-nums;

    font-size: var(--text-2xs);
    color: var(--color-brass-text);
    font-weight: 600;
  }
}

.replay-empty {
  font-size: var(--text-xs);
  color: var(--color-text-muted);
  padding: var(--space-md);
  text-align: center;
  background: var(--color-bg-inset);
  border: var(--border-ink-thin);
  border-radius: var(--radius-xs);
}

.replay-stats-wrap {
  max-height: 360px;
  overflow: auto;
  background: var(--color-bg-inset);
  border: var(--border-ink-thin);
  border-radius: var(--radius-xs);

  @include focus-ring;

  @include bp-lg {
    flex: 1 1 0;
    min-height: 0;
    max-height: none;
  }
}

.replay-stats-table {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--text-xs);

  th,
  td {
    padding: var(--space-2xs) var(--space-xs);
    border-bottom: 1px dashed var(--color-border-subtle);
    white-space: nowrap;
  }

  th {
    @include eyebrow-label;

    position: sticky;
    top: 0;
    z-index: var(--z-sticky);
    text-align: left;
    background: var(--color-bg-surface);
    border-bottom: 1px solid var(--color-border-subtle);
  }

  th.replay-stats-table__num,
  &__num {
    @include tabular-nums;

    text-align: right;
  }

  &__souls {
    color: var(--color-soul-text);
    font-weight: 600;
  }
}

.replay-stats-row {
  &--amber td:first-child {
    border-left: 3px solid var(--color-team-amber);
  }

  &--sapphire td:first-child {
    border-left: 3px solid var(--color-team-sapphire);
  }
}

.replay-stats-hero {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2xs);
  padding: 0;
  background: transparent;
  border: 0;
  color: var(--color-text-primary);
  font-weight: 600;
  border-radius: var(--radius-xs);

  @include focus-ring;

  transition: color var(--transition-fast);

  &:hover {
    color: var(--color-brass-text);
  }

  &__well {
    display: inline-flex;
    width: 22px;
    height: 26px;
    background: var(--color-art-well);
    border: 1px solid var(--color-border-ink);
    border-radius: var(--radius-xs);
    overflow: hidden;
    flex-shrink: 0;
  }

  img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: center 12%;
  }
}

.replay-nw {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  flex: 1 1 0;
  min-height: 0;

  &__summary {
    @include tabular-nums;

    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-xs);
    padding: var(--space-xs) var(--space-sm);
    background: var(--color-bg-inset);
    border: var(--border-ink-thin);
    border-radius: var(--radius-xs);
    font-size: var(--text-2xs);
  }

  &__team--amber {
    color: var(--color-team-amber-text);
    font-weight: 600;
  }

  &__team--sapphire {
    color: var(--color-team-sapphire-text);
    font-weight: 600;
  }

  &__delta {
    color: var(--color-text-primary);
    font-weight: 700;
  }

  &__list {
    display: flex;
    flex-direction: column;
    gap: var(--space-2xs);
    max-height: 340px;
    overflow-y: auto;

    @include bp-lg {
      flex: 1 1 0;
      min-height: 0;
      max-height: none;
    }
  }
}

.nw-bar-row {
  display: grid;
  grid-template-columns: 96px minmax(0, 1fr) 56px;
  align-items: center;
  gap: var(--space-xs);
  padding: var(--space-3xs) var(--space-xs);
  background: var(--color-bg-inset);
  border: var(--border-ink-thin);
  border-radius: var(--radius-xs);

  @include bp-sm {
    grid-template-columns: 124px minmax(0, 1fr) 64px;
  }

  &__hero {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2xs);
    min-width: 0;
    padding: 0;
    background: transparent;
    border: 0;
    color: var(--color-text-primary);
    font-size: var(--text-xs);
    font-weight: 600;
    transition: color var(--transition-fast);

    @include focus-ring;

    &:hover {
      color: var(--color-brass-text);
    }
  }

  &__name {
    @include truncate;
  }

  &__well {
    display: inline-flex;
    width: 22px;
    height: 26px;
    background: var(--color-art-well);
    border: 1px solid var(--color-border-ink);
    border-radius: var(--radius-xs);
    overflow: hidden;
    flex-shrink: 0;

    img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      object-position: center 12%;
    }
  }

  &__val {
    @include tabular-nums;

    font-size: var(--text-2xs);
    font-weight: 600;
    color: var(--color-soul-text);
    text-align: right;
  }
}
</style>
