<script setup lang="ts">
import type {
  MatchOverviewInteractions,
  MatchRosterPlayer,
} from '~~/shared/types/deadlock'
import type { ReplayHeroToken } from './MatchReplayMap.vue'
import { FastForward, Pause, Play, RefreshCw, Rewind, Skull } from '@lucide/vue'
import { formatDuration, formatTeamName } from '~/utils/formatters'

const props = withDefaults(
  defineProps<{
    interactions: MatchOverviewInteractions | null
    players: MatchRosterPlayer[]
    durationS: number
    loading?: boolean
    error?: string | null
    focusedWindow?: { startTimeS: number, endTimeS: number } | null
  }>(),
  {
    loading: false,
    error: null,
    focusedWindow: null,
  },
)

const emit = defineEmits<{
  selectPlayer: [accountId: number]
  retry: []
}>()

const { t } = useI18n()

const playerByAccount = computed(() => new Map(props.players.map(p => [p.accountId, p])))

const currentTimeS = ref<number>(Math.min(props.durationS, 450))
const timestepS = ref<string>('5')
const speedMult = ref<string>('1')
const isPlaying = ref(false)
const focusedHeroId = ref<number | null>(null)
const scrubberId = useId()

const timestepOptions = computed(() => [
  {
    value: '1',
    label: t('match.replay.stepOption', { seconds: 1 }),
  },
  {
    value: '5',
    label: t('match.replay.stepOption', { seconds: 5 }),
  },
  {
    value: '15',
    label: t('match.replay.stepOption', { seconds: 15 }),
  },
])

const speedOptions = [
  { value: '1', label: '1x' },
  { value: '2', label: '2x' },
  { value: '4', label: '4x' },
]

let playTimer: ReturnType<typeof setInterval> | null = null

function stopPlayback() {
  isPlaying.value = false
  if (playTimer) {
    clearInterval(playTimer)
    playTimer = null
  }
}

function restartTimerIfPlaying() {
  if (!isPlaying.value)
    return
  if (playTimer) {
    clearInterval(playTimer)
    playTimer = null
  }
  const step = Number(timestepS.value) || 5
  const speed = Number(speedMult.value) || 1
  const intervalMs = Math.max(120, Math.round(1000 / speed))
  playTimer = setInterval(() => {
    const next = currentTimeS.value + step
    if (next >= props.durationS) {
      currentTimeS.value = props.durationS
      stopPlayback()
    }
    else {
      currentTimeS.value = next
    }
  }, intervalMs)
}

function togglePlay() {
  if (isPlaying.value) {
    stopPlayback()
    return
  }
  if (currentTimeS.value >= props.durationS)
    currentTimeS.value = 0
  isPlaying.value = true
  restartTimerIfPlaying()
}

function stepTime(deltaDir: -1 | 1) {
  stopPlayback()
  const step = Number(timestepS.value) || 5
  currentTimeS.value = Math.max(0, Math.min(props.durationS, currentTimeS.value + deltaDir * step))
}

watch([timestepS, speedMult], restartTimerIfPlaying)

watch(
  () => props.durationS,
  (dur) => {
    stopPlayback()
    currentTimeS.value = Math.min(dur, 450)
  },
)

watch(
  () => props.focusedWindow,
  (win) => {
    if (!win)
      return
    stopPlayback()
    currentTimeS.value = Math.max(0, Math.min(props.durationS, win.startTimeS))
  },
)

onBeforeUnmount(stopPlayback)

const team0StripPlayers = computed(() => props.players.filter(p => p.team === 0))
const team1StripPlayers = computed(() => props.players.filter(p => p.team === 1))

const laneByAccount = computed(() => {
  const map = new Map<number, number>()
  for (const st of props.interactions?.playerStates ?? [])
    map.set(st.accountId, st.assignedLane)
  return map
})

const LANE_TONE_ORDER = ['yellow', 'blue', 'green'] as const

const laneToneByIndex = computed(() => {
  const objs = props.interactions?.mapObjectives ?? []
  const lanes = new Set<number>()
  for (const obj of objs) {
    if (obj.kind !== 'core' && obj.kind !== 'shrine' && obj.lane !== null)
      lanes.add(obj.lane)
  }

  const sortedLaneKeys = [...lanes].sort((a, b) => a - b)
  const map = new Map<number, string>()
  sortedLaneKeys.forEach((laneKey, idx) => {
    map.set(laneKey, LANE_TONE_ORDER[idx] ?? 'blue')
  })
  return map
})

