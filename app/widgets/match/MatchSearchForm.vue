<script setup lang="ts">
import type { PlayerSearchResult } from '~~/shared/types/deadlock'
import { ChevronRight, Hash, Loader2, RefreshCw, Search, X } from '@lucide/vue'
import { isAbortError } from '~~/shared/utils/abort'
import {
  isValidMatchId,
  parsePlayerSearchQuery,
} from '~~/shared/utils/search-query'
import { searchPlayers } from '~/services/deadlock/player'
import { extractApiError } from '~/utils/formatters'

const props = withDefaults(
  defineProps<{
    initialQuery?: string
    compact?: boolean
    loading?: boolean
  }>(),
  {
    initialQuery: '',
    compact: false,
    loading: false,
  },
)

const emit = defineEmits<{
  searchPlayer: [query: string]
  selectPlayer: [player: PlayerSearchResult]
}>()

type DropdownItem
  = | { kind: 'match', id: string, matchId: string }
    | { kind: 'player', id: string, player: PlayerSearchResult }

const route = useRoute()
const { record: recordRecentPlayer } = useRecentPlayers()

const queryInput = ref(props.initialQuery)
const validationError = ref('')
const isNavigating = ref(false)
const inputId = useId()
const errorId = `${inputId}-error`
const listboxId = `${inputId}-listbox`
const formRef = ref<HTMLFormElement | null>(null)

const suggestions = shallowRef<PlayerSearchResult[]>([])
const suggestionsLoading = ref(false)
const suggestionsError = ref<string | null>(null)
const dropdownOpen = ref(false)
const activeIndex = ref(-1)
const hasFetchedSuggestions = ref(false)

let debounceTimer: ReturnType<typeof setTimeout> | null = null
let activeAbortController: AbortController | null = null
let searchSeq = 0

const AUTOCOMPLETE_DEBOUNCE_MS = 250
const AUTOCOMPLETE_LIMIT = 6

const isBusy = computed(() => isNavigating.value || props.loading)
const trimmedQuery = computed(() => queryInput.value.trim())
const isMatchIdCandidate = computed(() => isValidMatchId(trimmedQuery.value))

const dropdownItems = computed<DropdownItem[]>(() => {
  const items: DropdownItem[] = []
  if (isMatchIdCandidate.value) {
    items.push({
      kind: 'match',
      id: `match-${trimmedQuery.value}`,
      matchId: trimmedQuery.value,
    })
  }
  for (const player of suggestions.value) {
    items.push({
      kind: 'player',
      id: `player-${player.accountId}`,
      player,
    })
  }
  return items
})

const showDropdown = computed(() =>
  dropdownOpen.value
  && trimmedQuery.value.length >= 2
  && (
    isMatchIdCandidate.value
    || suggestionsLoading.value
    || Boolean(suggestionsError.value)
    || suggestions.value.length > 0
    || hasFetchedSuggestions.value
  ),
)

const activeDescendantId = computed(() =>
  showDropdown.value && activeIndex.value >= 0 && activeIndex.value < dropdownItems.value.length
    ? `${listboxId}-opt-${activeIndex.value}`
    : undefined,
)

watch(activeDescendantId, (id) => {
  if (!id)
    return
  nextTick(() => {
    document.getElementById(id)?.scrollIntoView({ block: 'nearest' })
  })
})

function cancelAutocomplete() {
  if (debounceTimer) {
    clearTimeout(debounceTimer)
    debounceTimer = null
  }
  if (activeAbortController) {
    activeAbortController.abort()
    activeAbortController = null
  }
  suggestionsLoading.value = false
}

function closeDropdown() {
  dropdownOpen.value = false
  activeIndex.value = -1
}

