<script setup lang="ts">
import { Check, ChevronDown } from '@lucide/vue'

export interface SelectOption {
  value: string
  label: string
}

const props = withDefaults(
  defineProps<{
    id?: string
    label?: string
    hideLabel?: boolean
    placeholder?: string
    options: SelectOption[]
    size?: 'sm' | 'md'
    block?: boolean
    disabled?: boolean
  }>(),
  {
    id: undefined,
    label: undefined,
    hideLabel: false,
    placeholder: '',
    size: 'md',
    block: false,
    disabled: false,
  },
)

const model = defineModel<string>({ default: '' })
const autoId = useId()
const selectId = computed(() => props.id ?? autoId)
const labelId = computed(() => `${selectId.value}-label`)
const listboxId = computed(() => `${selectId.value}-listbox`)

const isOpen = ref(false)
const openAbove = ref(false)
const activeIndex = ref(0)
const rootEl = ref<HTMLElement | null>(null)
const triggerEl = ref<HTMLButtonElement | null>(null)

const selectedIndex = computed(() =>
  props.options.findIndex(opt => opt.value === model.value),
)

const selectedLabel = computed(() =>
  selectedIndex.value >= 0
    ? (props.options[selectedIndex.value]?.label ?? '')
    : props.placeholder,
)

const activeOptionId = computed(() =>
  isOpen.value
    ? `${selectId.value}-opt-${activeIndex.value}`
    : undefined,
)

function updatePlacement() {
  if (!import.meta.client || !triggerEl.value)
    return
  const rect = triggerEl.value.getBoundingClientRect()
  const spaceBelow = window.innerHeight - rect.bottom
  const estimatedMenuHeight = Math.min(260, props.options.length * 34 + 12)
  openAbove.value = spaceBelow < estimatedMenuHeight && rect.top > estimatedMenuHeight
}

function openMenu() {
  if (props.disabled || props.options.length === 0)
    return
  activeIndex.value = Math.max(0, selectedIndex.value)
  updatePlacement()
  isOpen.value = true
}

function closeMenu(restoreFocus = false) {
  isOpen.value = false
  if (restoreFocus) {
    nextTick(() => triggerEl.value?.focus())
  }
}

function toggleMenu() {
  if (isOpen.value)
    closeMenu()
  else
    openMenu()
}

function selectByIndex(idx: number) {
  const opt = props.options[idx]
  if (!opt)
    return
  model.value = opt.value
  closeMenu(true)
}

function onTriggerKeydown(event: KeyboardEvent) {
  if (props.disabled)
    return

  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    if (!isOpen.value) {
      openMenu()
      return
    }
    const delta = event.key === 'ArrowDown'
      ? 1
      : -1
    const count = props.options.length
    activeIndex.value = (activeIndex.value + delta + count) % count
    return
  }

  if (event.key === 'Home' && isOpen.value) {
    event.preventDefault()
    activeIndex.value = 0
    return
  }

  if (event.key === 'End' && isOpen.value) {
    event.preventDefault()
    activeIndex.value = Math.max(0, props.options.length - 1)
    return
  }

  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    if (!isOpen.value)
      openMenu()
    else
      selectByIndex(activeIndex.value)
    return
  }

  if (event.key === 'Escape' && isOpen.value) {
    event.preventDefault()
    event.stopPropagation()
    closeMenu(true)
    return
  }

  if (event.key === 'Tab' && isOpen.value) {
    closeMenu(false)
  }
}

function onDocumentClick(event: MouseEvent) {
  if (!isOpen.value || !rootEl.value)
    return
  if (!rootEl.value.contains(event.target as Node)) {
    closeMenu(false)
  }
}

watch(
  () => props.disabled,
  (isDisabled) => {
    if (isDisabled && isOpen.value)
      closeMenu(false)
  },
)

watch(isOpen, (open) => {
  if (!open || !import.meta.client)
    return
  document.addEventListener('click', onDocumentClick)
  onWatcherCleanup(() => {
    document.removeEventListener('click', onDocumentClick)
  })
})

watch([isOpen, activeIndex], ([open]) => {
  if (!open || !import.meta.client)
    return
  nextTick(() => {
    const activeEl = rootEl.value?.querySelector<HTMLElement>(`#${CSS.escape(`${selectId.value}-opt-${activeIndex.value}`)}`)
    activeEl?.scrollIntoView({ block: 'nearest' })
  })
})
</script>

