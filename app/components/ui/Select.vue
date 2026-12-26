<script setup lang="ts">
import { ChevronDown } from '@lucide/vue'

export interface SelectOption {
  value: string
  label: string
}

const props = withDefaults(
  defineProps<{
    id?: string
    label?: string
    hideLabel?: boolean
    options: SelectOption[]
    size?: 'sm' | 'md'
    block?: boolean
  }>(),
  {
    id: undefined,
    label: undefined,
    hideLabel: false,
    size: 'md',
    block: false,
  },
)

const model = defineModel<string>({ default: '' })
const autoId = useId()
const selectId = computed(() => props.id ?? autoId)
</script>

<template>
  <div
    class="ui-select"
    :class="[`ui-select--${size}`, { 'ui-select--block': block }]"
  >
    <label
      v-if="label"
      class="ui-select__label"
      :class="{ 'sr-only': hideLabel }"
      :for="selectId"
    >
      {{ label }}
    </label>

    <div class="ui-select__wrap">
      <select :id="selectId" v-model="model" class="ui-select__control">
        <option v-for="opt in options" :key="opt.value" :value="opt.value">
          {{ opt.label }}
        </option>
      </select>
      <ChevronDown class="ui-select__chevron" :size="14" :stroke-width="2" aria-hidden="true" />
    </div>
  </div>
</template>

<style lang="scss" scoped>
.ui-select {
  display: inline-flex;
  flex-direction: column;
  gap: var(--space-2xs);

  &--block {
    display: flex;
    width: 100%;
  }

  &__label {
    @include eyebrow-label;
  }

  &__wrap {
    position: relative;
    display: inline-flex;
    align-items: center;
    width: 100%;
  }

  &__control {
    appearance: none;
    width: 100%;
    height: var(--control-md);
    padding: 0 32px 0 var(--space-sm);
    font-size: var(--text-xs);
    font-weight: 500;
    color: var(--color-text-primary);
    background: var(--color-bg-inset);
    border: 1px solid var(--color-border-default);
    border-radius: var(--radius-sm);
    cursor: pointer;
    transition: border-color var(--transition-fast), background-color var(--transition-fast);

    @include focus-ring;

    &:hover {
      background: var(--color-bg-elevated);
      border-color: var(--color-border-strong);
    }
  }

  &--sm .ui-select__control {
    height: var(--control-sm);
  }

  &__chevron {
    position: absolute;
    right: 10px;
    color: var(--color-text-muted);
    pointer-events: none;
  }
}
</style>