function laneToneClass(accountId: number): string {
  const lane = laneByAccount.value.get(accountId) ?? 0
  const dynamicTone = laneToneByIndex.value.get(lane)
  if (dynamicTone)
    return `lane-${dynamicTone}`
  if (lane === 1)
    return 'lane-yellow'
  if (lane === 4)
    return 'lane-blue'
  if (lane === 6)
    return 'lane-green'
  return 'lane-neutral'
}

const liveHeroTokens = computed<ReplayHeroToken[]>(() => {
  const data = props.interactions
  if (!data || !data.hasMovementPaths)
    return []

  const stepS = Math.max(1, data.pathStepS)
  const exactIdx = currentTimeS.value / stepS
  const i0 = Math.floor(exactIdx)
  const i1 = Math.ceil(exactIdx)
  const frac = exactIdx - i0

  const tokens: ReplayHeroToken[] = []
  for (const p of data.paths) {
    const rosterPlayer = playerByAccount.value.get(p.accountId)
    if (!rosterPlayer || p.frames.length === 0)
      continue
    const f0 = p.frames[Math.min(i0, p.frames.length - 1)]!
    const f1 = p.frames[Math.min(i1, p.frames.length - 1)]!
    const alive = f0[2] === 1 || f1[2] === 1
    const xPct = f0[2] === 1 && f1[2] === 1
      ? (f0[0] + (f1[0] - f0[0]) * frac) / 10
      : f0[0] / 10
    const yPct = f0[2] === 1 && f1[2] === 1
      ? (f0[1] + (f1[1] - f0[1]) * frac) / 10
      : f0[1] / 10

    tokens.push({
      accountId: p.accountId,
      team: p.team,
      heroName: rosterPlayer.hero.name,
      image: rosterPlayer.hero.smallImage || rosterPlayer.hero.cardImage,
      xPct,
      yPct,
      alive,
    })
  }
  return tokens
})

const aliveMap = computed(() => {
  const map = new Map<number, boolean>()
  for (const t of liveHeroTokens.value)
    map.set(t.accountId, t.alive)
  return map
})

const killEventsWithPos = computed(() =>
  (props.interactions?.events ?? []).filter(
    ev =>
      ev.kind === 'kill'
      && ev.xNorm !== null
      && ev.xNorm !== undefined
      && ev.yNorm !== null
      && ev.yNorm !== undefined,
  ),
)

const recentKills = computed(() => {
  const data = props.interactions
  if (!data)
    return []
  const t = currentTimeS.value
  const windowS = data.hasMovementPaths
    ? 12
    : 60
  return killEventsWithPos.value
    .filter(
      ev =>
        ev.timeS <= t
        && ev.timeS >= t - windowS
        && (!focusedHeroId.value || ev.actorAccountId === focusedHeroId.value || ev.targetAccountId === focusedHeroId.value),
    )
    .map(ev => ({
      event: ev,
      target: ev.targetAccountId
        ? playerByAccount.value.get(ev.targetAccountId) ?? null
        : null,
    }))
})

function toggleFocusHero(accountId: number) {
  focusedHeroId.value = focusedHeroId.value === accountId
    ? null
    : accountId
}

function onScrubberInput(event: Event) {
  stopPlayback()
  const val = Number((event.target as HTMLInputElement).value)
  if (Number.isFinite(val))
    currentTimeS.value = val
}
</script>

