<script setup lang="ts">
import type {
  PlayerMatchModeFilter,
  PlayerProfileSummary,
} from '~~/shared/types/deadlock'
import { AlertCircle, RefreshCw } from '@lucide/vue'
import { isAbortError } from '~~/shared/utils/abort'
import { DeadlockClientError } from '~/services/deadlock/api'
import { loadPlayerProfile } from '~/services/deadlock/player'
import { extractApiError } from '~/utils/formatters'

const route = useRoute()
const router = useRouter()
const { record: recordRecentPlayer } = useRecentPlayers()

const accountIdParam = computed(() => String(route.params.id ?? '').trim())

const profile = shallowRef<PlayerProfileSummary | null>(null)
const profileLoading = ref(false)
const profileError = ref<string | null>(null)
const profileErrorRetryable = ref(true)

let profileAbortController: AbortController | null = null
let profileSeq = 0

function cancelProfileRequest() {
  if (profileAbortController) {
    profileAbortController.abort()
    profileAbortController = null
  }
}

async function fetchProfileNow(rawId: string) {
  cancelProfileRequest()

  if (!rawId) {
    profile.value = null
    profileError.value = 'Не указан ID игрока.'
    profileErrorRetryable.value = false
    profileLoading.value = false
    return
  }

  const seq = ++profileSeq
  const controller = new AbortController()
  profileAbortController = controller
  profileLoading.value = true
  profileError.value = null
  profileErrorRetryable.value = true

  try {
    const data = await loadPlayerProfile(rawId, controller.signal)
    if (seq !== profileSeq)
      return
    profile.value = data
    profileLoading.value = false
    recordRecentPlayer({
      accountId: data.accountId,
      personaName: data.personaName,
      avatarUrl: data.avatarUrl,
    })
  }
  catch (err: unknown) {
    if (seq !== profileSeq || isAbortError(err))
      return
    profile.value = null
    profileError.value = extractApiError(err, 'Не удалось загрузить профиль игрока.')
    profileErrorRetryable.value = !(err instanceof DeadlockClientError && err.statusCode === 400)
    profileLoading.value = false
  }
  finally {
    if (profileAbortController === controller)
      profileAbortController = null
  }
}

watch(
  accountIdParam,
  (id) => {
    profile.value = null
    void fetchProfileNow(id)
  },
  { immediate: true },
)

onBeforeUnmount(cancelProfileRequest)

// URL-synced filters and pagination
const modeFilter = computed<PlayerMatchModeFilter>({
  get: () => {
    const raw = typeof route.query.mode === 'string'
      ? route.query.mode
      : ''
    if (raw === 'ranked' || raw === 'normal' || raw === 'brawl')
      return raw
    return 'all'
  },
  set: (val) => {
    const nextQuery = { ...route.query }
    if (val === 'all')
      delete nextQuery.mode
    else
      nextQuery.mode = val
    delete nextQuery.page
    void router.replace({ query: nextQuery })
  },
})

const heroFilter = computed<string>({
  get: () => {
    const raw = typeof route.query.hero === 'string'
      ? route.query.hero
      : ''
    const num = Number(raw)
    return Number.isInteger(num) && num > 0
      ? String(num)
      : ''
  },
  set: (val) => {
    const nextQuery = { ...route.query }
    if (!val)
      delete nextQuery.hero
    else
      nextQuery.hero = val
    delete nextQuery.page
    void router.replace({ query: nextQuery })
  },
})

const pageModel = computed<number>({
  get: () => {
    const parsed = Number(route.query.page)
    return Number.isInteger(parsed) && parsed > 1
      ? parsed
      : 1
  },
  set: (val) => {
    const nextQuery = { ...route.query }
    if (val <= 1)
      delete nextQuery.page
    else
      nextQuery.page = String(val)
    void router.replace({ query: nextQuery })
  },
})

const selectedHeroId = computed<number | null>(() => {
  const num = Number(heroFilter.value)
  return Number.isInteger(num) && num > 0
    ? num
    : null
})

function toggleHeroFilter(heroId: number) {
  heroFilter.value = selectedHeroId.value === heroId
    ? ''
    : String(heroId)
}

function resetMatchFilters() {
  const nextQuery = { ...route.query }
  delete nextQuery.mode
  delete nextQuery.hero
  delete nextQuery.page
  void router.replace({ query: nextQuery })
}

useHead(() => ({
  title: profile.value
    ? `${profile.value.personaName} - LOCK+`
    : 'Профиль игрока - LOCK+',
}))
</script>

<template>
  <div class="container player-page">
    <UiState
      v-if="profileLoading"
      kind="loading"
      skeleton-variant="player"
      title="Загружаем карточку игрока, ранг и историю матчей..."
    />

    <UiState
      v-else-if="profileError"
      kind="error"
      heading-tag="h1"
      title="Не удалось загрузить профиль игрока"
      :description="profileError"
    >
      <template #actions>
        <UiButton
          v-if="profileErrorRetryable"
          variant="secondary"
          size="sm"
          @click="fetchProfileNow(accountIdParam)"
        >
          <RefreshCw :size="14" :stroke-width="2" aria-hidden="true" />
          Повторить
        </UiButton>
        <UiButton to="/" variant="ghost" size="sm">
          Вернуться к поиску
        </UiButton>
      </template>
    </UiState>

    <template v-else-if="profile">
      <PlayerProfileCard
        :profile="profile"
        :selected-hero-id="selectedHeroId"
        @filter-hero="toggleHeroFilter"
      />

      <div
        v-if="profile.recentPerformance || profile.teammates.length > 0"
        class="player-insights-grid"
        :class="{ 'player-insights-grid--single': !profile.recentPerformance }"
      >
        <PlayerPerformanceCard
          v-if="profile.recentPerformance"
          :performance="profile.recentPerformance"
        />
        <PlayerTeammatesCard
          :teammates="profile.teammates"
          :window-days="profile.teammatesWindowDays"
        />
      </div>

      <UiState
        v-if="profile.hadPartialFailure"
        kind="info"
        title="Часть данных временно недоступна"
        description="Deadlock API ответил не на все запросы. Показаны доступные сведения - вы можете обновить страницу чуть позже."
      >
        <template #icon>
          <AlertCircle :size="18" :stroke-width="2" />
        </template>
      </UiState>

      <PlayerRecentMatches
        v-model:mode="modeFilter"
        v-model:hero="heroFilter"
        v-model:page="pageModel"
        :account-id="profile.accountId"
        :matches="profile.recentMatches"
        :available-modes="profile.availableModes"
        @reset-filters="resetMatchFilters"
      />
    </template>
  </div>
</template>

<style lang="scss" scoped>
.player-page {
  display: flex;
  flex-direction: column;
  gap: var(--space-lg);
}

.player-insights-grid {
  display: grid;
  grid-template-columns: 1fr;
  gap: var(--space-lg);
  align-items: stretch;

  @include bp-lg {
    grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr);
  }

  &--single {
    @include bp-lg {
      grid-template-columns: 1fr;
    }
  }
}
</style>