async function fetchAutocompleteNow(raw: string) {
  const seq = ++searchSeq
  const controller = new AbortController()
  activeAbortController = controller
  suggestionsLoading.value = true
  suggestionsError.value = null

  try {
    const results = await searchPlayers(raw, {
      limit: AUTOCOMPLETE_LIMIT,
      signal: controller.signal,
    })
    if (seq !== searchSeq)
      return
    suggestions.value = results
    hasFetchedSuggestions.value = true
    suggestionsError.value = null
    if (activeIndex.value >= dropdownItems.value.length)
      activeIndex.value = -1
    suggestionsLoading.value = false
  }
  catch (err: unknown) {
    if (seq !== searchSeq || isAbortError(err))
      return
    suggestions.value = []
    hasFetchedSuggestions.value = false
    suggestionsError.value = extractApiError(err, 'Не удалось загрузить подсказки.')
    suggestionsLoading.value = false
  }
  finally {
    if (activeAbortController === controller)
      activeAbortController = null
  }
}

function retryAutocomplete() {
  if (trimmedQuery.value.length < 2)
    return
  cancelAutocomplete()
  void fetchAutocompleteNow(trimmedQuery.value)
}

function scheduleAutocomplete(raw: string) {
  cancelAutocomplete()
  const trimmed = raw.trim()
  if (trimmed.length < 2) {
    suggestions.value = []
    suggestionsError.value = null
    hasFetchedSuggestions.value = false
    activeIndex.value = -1
    return
  }

  suggestionsLoading.value = true
  suggestionsError.value = null
  debounceTimer = setTimeout(() => {
    debounceTimer = null
    void fetchAutocompleteNow(trimmed)
  }, AUTOCOMPLETE_DEBOUNCE_MS)
}

watch(
  () => props.initialQuery,
  (val) => {
    if (val && val !== queryInput.value)
      queryInput.value = val
  },
)

watch(
  () => route.fullPath,
  () => {
    isNavigating.value = false
    closeDropdown()
  },
)

watch(queryInput, (val) => {
  if (validationError.value)
    validationError.value = ''

  const trimmed = val.trim()
  if (trimmed.length >= 2) {
    dropdownOpen.value = true
    scheduleAutocomplete(trimmed)
  }
  else {
    cancelAutocomplete()
    closeDropdown()
    suggestions.value = []
    suggestionsError.value = null
    hasFetchedSuggestions.value = false
  }
})

async function openMatch(matchId: string) {
  cancelAutocomplete()
  closeDropdown()
  const targetPath = `/match/${matchId}`
  if (route.path === targetPath && !route.query.player)
    return
  isNavigating.value = true
  try {
    await navigateTo(targetPath)
  }
  finally {
    isNavigating.value = false
  }
}

async function openPlayerCard(player: PlayerSearchResult) {
  cancelAutocomplete()
  closeDropdown()
  recordRecentPlayer({
    accountId: player.accountId,
    personaName: player.personaName,
    avatarUrl: player.avatarUrl,
  })
  emit('selectPlayer', player)
  isNavigating.value = true
  try {
    await navigateTo(`/player/${player.accountId}`)
  }
  finally {
    isNavigating.value = false
  }
}

async function activateDropdownItem(item: DropdownItem) {
  if (item.kind === 'match') {
    await openMatch(item.matchId)
    return
  }
  await openPlayerCard(item.player)
}

async function handleSubmit() {
  if (isBusy.value)
    return

  if (showDropdown.value && activeIndex.value >= 0 && dropdownItems.value[activeIndex.value]) {
    await activateDropdownItem(dropdownItems.value[activeIndex.value]!)
    return
  }

  const cleaned = trimmedQuery.value
  if (!cleaned) {
    validationError.value = 'Введите ID матча, ник Steam или SteamID'
    return
  }

  const parsed = parsePlayerSearchQuery(cleaned)
  if (parsed.kind === 'direct_account') {
    validationError.value = ''
    cancelAutocomplete()
    closeDropdown()
    isNavigating.value = true
    try {
      await navigateTo(`/player/${parsed.accountId}`)
    }
    finally {
      isNavigating.value = false
    }
    return
  }

  if (isValidMatchId(cleaned)) {
    validationError.value = ''
    await openMatch(cleaned)
    return
  }

  if (cleaned.length < 2) {
    validationError.value = 'Введите минимум 2 символа или ID матча'
    return
  }

  validationError.value = ''
  cancelAutocomplete()
  closeDropdown()
  emit('searchPlayer', cleaned)
}