<template>
  <UiPanel
    v-if="interactions || loading || error"
    :title="t('match.replay.title')"
    :caption="t('match.replay.caption')"
    heading-id="match-replay-heading"
    padding="md"
  >
    <UiState
      v-if="loading && !interactions"
      kind="loading"
      skeleton-variant="replay"
      :title="t('match.replay.loadingTitle')"
    />

    <UiState
      v-else-if="error && !interactions"
      kind="error"
      :title="t('match.replay.errorTitle')"
      :description="error"
    >
      <template #actions>
        <UiButton variant="secondary" size="sm" @click="emit('retry')">
          <RefreshCw :size="14" :stroke-width="2" aria-hidden="true" />
          {{ t('actions.retry') }}
        </UiButton>
      </template>
    </UiState>

    <template v-else-if="interactions">
      <div class="replay-strip" role="group" :aria-label="t('match.replay.stripAria')">
        <div
          v-for="group in [
            { id: 0 as const, mod: 'amber', players: team0StripPlayers },
            { id: 1 as const, mod: 'sapphire', players: team1StripPlayers },
          ]"
          :key="group.id"
          class="replay-strip__group"
          :class="`replay-strip__group--${group.mod}`"
        >
          <button
            v-for="p in group.players"
            :key="p.accountId"
            type="button"
            class="strip-tile"
            :class="[
              `strip-tile--${laneToneClass(p.accountId)}`,
              `strip-tile--${group.mod}`,
              {
                'strip-tile--active': focusedHeroId === p.accountId,
                'strip-tile--dead': aliveMap.get(p.accountId) === false,
              },
            ]"
            :aria-pressed="focusedHeroId === p.accountId"
            :aria-label="`${p.hero.name} (${p.personaName}), ${formatTeamName(p.team)}${aliveMap.get(p.accountId) === false ? `, ${t('match.replay.inTavern')}` : ''}`"
            :title="t('match.replay.tileTitle', { hero: p.hero.name, persona: p.personaName })"
            @click="toggleFocusHero(p.accountId)"
          >
            <span class="strip-tile__avatar-wrap">
              <img
                v-if="p.hero.cardImage || p.hero.smallImage"
                class="strip-tile__avatar"
                :src="p.hero.cardImage || p.hero.smallImage"
                alt=""
                aria-hidden="true"
                width="28"
                height="34"
                loading="lazy"
              >
              <Skull
                v-if="aliveMap.get(p.accountId) === false"
                class="strip-tile__skull"
                :size="12"
                aria-hidden="true"
              />
            </span>
            <span class="strip-tile__name">{{ p.hero.name }}</span>
          </button>
        </div>
      </div>

      <div class="replay-workspace">
        <MatchReplayMap
          :interactions="interactions"
          :current-time-s="currentTimeS"
          :focused-hero-id="focusedHeroId"
          :lane-tone-by-index="laneToneByIndex"
          :live-hero-tokens="liveHeroTokens"
          :recent-kills="recentKills"
          @toggle-focus-hero="toggleFocusHero"
          @select-player="emit('selectPlayer', $event)"
        />

        <div class="replay-right-col">
          <div class="replay-right-col__inner">
            <div class="replay-transport">
              <div class="replay-transport__row">
                <div class="replay-transport__select">
                  <UiSelect
                    v-model="timestepS"
                    :label="t('match.replay.stepLabel')"
                    size="sm"
                    :options="timestepOptions"
                  />
                </div>

                <div class="replay-transport__buttons" role="group" :aria-label="t('match.replay.playbackAria')">
                  <UiButton
                    variant="secondary"
                    size="sm"
                    :aria-label="t('match.replay.stepBackAria')"
                    @click="stepTime(-1)"
                  >
                    <Rewind :size="14" :stroke-width="2" aria-hidden="true" />
                  </UiButton>
                  <UiButton
                    variant="primary"
                    size="sm"
                    :aria-label="isPlaying ? t('match.replay.pauseAria') : t('match.replay.playAria')"
                    @click="togglePlay"
                  >
                    <Pause v-if="isPlaying" :size="14" :stroke-width="2.2" aria-hidden="true" />
                    <Play v-else :size="14" :stroke-width="2.2" aria-hidden="true" />
                  </UiButton>
                  <UiButton
                    variant="secondary"
                    size="sm"
                    :aria-label="t('match.replay.stepForwardAria')"
                    @click="stepTime(1)"
                  >
                    <FastForward :size="14" :stroke-width="2" aria-hidden="true" />
                  </UiButton>
                </div>

                <div class="replay-transport__select">
                  <UiSelect
                    v-model="speedMult"
                    :label="t('match.replay.speedLabel')"
                    size="sm"
                    :options="speedOptions"
                  />
                </div>
              </div>

              <div class="replay-transport__slider-row">
                <label :for="scrubberId" class="replay-transport__clock">
                  {{ formatDuration(currentTimeS) }}
                </label>
                <input
                  :id="scrubberId"
                  type="range"
                  class="replay-transport__range"
                  :min="0"
                  :max="durationS"
                  :step="Number(timestepS) || 5"
                  :value="currentTimeS"
                  :aria-label="t('match.replay.scrubberAria')"
                  :aria-valuetext="t('match.replay.scrubberValue', { current: formatDuration(currentTimeS), total: formatDuration(durationS) })"
                  @input="onScrubberInput"
                >
                <span class="replay-transport__dur">{{ formatDuration(durationS) }}</span>
              </div>
            </div>

            <MatchReplayTabs
              :interactions="interactions"
              :player-by-account="playerByAccount"
              :current-time-s="currentTimeS"
              :focused-hero-id="focusedHeroId"
              @select-player="emit('selectPlayer', $event)"
              @clear-focus-hero="focusedHeroId = null"
            />
          </div>
        </div>
      </div>
    </template>
  </UiPanel>
