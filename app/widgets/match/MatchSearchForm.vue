<script setup lang="ts">
import { ArrowRight, Search } from '@lucide/vue'

const props = withDefaults(
  defineProps<{
    initialMatchId?: string
    compact?: boolean
    loading?: boolean
  }>(),
  {
    initialMatchId: '',
    compact: false,
    loading: false,
  },
)

const route = useRoute()
const matchIdInput = ref(props.initialMatchId)
const validationError = ref('')
const isNavigating = ref(false)
const inputId = useId()
const errorId = `${inputId}-error`

const isBusy = computed(() => isNavigating.value || props.loading)

watch(
  () => props.initialMatchId,
  (val) => {
    matchIdInput.value = val
  },
)

watch(
  () => route.fullPath,
  () => {
    isNavigating.value = false
  },
)

watch(matchIdInput, () => {
  if (validationError.value)
    validationError.value = ''
})

async function handleSubmit() {
  if (isBusy.value)
    return

  const cleaned = matchIdInput.value.trim()
  if (!cleaned) {
    validationError.value = 'Введите ID матча (например, 157785345)'
    return
  }

  if (!/^\d{5,14}$/.test(cleaned)) {
    validationError.value = 'ID матча должен содержать от 5 до 14 цифр'
    return
  }

  validationError.value = ''

  const targetPath = `/match/${cleaned}`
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
</script>

<template>
  <form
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
      Номер дела (ID матча)
    </label>

    <div class="match-search-form__row">
      <UiInput
        :id="inputId"
        v-model="matchIdInput"
        :label="compact ? 'ID матча Deadlock' : undefined"
        :hide-label="compact"
        placeholder="Например, 157785345"
        inputmode="numeric"
        :size="compact ? 'md' : 'lg'"
        :invalid="Boolean(validationError)"
        :described-by="validationError ? errorId : undefined"
        :disabled="isBusy"
        tabular
      >
        <template #leading>
          <Search :size="15" :stroke-width="2.1" />
        </template>
      </UiInput>

      <UiButton
        class="match-search-form__submit"
        type="submit"
        variant="primary"
        :size="compact ? 'md' : 'lg'"
        :loading="isBusy"
      >
        <span>{{ isBusy ? 'Загрузка...' : compact ? 'Открыть' : 'Разобрать дело' }}</span>
        <ArrowRight v-if="!isBusy" :size="15" :stroke-width="2.2" aria-hidden="true" />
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
</style>