function handleInputFocus() {
  if (trimmedQuery.value.length >= 2) {
    dropdownOpen.value = true
    if (!hasFetchedSuggestions.value && !suggestionsLoading.value)
      scheduleAutocomplete(trimmedQuery.value)
  }
}

function handleInputKeydown(event: KeyboardEvent) {
  if (!showDropdown.value)
    return

  if (event.key === 'Escape') {
    event.preventDefault()
    closeDropdown()
    return
  }

  const count = dropdownItems.value.length
  if (count === 0)
    return

  if (event.key === 'ArrowDown') {
    event.preventDefault()
    activeIndex.value = (activeIndex.value + 1) % count
  }
  else if (event.key === 'ArrowUp') {
    event.preventDefault()
    activeIndex.value = activeIndex.value <= 0
      ? count - 1
      : activeIndex.value - 1
  }
}

function clearInput() {
  queryInput.value = ''
  validationError.value = ''
  cancelAutocomplete()
  closeDropdown()
  suggestions.value = []
  suggestionsError.value = null
  hasFetchedSuggestions.value = false
  nextTick(() => {
    document.getElementById(inputId)?.focus()
  })
}

function handleDocumentPointerDown(event: PointerEvent) {
  const target = event.target as Node | null
  if (formRef.value && target && !formRef.value.contains(target))
    closeDropdown()
}

onMounted(() => {
  document.addEventListener('pointerdown', handleDocumentPointerDown)
})

onBeforeUnmount(() => {
  cancelAutocomplete()
  document.removeEventListener('pointerdown', handleDocumentPointerDown)
})
</script>