<template>
  <div
    ref="rootEl"
    class="ui-select"
    :class="[
      `ui-select--${size}`,
      {
        'ui-select--block': block,
        'ui-select--open': isOpen,
        'ui-select--disabled': disabled,
      },
    ]"
  >
    <label
      v-if="label"
      :id="labelId"
      class="ui-select__label"
      :class="{ 'sr-only': hideLabel }"
      :for="selectId"
    >
      {{ label }}
    </label>

    <div class="ui-select__wrap">
      <button
        :id="selectId"
        ref="triggerEl"
        type="button"
        role="combobox"
        class="ui-select__control"
        :disabled="disabled"
        :aria-labelledby="label ? labelId : undefined"
        :aria-label="!label ? (placeholder || 'Выбор значения') : undefined"
        :aria-expanded="isOpen"
        aria-haspopup="listbox"
        :aria-controls="isOpen ? listboxId : undefined"
        :aria-activedescendant="activeOptionId"
        @click="toggleMenu"
        @keydown="onTriggerKeydown"
      >
        <span class="ui-select__value" :title="selectedLabel">{{ selectedLabel }}</span>
        <ChevronDown
          class="ui-select__chevron"
          :class="{ 'ui-select__chevron--open': isOpen }"
          :size="14"
          :stroke-width="2.2"
          aria-hidden="true"
        />
      </button>

      <ul
        v-if="isOpen"
        :id="listboxId"
        class="ui-select__menu"
        :class="{ 'ui-select__menu--above': openAbove }"
        role="listbox"
        tabindex="-1"
        :aria-labelledby="label ? labelId : undefined"
        :aria-label="!label ? (placeholder || 'Выбор значения') : undefined"
        @keydown="onTriggerKeydown"
      >
        <li
          v-for="(opt, idx) in options"
          :id="`${selectId}-opt-${idx}`"
          :key="opt.value"
          role="option"
          tabindex="-1"
          class="ui-select__option"
          :class="{
            'ui-select__option--selected': opt.value === model,
            'ui-select__option--active': idx === activeIndex,
          }"
          :aria-selected="opt.value === model"
          @mouseenter="activeIndex = idx"
          @focus="activeIndex = idx"
          @mousedown.prevent
          @click="selectByIndex(idx)"
          @keydown.enter.prevent.stop="selectByIndex(idx)"
          @keydown.space.prevent.stop="selectByIndex(idx)"
        >
          <span class="ui-select__option-label" :title="opt.label">{{ opt.label }}</span>
          <Check
            v-if="opt.value === model"
            class="ui-select__check"
            :size="13"
            :stroke-width="2.4"
            aria-hidden="true"
          />
        </li>
      </ul>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.ui-select {
  position: relative;
  display: inline-flex;
  flex-direction: column;
  gap: var(--space-2xs);

  &--block {
    display: flex;
    width: 100%;
  }

  &--open {
    z-index: var(--z-popover);
  }

  &--disabled {
    opacity: 0.55;
  }

  &__label {
    @include eyebrow-label;

    cursor: default;
  }

  &__wrap {
    position: relative;
    width: 100%;
  }

  &__control {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-xs);
    width: 100%;
    height: var(--control-md);
    padding: 0 var(--space-sm);
    font-size: var(--text-xs);
    font-weight: 600;
    text-align: left;
    color: var(--color-text-primary);
    background: var(--color-bg-inset);
    border: var(--border-control);
    border-radius: var(--radius-sm);
    box-shadow: var(--shadow-ink-xs);
    cursor: pointer;
    transition:
      border-color var(--transition-fast),
      background-color var(--transition-fast);

    @include focus-ring;

    &:hover:not(:disabled) {
      background: var(--color-bg-elevated);
    }

    &:disabled {
      cursor: not-allowed;
      box-shadow: none;
    }
  }

  &--open .ui-select__control {
    background: var(--color-bg-elevated);
    border-color: var(--color-border-brass);
  }

  &--sm .ui-select__control {
    height: var(--control-sm);
  }

  &__value {
    min-width: 0;

    @include truncate;
  }

  &__chevron {
    flex-shrink: 0;
    color: var(--color-text-muted);
    transition: transform var(--transition-fast);

    &--open {
      transform: rotate(180deg);
      color: var(--color-brass-text);
    }
  }

  &__menu {
    position: absolute;
    left: 0;
    right: 0;
    top: calc(100% + var(--space-2xs));
    z-index: var(--z-popover);
    max-height: 260px;
    overflow-y: auto;
    padding: var(--space-2xs);
    background: var(--color-bg-surface);
    border: var(--border-ink);
    border-top: 3px solid var(--color-border-brass);
    border-radius: var(--radius-sm);
    box-shadow: var(--shadow-popover);

    &--above {
      top: auto;
      bottom: calc(100% + var(--space-2xs));
    }
  }

  &__option {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-xs);
    padding: var(--space-xs) var(--space-sm);
    font-size: var(--text-xs);
    line-height: 1.3;
    color: var(--color-text-secondary);
    border-radius: var(--radius-xs);
    cursor: pointer;
    transition:
      background-color var(--transition-fast),
      color var(--transition-fast);

    &--active {
      color: var(--color-text-primary);
      background: var(--color-bg-hover);
    }

    &--selected {
      color: var(--color-brass-text);
      font-weight: 600;
    }
  }

  &__option-label {
    min-width: 0;

    @include truncate;
  }

  &__check {
    flex-shrink: 0;
    color: var(--color-brass-text);
  }
}
</style>
