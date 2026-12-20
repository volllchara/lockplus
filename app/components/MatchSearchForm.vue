<script setup lang="ts">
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
const inputId = useId()
const errorId = useId()

watch(
  () => props.initialMatchId,
  (val) => {
    matchIdInput.value = val
  },
)

async function handleSubmit() {
  const cleaned = matchIdInput.value.trim()
  if (!cleaned) {
    validationError.value = 'Введите числовой ID матча Deadlock (например, 157785345).'
    return
  }

  if (cleaned.toLowerCase() === 'demo') {
    validationError.value = ''
    await navigateTo('/match/demo')
    return
  }

  if (!/^\d{5,14}$/.test(cleaned)) {
    validationError.value = 'ID матча должен состоять из цифр (5-14 знаков).'
    return
  }

  validationError.value = ''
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
    <div class="match-search__field">
      <label class="match-search__label" :class="{ 'sr-only': compact }" :for="inputId">
        ID матча Deadlock
      </label>

      <div class="match-search__controls">
        <input
          :id="inputId"
          v-model="matchIdInput"
          class="match-search__input"
          type="text"
          inputmode="numeric"
          autocomplete="off"
          placeholder="Например, 157785345"
          :aria-invalid="Boolean(validationError)"
          :aria-describedby="validationError ? errorId : undefined"
          @input="validationError = ''"
        >
        <button class="match-search__submit" type="submit">
          Анализировать
        </button>
      </div>

      <p v-if="validationError" :id="errorId" class="match-search__error" role="alert">
        {{ validationError }}
      </p>
    </div>
  </form>
</template>

<style lang="scss" scoped>
.match-search {
  width: 100%;

  &__field {
    display: flex;
    flex-direction: column;
    gap: var(--space-xs);
  }

  &__label {
    font-size: var(--text-xs);
    font-weight: 600;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--color-text-secondary);
  }

  &__controls {
    display: flex;
    flex-direction: column;
    gap: var(--space-xs);

    @include bp-sm {
      flex-direction: row;
    }
  }

  &__input {
    flex: 1;
    min-height: 48px;
    padding: 0 var(--space-md);
    background: var(--color-bg-inset);
    border: 1px solid var(--color-border-strong);
    border-radius: var(--radius-sm);
    color: var(--color-text-primary);
    @include tabular-nums;
    font-size: var(--text-base);
    transition: border-color var(--transition-fast), box-shadow var(--transition-fast);
    @include focus-ring;

    &::placeholder {
      color: var(--color-text-muted);
      font-family: var(--font-sans);
    }

    &:hover {
      border-color: var(--color-border-accent);
    }

    &[aria-invalid='true'] {
      border-color: var(--color-status-danger);
    }
  }

  &__submit {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 48px;
    padding: 0 var(--space-lg);
    background: linear-gradient(180deg, var(--color-weapon) 0%, #c87903 100%);
    color: var(--color-text-inverse);
    border: 1px solid var(--color-weapon-light);
    border-radius: var(--radius-sm);
    font-weight: 700;
    font-size: var(--text-sm);
    line-height: 1;
    text-align: center;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    white-space: nowrap;
    transition: filter var(--transition-fast), transform var(--transition-fast);
    @include focus-ring;

    &:hover {
      filter: brightness(1.08);
    }

    &:active {
      transform: translateY(1px);
    }
  }

  &__error {
    font-size: var(--text-xs);
    color: var(--color-status-danger);
  }

  &--compact {
    .match-search__input,
    .match-search__submit {
      min-height: 38px;
      font-size: var(--text-sm);
    }
  }
}
</style>
