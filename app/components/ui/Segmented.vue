<script setup lang="ts" generic="T extends string = string">
export interface SegmentedOption<T extends string = string> {
  value: T
  label: string
  badge?: string | number
}

const props = withDefaults(
  defineProps<{
    options: SegmentedOption<T>[]
    legend: string
    idPrefix?: string
    size?: 'sm' | 'md'
    variant?: 'segmented' | 'tabs'
  }>(),
  {
    idPrefix: undefined,
    size: 'sm',
    variant: 'segmented',
  },
)

const model = defineModel<T>({ required: true })
const autoPrefix = useId()
const prefix = computed(() => props.idPrefix ?? autoPrefix)
const activeTabIndex = computed(() => {
  const idx = props.options.findIndex(opt => opt.value === model.value)
  return idx >= 0
    ? idx
    : 0
})

function onKeydown(event: KeyboardEvent, index: number) {
  if (props.variant !== 'tabs')
    return
  const count = props.options.length
  if (count < 2)
    return

  let nextIdx: number | null = null
  if (event.key === 'ArrowRight')
    nextIdx = (index + 1) % count
  else if (event.key === 'ArrowLeft')
    nextIdx = (index - 1 + count) % count
  else if (event.key === 'Home')
    nextIdx = 0
  else if (event.key === 'End')
    nextIdx = count - 1

  if (nextIdx === null)
    return
  event.preventDefault()
  const target = props.options[nextIdx]
  if (target) {
    model.value = target.value
    nextTick(() => {
      document.getElementById(`${prefix.value}-tab-${target.value}`)?.focus()
    })
  }
}
</script>

<template>
  <div
    v-if="variant === 'tabs'"
    class="ui-segmented ui-segmented--tabs"
    :class="`ui-segmented--${size}`"
    role="tablist"
    :aria-label="legend"
  >
    <button
      v-for="(opt, idx) in options"
      :id="`${prefix}-tab-${opt.value}`"
      :key="opt.value"
      type="button"
      role="tab"
      class="ui-segmented__btn"
      :class="{ 'ui-segmented__btn--active': model === opt.value }"
      :aria-selected="model === opt.value"
      :aria-controls="props.idPrefix && model === opt.value ? `${props.idPrefix}-panel-${opt.value}` : undefined"
      :tabindex="idx === activeTabIndex ? 0 : -1"
      @click="model = opt.value"
      @keydown="onKeydown($event, idx)"
    >
      <span>{{ opt.label }}</span>
      <span v-if="opt.badge !== undefined" class="ui-segmented__badge">{{ opt.badge }}</span>
    </button>
  </div>

  <fieldset v-else class="ui-segmented" :class="`ui-segmented--${size}`">
    <legend class="sr-only">
      {{ legend }}
    </legend>
    <button
      v-for="opt in options"
      :key="opt.value"
      type="button"
      class="ui-segmented__btn"
      :class="{ 'ui-segmented__btn--active': model === opt.value }"
      :aria-pressed="model === opt.value"
      @click="model = opt.value"
    >
      <span>{{ opt.label }}</span>
      <span v-if="opt.badge !== undefined" class="ui-segmented__badge">{{ opt.badge }}</span>
    </button>
  </fieldset>
</template>

<style lang="scss" scoped>
.ui-segmented {
  display: inline-flex;
  align-items: center;
  min-width: 0;
  max-width: 100%;
  overflow-x: auto;
  scrollbar-width: none;
  gap: var(--space-3xs);
  padding: var(--space-3xs);
  margin: 0;
  background: var(--color-bg-inset);
  border: var(--border-control);
  border-radius: var(--radius-sm);
  box-shadow: var(--shadow-ink-xs);

  &::-webkit-scrollbar {
    display: none;
  }

  &--tabs {
    width: 100%;
    overflow: auto hidden;
    scrollbar-width: none;
    background: transparent;
    border: 0;
    border-bottom: var(--border-ink);
    border-radius: 0;
    box-shadow: none;
    padding: 0;
    gap: 3px;

    @include bp-sm {
      gap: var(--space-xs);
    }

    &::-webkit-scrollbar {
      display: none;
    }

    .ui-segmented__btn {
      position: relative;
      height: var(--control-sm);
      padding: 0 var(--space-xs);
      border: var(--border-ink);
      border-bottom: 0;
      border-radius: 4px 8px 0 0;
      background: var(--color-bg-elevated);
      color: var(--color-text-secondary);
      font-size: var(--text-xs);
      font-weight: 600;
      letter-spacing: 0.01em;

      @include bp-sm {
        height: var(--control-md);
        padding: 0 var(--space-md);
        border-radius: 5px 10px 0 0;
        font-size: var(--text-sm);
      }

      &:hover:not(.ui-segmented__btn--active) {
        background: var(--color-bg-hover);
        color: var(--color-text-primary);
      }
    }

    .ui-segmented__btn--active {
      background: var(--color-caption-bg);
      color: var(--color-caption-fg);
      border-color: var(--color-border-ink);

      .ui-segmented__badge {
        background: var(--color-badge-on-caption);
        color: inherit;
      }
    }
  }

  &__btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-2xs);
    height: calc(var(--control-sm) - 8px);
    padding: 0 var(--space-sm);
    font-size: var(--text-xs);
    font-weight: 600;
    line-height: 1.2;
    color: var(--color-text-secondary);
    background: transparent;
    border: 1px solid transparent;
    border-radius: var(--radius-xs);
    white-space: nowrap;
    transition:
      color var(--transition-fast),
      background-color var(--transition-fast);

    &:focus-visible {
      outline: 2px solid var(--color-border-brass);
      outline-offset: -3px;
      box-shadow: none;
    }

    &:hover:not(&--active) {
      color: var(--color-text-primary);
      background: var(--color-bg-hover);
    }

    &--active {
      color: var(--color-caption-fg);
      background: var(--color-caption-bg);
      border-color: var(--color-border-ink);

      &:focus-visible {
        outline-color: var(--color-caption-fg);
      }
    }
  }

  &--md:not(.ui-segmented--tabs) .ui-segmented__btn {
    height: calc(var(--control-md) - 8px);
    padding: 0 var(--space-sm);
  }

  &__badge {
    @include tabular-nums;

    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 18px;
    height: 18px;
    padding: 0 var(--space-3xs);
    font-size: var(--text-2xs);
    font-weight: 600;
    line-height: 1;
    border-radius: var(--radius-xs);
    background: var(--color-bg-inset);
    color: var(--color-text-muted);
  }

  &__btn--active .ui-segmented__badge {
    background: var(--color-badge-on-caption);
    color: inherit;
  }
}
</style>
