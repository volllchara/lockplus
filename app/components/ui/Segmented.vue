<script setup lang="ts">
export interface SegmentedOption {
  value: string
  label: string
  badge?: string | number
}

const props = withDefaults(
  defineProps<{
    options: SegmentedOption[]
    legend: string
    size?: 'sm' | 'md'
    variant?: 'segmented' | 'tabs'
  }>(),
  {
    size: 'sm',
    variant: 'segmented',
  },
)

const model = defineModel<string>({ required: true })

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
  if (target)
    model.value = target.value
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
      :key="opt.value"
      type="button"
      role="tab"
      class="ui-segmented__btn"
      :class="{ 'ui-segmented__btn--active': model === opt.value }"
      :aria-selected="model === opt.value"
      :tabindex="model === opt.value ? 0 : -1"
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
  gap: 2px;
  padding: 3px;
  margin: 0;
  background: var(--color-bg-inset);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-sm);

  &--tabs {
    background: transparent;
    border: 0;
    border-bottom: 1px solid var(--color-border-subtle);
    border-radius: 0;
    padding: 0;
    gap: var(--space-xs);

    .ui-segmented__btn {
      position: relative;
      height: var(--control-md);
      padding: 0 var(--space-sm);
      border-radius: var(--radius-xs) var(--radius-xs) 0 0;
    }

    .ui-segmented__btn--active {
      background: transparent;
      box-shadow: none;
      color: var(--color-text-primary);

      &::after {
        content: '';
        position: absolute;
        left: 0;
        right: 0;
        bottom: -1px;
        height: 2px;
        background: var(--color-weapon);
      }
    }
  }

  &__btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    height: calc(var(--control-sm) - 4px);
    padding: 0 var(--space-sm);
    font-size: var(--text-xs);
    font-weight: 600;
    line-height: 1;
    color: var(--color-text-muted);
    background: transparent;
    border: 0;
    border-radius: var(--radius-xs);
    white-space: nowrap;

    @include optical-text;

    > span {
      @include optical-text;
    }

    transition:
      color var(--transition-fast),
      background-color var(--transition-fast);

    @include focus-ring;

    &:hover {
      color: var(--color-text-primary);
    }

    &--active {
      color: var(--color-text-primary);
      background: var(--color-bg-elevated);
      box-shadow: inset 0 0 0 1px var(--color-border-default);
    }
  }

  &--md .ui-segmented__btn {
    height: calc(var(--control-md) - 4px);
    padding: 0 var(--space-md);
    font-size: var(--text-sm);
  }

  &__badge {
    @include tabular-nums;

    padding: 1px 6px;
    font-size: var(--text-2xs);
    font-weight: 600;
    color: var(--color-text-secondary);
    background: var(--color-bg-elevated);
    border-radius: var(--radius-pill);
  }
}
</style>