</template>

<style lang="scss" scoped>
.replay-strip {
  display: grid;
  grid-template-columns: 1fr;
  gap: var(--space-sm);

  @include bp-lg {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-md);
  }

  &__group {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: var(--space-2xs);

    @include bp-sm {
      grid-template-columns: repeat(6, minmax(0, 1fr));
    }
  }
}

.strip-tile {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-3xs);
  padding: var(--space-2xs) var(--space-3xs);
  background: var(--color-bg-elevated);
  border: var(--border-ink-thin);
  border-top-width: 3px;
  border-bottom-width: 3px;
  border-radius: var(--radius-xs);
  box-shadow: var(--shadow-ink-xs);
  color: var(--color-text-secondary);
  transition:
    background-color var(--transition-fast),
    border-color var(--transition-fast),
    opacity var(--transition-fast);

  @include focus-ring;

  &:hover {
    background: var(--color-bg-hover);
    color: var(--color-text-primary);
  }

  &--amber {
    border-top-color: var(--color-team-amber);
  }

  &--sapphire {
    border-top-color: var(--color-team-sapphire);
  }

  &--lane-yellow {
    border-bottom-color: var(--color-weapon);
  }

  &--lane-blue {
    border-bottom-color: var(--color-team-sapphire);
  }

  &--lane-green {
    border-bottom-color: var(--color-vitality);
  }

  &--lane-neutral {
    border-bottom-color: var(--color-border-default);
  }

  &--active {
    background: var(--color-caption-bg);
    color: var(--color-caption-fg);
    border-color: var(--color-border-ink);
  }

  &--dead {
    opacity: 0.45;
  }

  &__avatar-wrap {
    position: relative;
    display: inline-flex;
    width: 28px;
    height: 34px;
    background: var(--color-art-well);
    border: 1px solid var(--color-border-ink);
    border-radius: var(--radius-xs);
    overflow: hidden;
  }

  &__avatar {
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: center 12%;
  }

  &__skull {
    position: absolute;
    right: 1px;
    bottom: 1px;
    color: var(--color-stamp-crimson-fg);
    background: var(--color-stamp-crimson-bg);
    border-radius: var(--radius-xs);
    padding: 1px;
  }

  &__name {
    max-width: 100%;
    font-size: var(--text-2xs);
    font-weight: 600;

    @include truncate;
  }
}

.replay-workspace {
  display: grid;
  grid-template-columns: 1fr;
  gap: var(--space-md);
  align-items: start;

  @include bp-lg {
    grid-template-columns: minmax(420px, 500px) minmax(0, 1fr);
    align-items: stretch;
  }
}

.replay-right-col {
  position: relative;
  min-width: 0;

  @include bp-lg {
    min-height: 440px;
  }

  &__inner {
    display: flex;
    flex-direction: column;
    gap: var(--space-sm);
    min-width: 0;

    @include bp-lg {
      position: absolute;
      inset: 0;
      overflow: hidden;
    }
  }
}

.replay-transport {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  padding: var(--space-sm);
  background: var(--color-bg-elevated);
  border: var(--border-ink);
  border-radius: var(--radius-sm);
  box-shadow: var(--shadow-ink-xs);

  &__row {
    display: grid;
    grid-template-columns: 74px minmax(0, 1fr) 74px;
    align-items: end;
    gap: var(--space-2xs);

    @include bp-sm {
      grid-template-columns: 92px 1fr 92px;
      gap: var(--space-sm);
    }
  }

  &__buttons {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-2xs);

    @include bp-sm {
      gap: var(--space-xs);
    }
  }

  &__slider-row {
    @include tabular-nums;

    display: grid;
    grid-template-columns: 44px minmax(0, 1fr) 44px;
    align-items: center;
    gap: var(--space-xs);
  }

  &__clock {
    font-size: var(--text-sm);
    font-weight: 600;
    color: var(--color-text-primary);
  }

  &__dur {
    font-size: var(--text-2xs);
    color: var(--color-text-muted);
    text-align: right;
  }

  &__range {
    width: 100%;
    min-height: 28px;
    accent-color: var(--color-border-brass);
    border-radius: var(--radius-xs);
    cursor: pointer;

    @include focus-ring;
  }
}
</style>