<template>
  <form
    ref="formRef"
    class="match-search-form"
    :class="{ 'match-search-form--compact': compact }"
    novalidate
    @submit.prevent="handleSubmit"
  >
    <label
      v-if="!compact"
      class="match-search-form__label"
      :for="inputId"
    >
      Матч или игрок
    </label>

    <div class="match-search-form__row">
      <div class="match-search-form__field">
        <UiInput
          :id="inputId"
          v-model="queryInput"
          :label="compact ? 'Матч или игрок Deadlock' : undefined"
          :hide-label="compact"
          placeholder="ID матча, ник Steam или SteamID"
          inputmode="search"
          :size="compact ? 'md' : 'lg'"
          :invalid="Boolean(validationError)"
          :described-by="validationError ? errorId : undefined"
          :disabled="isBusy"
          role="combobox"
          :aria-expanded="showDropdown"
          :aria-controls="showDropdown && dropdownItems.length > 0 ? listboxId : undefined"
          :aria-activedescendant="activeDescendantId"
          aria-autocomplete="list"
          @focus="handleInputFocus"
          @keydown="handleInputKeydown"
        >
          <template #leading>
            <Search :size="15" :stroke-width="2.1" />
          </template>

          <template v-if="suggestionsLoading || queryInput" #trailing>
            <Loader2
              v-if="suggestionsLoading"
              class="match-search-form__spinner"
              :size="14"
              :stroke-width="2.2"
              aria-hidden="true"
            />
            <button
              v-if="queryInput"
              type="button"
              class="match-search-form__clear"
              aria-label="Очистить поле поиска"
              @mousedown.prevent
              @click="clearInput"
            >
              <X :size="14" :stroke-width="2.2" aria-hidden="true" />
            </button>
          </template>
        </UiInput>

        <!-- Unified autocomplete dropdown -->
        <div
          v-if="showDropdown"
          class="search-autocomplete"
        >
          <ul
            v-if="dropdownItems.length > 0"
            :id="listboxId"
            class="search-autocomplete__list"
            role="listbox"
            aria-label="Результаты быстрого поиска"
          >
            <li
              v-for="(item, idx) in dropdownItems"
              :id="`${listboxId}-opt-${idx}`"
              :key="item.id"
              class="search-autocomplete__option"
              :class="{
                'search-autocomplete__option--active': idx === activeIndex,
                'search-autocomplete__option--match': item.kind === 'match',
              }"
              role="option"
              tabindex="-1"
              :aria-selected="idx === activeIndex"
              @mouseenter="activeIndex = idx"
              @focus="activeIndex = idx"
              @mousedown.prevent
              @click="activateDropdownItem(item)"
              @keydown.enter.prevent="activateDropdownItem(item)"
            >
              <template v-if="item.kind === 'match'">
                <span class="search-autocomplete__match-icon" aria-hidden="true">
                  <Hash :size="15" :stroke-width="2.2" />
                </span>
                <span class="search-autocomplete__identity">
                  <span class="search-autocomplete__name">
                    Открыть матч #{{ item.matchId }}
                  </span>
                  <span class="search-autocomplete__meta">
                    Перейти к полному разбору матча
                  </span>
                </span>
                <ChevronRight class="search-autocomplete__chevron" :size="15" :stroke-width="2" aria-hidden="true" />
              </template>

              <template v-else>
                <span class="search-autocomplete__avatar">
                  <img
                    v-if="item.player.avatarUrl"
                    :src="item.player.avatarUrl"
                    alt=""
                    aria-hidden="true"
                    width="32"
                    height="32"
                    loading="lazy"
                    decoding="async"
                  >
                  <span v-else class="search-autocomplete__avatar-fallback" aria-hidden="true">
                    {{ item.player.personaName.slice(0, 2) }}
                  </span>
                </span>

                <span class="search-autocomplete__identity">
                  <span class="search-autocomplete__name" :title="item.player.personaName">
                    {{ item.player.personaName }}
                  </span>
                  <span class="search-autocomplete__meta">
                    #{{ item.player.accountId }}
                    <template v-if="item.player.matchesPlayedLast30d > 0">
                      · {{ item.player.matchesPlayedLast30d }} игр / 30д
                    </template>
                  </span>
                </span>

                <ChevronRight class="search-autocomplete__chevron" :size="15" :stroke-width="2" aria-hidden="true" />
              </template>
            </li>
          </ul>

          <div
            v-if="suggestionsLoading && suggestions.length === 0"
            class="search-autocomplete__status"
            role="status"
          >
            <span v-for="idx in (isMatchIdCandidate ? 2 : 3)" :key="idx" class="search-autocomplete__skeleton" aria-hidden="true" />
            <span class="sr-only">Ищем игроков...</span>
          </div>

          <div
            v-else-if="suggestionsError"
            class="search-autocomplete__error"
            role="alert"
          >
            <span class="search-autocomplete__error-text">{{ suggestionsError }}</span>
            <UiButton
              variant="secondary"
              size="sm"
              @mousedown.prevent
              @click="retryAutocomplete"
            >
              <RefreshCw :size="12" :stroke-width="2.2" aria-hidden="true" />
              <span>Повторить</span>
            </UiButton>
          </div>

          <p v-else-if="dropdownItems.length === 0" class="search-autocomplete__empty">
            Игроки не найдены. Попробуйте точный ник, SteamID или ID матча.
          </p>
        </div>
      </div>

      <UiButton
        class="match-search-form__submit"
        type="submit"
        variant="primary"
        :size="compact ? 'md' : 'lg'"
        :loading="isBusy"
      >
        <span>{{ isBusy ? 'Поиск...' : compact ? 'Открыть' : 'Найти' }}</span>
      </UiButton>
    </div>

    <p
      :id="errorId"
      class="match-search-form__error"
      role="alert"
    >
      {{ validationError }}
    </p>
  </form>
</template>

<style lang="scss" scoped>
.match-search-form {
  display: flex;
  flex-direction: column;
  gap: var(--space-2xs);
  width: 100%;

  &__label {
    @include eyebrow-label;
  }

  &__row {
    display: flex;
    flex-direction: column;
    gap: var(--space-xs);

    @include bp-sm {
      flex-direction: row;
      align-items: flex-start;
    }
  }

  &__field {
    position: relative;
    flex: 1 1 auto;
    min-width: 0;
  }

  &__spinner {
    color: var(--color-border-brass);
    animation: search-spin 0.9s linear infinite;
  }

  &__clear {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    padding: 0;
    color: var(--color-text-muted);
    background: transparent;
    border: 0;
    border-radius: var(--radius-xs);
    transition: color var(--transition-fast), background-color var(--transition-fast);

    @include focus-ring;

    &:hover {
      color: var(--color-text-primary);
      background: var(--color-bg-hover);
    }
  }

  &__submit {
    flex-shrink: 0;
  }

  &__error {
    min-height: 1.35em;
    font-size: var(--text-xs);
    font-weight: 500;
    line-height: 1.35;
    color: var(--color-danger-text);
  }

  &--compact .match-search-form__row {
    flex-direction: row;
    align-items: flex-start;
  }
}

