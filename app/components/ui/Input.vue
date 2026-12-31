<script setup lang="ts">
const props = withDefaults(
  defineProps<{
    id?: string
    label?: string
    hideLabel?: boolean
    placeholder?: string
    type?: string
    inputmode?: 'text' | 'numeric' | 'decimal' | 'search' | 'email' | 'url'
    autocomplete?: string
    error?: string
    invalid?: boolean
    describedBy?: string
    disabled?: boolean
    size?: 'md' | 'lg'
    tabular?: boolean
    role?: string
    ariaExpanded?: boolean
    ariaControls?: string
    ariaActivedescendant?: string
    ariaAutocomplete?: 'none' | 'inline' | 'list' | 'both'
  }>(),
  {
    id: undefined,
    label: undefined,
    hideLabel: false,
    placeholder: '',
    type: 'text',
    inputmode: 'text',
    autocomplete: 'off',
    error: '',
    invalid: false,
    describedBy: undefined,
    disabled: false,
    size: 'md',
    tabular: false,
    role: undefined,
    ariaExpanded: undefined,
    ariaControls: undefined,
    ariaActivedescendant: undefined,
    ariaAutocomplete: undefined,
  },
)

const emit = defineEmits<{
  focus: [event: FocusEvent]
  blur: [event: FocusEvent]
  keydown: [event: KeyboardEvent]
}>()

const model = defineModel<string>({ default: '' })

const autoId = useId()
const inputId = computed(() => props.id ?? autoId)
const errorId = computed(() => `${inputId.value}-error`)
const isInvalid = computed(() => Boolean(props.error) || props.invalid)
const ariaDescribedBy = computed(() => {
  const ids = [
    props.error ? errorId.value : null,
    props.describedBy,
  ].filter(Boolean)
  return ids.length > 0
    ? ids.join(' ')
    : undefined
})
</script>

<template>
  <div class="ui-input" :class="[`ui-input--${size}`, { 'ui-input--disabled': disabled }]">
    <label
      v-if="label"
      class="ui-input__label"
      :class="{ 'sr-only': hideLabel }"
      :for="inputId"
    >
      {{ label }}
    </label>

    <div
      class="ui-input__wrap"
      :class="{
        'ui-input__wrap--error': isInvalid,
      }"
    >
      <span v-if="$slots.leading" class="ui-input__leading" aria-hidden="true">
        <slot name="leading" />
      </span>

      <input
        :id="inputId"
        v-model="model"
        class="ui-input__control"
        :class="{ 'ui-input__control--tabular': tabular }"
        :type="type"
        :inputmode="inputmode"
        :autocomplete="autocomplete"
        :placeholder="placeholder"
        :disabled="disabled"
        :role="role"
        :aria-invalid="isInvalid"
        :aria-describedby="ariaDescribedBy"
        :aria-expanded="ariaExpanded"
        :aria-controls="ariaControls"
        :aria-activedescendant="ariaActivedescendant"
        :aria-autocomplete="ariaAutocomplete"
        @focus="emit('focus', $event)"
        @blur="emit('blur', $event)"
        @keydown="emit('keydown', $event)"
      >

      <span v-if="$slots.trailing" class="ui-input__trailing">
        <slot name="trailing" />
      </span>
    </div>

    <p v-if="error" :id="errorId" class="ui-input__error" role="alert">
      {{ error }}
    </p>
  </div>
</template>

<style lang="scss" scoped>
.ui-input {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-width: 0;
  gap: var(--space-2xs);
  width: 100%;

  &--disabled {
    opacity: 0.65;
  }

  &__label {
    @include eyebrow-label;
  }

  &__wrap {
    position: relative;
    display: flex;
    align-items: center;
    min-width: 0;
    height: var(--control-md);
    background: var(--color-bg-inset);
    border: var(--border-control);
    border-radius: var(--radius-sm);
    box-shadow: inset 0 2px 3px rgb(0 0 0 / 22%);
    transition: border-color var(--transition-fast), box-shadow var(--transition-fast);

    &:hover {
      border-color: var(--color-border-strong);
    }

    &:focus-within {
      border-color: var(--color-border-brass);
      outline: 2px solid transparent;
      outline-offset: 2px;
      box-shadow: var(--shadow-focus);
    }

    &--error {
      border-color: var(--color-status-danger);
    }
  }

  &--lg .ui-input__wrap {
    height: var(--control-lg);
  }

  &__leading {
    display: inline-flex;
    align-items: center;
    padding-left: var(--space-sm);
    color: var(--color-text-muted);
    pointer-events: none;
  }

  &__trailing {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2xs);
    padding-right: var(--space-xs);
    color: var(--color-text-muted);
    flex-shrink: 0;
  }

  &__control {
    width: 100%;
    min-width: 0;
    height: 100%;
    padding: 0 var(--space-sm);
    background: transparent;
    border: 0;
    color: var(--color-text-primary);
    font-size: var(--text-sm);

    &:focus {
      outline: 2px solid transparent;
    }

    &:disabled {
      cursor: not-allowed;
    }

    &::placeholder {
      color: var(--color-text-muted);
      font-family: var(--font-sans);
    }

    &--tabular {
      @include tabular-nums;
    }
  }

  &--lg .ui-input__control {
    padding: 0 var(--space-md);
    font-size: var(--text-base);
  }

  &__error {
    font-size: var(--text-xs);
    font-weight: 500;
    color: var(--color-danger-text);
  }
}
</style>
