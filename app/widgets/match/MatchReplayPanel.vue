<script setup lang="ts">
import type {
  MatchOverviewInteractions,
  MatchRosterPlayer,
} from '~~/shared/types/deadlock'
import type { ReplayHeroToken, ReplayLaneLine } from './MatchReplayMap.vue'
import { FastForward, Pause, Play, RefreshCw, Rewind, Skull } from '@lucide/vue'
import { formatDuration } from '~/utils/formatters'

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

const playerByAccount = computed(() => new Map(props.players.map(p => [p.accountId, p])))

const currentTimeS = ref<number>(Math.min(props.durationS, 450))
const timestepS = ref<string>('5')
const speedMult = ref<string>('1')
const isPlaying = ref(false)
const focusedHeroId = ref<number | null>(null)
const scrubberId = useId()

const timestepOptions = [
  { value: '1', label: '1с' },
  { value: '5', label: '5с' },
  { value: '15', label: '15с' },
]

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

const orderedStripPlayers = computed(() => [
  ...props.players.filter(p => p.team === 0),
  ...props.players.filter(p => p.team === 1),
])

const laneByAccount = computed(() => {
  const map = new Map<number, number>()
  for (const st of props.interactions?.playerStates ?? [])
    map.set(st.accountId, st.assignedLane)
  return map
})

const LANE_TONE_ORDER = ['yellow', 'blue', 'green'] as const

const mapLanePaths = computed(() => {
  const objs = props.interactions?.mapObjectives ?? []
  if (objs.length === 0) {
    return {
      lines: [] as ReplayLaneLine[],
      laneToneByIndex: new Map<number, string>(),
    }
  }

  const coreTop = objs.find(o => o.kind === 'core' && o.team === 1) ?? { xNorm: 0.5, yNorm: 0.145 }
  const coreBottom = objs.find(o => o.kind === 'core' && o.team === 0) ?? { xNorm: 0.5, yNorm: 0.855 }

  const byLane = new Map<number, typeof objs>()
  for (const obj of objs) {
    if (obj.kind === 'core' || obj.kind === 'shrine' || obj.lane === null)
      continue
    const list = byLane.get(obj.lane) ?? []
    list.push(obj)
    byLane.set(obj.lane, list)
  }

  const sortedLaneKeys = [
    ...byLane.keys(),
  ].sort((a, b) => a - b)
  const laneToneByIndex = new Map<number, string>()
  const lines: ReplayLaneLine[] = []

  sortedLaneKeys.forEach((laneKey, idx) => {
    const tone = LANE_TONE_ORDER[idx] ?? 'blue'
    laneToneByIndex.set(laneKey, tone)
    const nodes = [
      ...(byLane.get(laneKey) ?? []),
    ].sort((a, b) => a.yNorm - b.yNorm)
    const spawnOffsetX = idx === 0
      ? -0.014
      : idx === 2
        ? 0.014
        : 0
    const spawnTop = { xNorm: 0.5 + spawnOffsetX, yNorm: 0.06 }
    const spawnBottom = { xNorm: 0.5 + spawnOffsetX, yNorm: 0.94 }
    const baseTop = { xNorm: coreTop.xNorm + spawnOffsetX * 1.4, yNorm: coreTop.yNorm }
    const baseBottom = { xNorm: coreBottom.xNorm + spawnOffsetX * 1.4, yNorm: coreBottom.yNorm }
    const chain = [
      spawnTop,
      baseTop,
      ...nodes,
      baseBottom,
      spawnBottom,
    ]
    if (chain.length >= 2) {
      lines.push({
        lane: laneKey,
        tone,
        points: chain.map(pt => `${(pt.xNorm * 440).toFixed(1)},${(pt.yNorm * 440).toFixed(1)}`).join(' '),
      })
    }
  })

  return { lines, laneToneByIndex }
})

