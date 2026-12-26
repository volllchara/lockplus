<script setup lang="ts">
import { ArrowRight, Search } from '@lucide/vue'

const props = withDefaults(
  defineProps<{
    initialMatchId?: string
    compact?: boolean
  }>(),
  {
    initialMatchId: '',
    compact: false,
  },
)

const matchIdInput = ref(props.initialMatchId)
const validationError = ref('')
const { record } = useRecentMatches()

watch(
  () => props.initialMatchId,
  (val) => {
    matchIdInput.value = val
  },
)

watch(matchIdInput, () => {
  if (validationError.value)
    validationError.value = ''
})

async function handleSubmit() {
  const cleaned = matchIdInput.value.trim()
  if (!cleaned) {
    validationError.value = 'Введите числовой ID матча Deadlock (например, 157785345).'
    return
  }

  if (!/^\d{5,14}$/.test(cleaned)) {
    validationError.value = 'ID матча должен состоять из цифр (5-14 знаков).'
    return
  }

  validationError.value = ''
  record(cleaned)
  await navigateTo(`/match/${cleaned}`)
}
</script>

<template>
  <form
    class="match-search"
    :class="{ 'match-search--compact': compact }"
    novalidate
    @submit.prevent="handleSubmit"
  >
    <div class="match-search__row">
      <UiInput
        v-model="matchIdInput"
        label="ID матча Deadlock"
        :hide-label="compact"
        placeholder="Например, 157785345"
        inputmode="numeric"
        :size="compact ? 'md' : 'lg'"
        :error="validationError"
        tabular
      >
        <template #leading>
          <Search :size="15" :stroke-width="2" />
        </template>
      </UiInput>

      <UiButton
        class="match-search__submit"
        type="submit"
        variant="primary"
        :size="compact ? 'md' : 'lg'"
      >
        <span>{{ compact ? 'Открыть' : 'Разобрать' }}</span>
        <ArrowRight :size="15" :stroke-width="2" aria-hidden="true" />
      </UiButton>
    </div>
  </form>
</template>

<style lang="scss" scoped>
.match-search {
  width: 100%;

  &__row {
    display: flex;
    flex-direction: column;
    gap: var(--space-xs);

    @include bp-sm {
      flex-direction: row;
      align-items: flex-end;
    }
  }

  &__submit {
    flex-shrink: 0;
  }

  &--compact .match-search__row {
    flex-direction: row;
    align-items: flex-start;
  }
}
</style>