.search-autocomplete {
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  right: 0;
  z-index: var(--z-popover);
  max-height: 320px;
  overflow-y: auto;
  padding: var(--space-2xs);
  background: var(--color-bg-surface);
  border: var(--border-ink);
  border-radius: var(--radius-sm);
  box-shadow: var(--shadow-popover);

  &__status {
    display: flex;
    flex-direction: column;
    gap: var(--space-2xs);
    padding: var(--space-2xs);
  }

  &__skeleton {
    display: block;
    height: 44px;
    border-radius: var(--radius-xs);
    border: 1px solid var(--color-border-subtle);
    background: linear-gradient(
      90deg,
      var(--color-bg-elevated) 25%,
      var(--color-bg-hover) 50%,
      var(--color-bg-elevated) 75%
    );
    background-size: 200% 100%;
    animation: autocomplete-shimmer 1.4s ease-in-out infinite;
  }

  &__list {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  &__option {
    display: grid;
    grid-template-columns: 32px minmax(0, 1fr) auto;
    align-items: center;
    gap: var(--space-xs);
    min-height: 48px;
    padding: var(--space-2xs) var(--space-xs);
    border-radius: var(--radius-xs);
    border: 1px solid transparent;
    cursor: pointer;
    transition:
      background-color var(--transition-fast),
      border-color var(--transition-fast);

    &--match {
      border-bottom: 1px dashed var(--color-border-subtle);
      border-radius: var(--radius-xs);
    }

    &--active,
    &:hover {
      background: var(--color-bg-hover);
      border-color: var(--color-border-default);
    }
  }

  &__match-icon {
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    aspect-ratio: 1;
    color: var(--color-brass-text);
    background: var(--color-bg-elevated);
    border: var(--border-ink-thin);
    border-radius: var(--radius-xs);
    flex-shrink: 0;
  }

  &__avatar {
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    aspect-ratio: 1;
    overflow: hidden;
    background: var(--color-art-well);
    border: var(--border-ink-thin);
    border-radius: var(--radius-xs);
    flex-shrink: 0;

    img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
  }

  &__avatar-fallback {
    font-family: var(--font-display);
    font-size: var(--text-2xs);
    font-weight: 700;
    color: var(--color-text-muted);
  }

  &__identity {
    display: flex;
    flex-direction: column;
    gap: 1px;
    min-width: 0;
  }

  &__name {
    @include type-card-title;
    @include truncate;
  }

  &__meta {
    @include tabular-nums;

    font-size: var(--text-2xs);
    color: var(--color-text-muted);

    @include truncate;
  }

  &__chevron {
    color: var(--color-text-muted);
    flex-shrink: 0;
  }

  &__empty {
    padding: var(--space-sm) var(--space-xs);
    font-size: var(--text-xs);
    color: var(--color-text-muted);
    text-align: center;
  }

  &__error {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-xs);
    padding: var(--space-xs) var(--space-sm);
    font-size: var(--text-xs);
    color: var(--color-danger-text);
    background: var(--color-status-danger-soft);
    border-top: 1px solid var(--color-status-danger-border);
    border-radius: var(--radius-xs);
  }

  &__error-text {
    flex: 1 1 180px;
    min-width: 0;
    line-height: 1.35;
  }
}

@keyframes search-spin {
  to {
    transform: rotate(360deg);
  }
}

@keyframes autocomplete-shimmer {
  0% {
    background-position: 200% 0;
  }

  100% {
    background-position: -200% 0;
  }
}
</style>