function laneToneClass(accountId: number): string {
  const lane = laneByAccount.value.get(accountId) ?? 0
  const dynamicTone = mapLanePaths.value.laneToneByIndex.get(lane)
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

const recentKills = computed(() => {
  const data = props.interactions
  if (!data)
    return []
  const t = currentTimeS.value
  const windowS = data.hasMovementPaths
    ? 12
    : 60
  return data.events
    .filter(
      ev =>
        ev.kind === 'kill'
        && ev.timeS <= t
        && ev.timeS >= t - windowS
        && ev.xNorm !== null
        && ev.xNorm !== undefined
        && ev.yNorm !== null
        && ev.yNorm !== undefined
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
    title="Реплей матча и хронология событий"
    eyebrow="Match Replay"
    heading-id="match-replay-heading"
    padding="md"
  >
    <UiState
      v-if="loading && !interactions"
      kind="loading"
      title="Загружаем реплей и события матча..."
      :skeleton-lines="4"
    />

    <UiState
      v-else-if="error && !interactions"
      kind="error"
      title="Не удалось загрузить реплей"
      :description="error"
    >
      <template #actions>
        <UiButton variant="secondary" size="sm" @click="emit('retry')">
          <RefreshCw :size="14" :stroke-width="2" aria-hidden="true" />
          Повторить
        </UiButton>
      </template>
    </UiState>

    <template v-else-if="interactions">
      <div class="replay-strip" role="group" aria-label="Игроки матча - фильтр на карте и в событиях">
        <button
          v-for="p in orderedStripPlayers"
          :key="p.accountId"
          type="button"
          class="strip-tile"
          :class="[
            `strip-tile--${laneToneClass(p.accountId)}`,
            p.team === 0 ? 'strip-tile--amber' : 'strip-tile--sapphire',
            {
              'strip-tile--active': focusedHeroId === p.accountId,
              'strip-tile--dead': aliveMap.get(p.accountId) === false,
            },
          ]"
          :aria-pressed="focusedHeroId === p.accountId"
          :title="`${p.hero.name} (${p.personaName}) - клик для фильтра на карте и в событиях`"
          @click="toggleFocusHero(p.accountId)"
        >
          <span class="strip-tile__avatar-wrap">
            <img
              v-if="p.hero.smallImage || p.hero.cardImage"
              class="strip-tile__avatar"
              :src="p.hero.smallImage || p.hero.cardImage"
              alt=""
              aria-hidden="true"
              width="28"
              height="28"
              loading="lazy"
            >
            <Skull
              v-if="aliveMap.get(p.accountId) === false"
              class="strip-tile__skull"
              :size="12"
              aria-hidden="true"
            />
          </span>
          <span class="strip-tile__name">{{ p.personaName }}</span>
        </button>
      </div>

      <div class="replay-workspace">
        <MatchReplayMap
          :interactions="interactions"
          :current-time-s="currentTimeS"
          :focused-hero-id="focusedHeroId"
          :lane-lines="mapLanePaths.lines"
          :lane-tone-by-index="mapLanePaths.laneToneByIndex"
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
                    label="Шаг"
                    size="sm"
                    :options="timestepOptions"
                  />
                </div>

                <div class="replay-transport__buttons" role="group" aria-label="Управление воспроизведением">
                  <UiButton
                    variant="secondary"
                    size="sm"
                    aria-label="Шаг назад"
                    @click="stepTime(-1)"
                  >
                    <Rewind :size="14" :stroke-width="2" aria-hidden="true" />
                  </UiButton>
                  <UiButton
                    variant="primary"
                    size="sm"
                    :aria-label="isPlaying ? 'Пауза' : 'Воспроизвести'"
                    @click="togglePlay"
                  >
                    <Pause v-if="isPlaying" :size="14" :stroke-width="2.2" aria-hidden="true" />
                    <Play v-else :size="14" :stroke-width="2.2" aria-hidden="true" />
                  </UiButton>
                  <UiButton
                    variant="secondary"
                    size="sm"
                    aria-label="Шаг вперед"
                    @click="stepTime(1)"
                  >
                    <FastForward :size="14" :stroke-width="2" aria-hidden="true" />
                  </UiButton>
                </div>

                <div class="replay-transport__select">
                  <UiSelect
                    v-model="speedMult"
                    label="Скорость"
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
                  aria-label="Позиция времени реплея"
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
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--space-2xs);

  @include bp-sm {
    grid-template-columns: repeat(6, minmax(0, 1fr));
  }

  @include bp-lg {
    grid-template-columns: repeat(12, minmax(0, 1fr));
  }
}

.strip-tile {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-3xs);
  padding: var(--space-2xs) var(--space-3xs);
  background: var(--color-bg-inset);
  border: 1px solid var(--color-border-subtle);
  border-top-width: 2px;
  border-bottom-width: 3px;
  border-radius: var(--radius-xs);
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
    border-bottom-color: var(--color-team-sapphire-bright);
  }

  &--lane-green {
    border-bottom-color: var(--color-vitality);
  }

  &--lane-neutral {
    border-bottom-color: var(--color-border-default);
  }

  &--active {
    background: var(--color-soul-soft);
    border-color: var(--color-soul);
    color: var(--color-text-primary);
  }

  &--dead {
    opacity: 0.45;
  }

  &__avatar-wrap {
    position: relative;
    display: inline-flex;
  }

  &__avatar {
    width: 28px;
    height: 28px;
    border-radius: 50%;
    object-fit: cover;
    object-position: center top;
  }

  &__skull {
    position: absolute;
    right: -3px;
    bottom: -2px;
    color: var(--color-status-danger-light);
    background: var(--color-bg-canvas);
    border-radius: 50%;
  }

  &__name {
    max-width: 100%;
    font-size: var(--text-2xs);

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

  &__inner {
    display: flex;
    flex-direction: column;
    gap: var(--space-sm);
    min-width: 0;

    @include bp-lg {
      position: absolute;
      inset: 0;
    }
  }
}

.replay-transport {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  padding: var(--space-sm);
  background: var(--color-bg-inset);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-xs);

  &__row {
    display: grid;
    grid-template-columns: 84px 1fr 84px;
    align-items: end;
    gap: var(--space-xs);

    @include bp-sm {
      grid-template-columns: 92px 1fr 92px;
      gap: var(--space-sm);
    }
  }

  &__buttons {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-xs);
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
    font-weight: 700;
    color: var(--color-text-primary);
  }

  &__dur {
    font-size: var(--text-2xs);
    color: var(--color-text-muted);
    text-align: right;
  }

  &__range {
    width: 100%;
    accent-color: var(--color-weapon);
    cursor: pointer;
  }
}
</style>
