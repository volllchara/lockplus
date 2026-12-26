<script setup lang="ts">
const props = withDefaults(
  defineProps<{
    label: string
    align?: 'left' | 'right'
  }>(),
  {
    align: 'right',
  },
)

const isOpen = ref(false)
const openBelow = ref(false)
const rootEl = ref<HTMLElement | null>(null)
const triggerEl = ref<HTMLButtonElement | null>(null)
const panelId = useId()

function updatePlacement() {
  if (!import.meta.client || !triggerEl.value)
    return
  const rect = triggerEl.value.getBoundingClientRect()
  openBelow.value = rect.top < 220
}

function toggle() {
  if (!isOpen.value)
    updatePlacement()
  isOpen.value = !isOpen.value
}

function close() {
  isOpen.value = false
}

function onDocumentClick(event: MouseEvent) {
  if (!isOpen.value || !rootEl.value)
    return
  if (!rootEl.value.contains(event.target as Node)) {
    close()
  }
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && isOpen.value) {
    event.stopPropagation()
    close()
    triggerEl.value?.focus()
  }
}

function onFocusOut(event: FocusEvent) {
  if (!isOpen.value || !rootEl.value)
    return
  const nextTarget = event.relatedTarget as Node | null
  if (nextTarget && !rootEl.value.contains(nextTarget)) {
    close()
  }
}

watch(isOpen, (open) => {
  if (!open || !import.meta.client)
    return
  document.addEventListener('click', onDocumentClick)
  document.addEventListener('keydown', onKeydown)
  onWatcherCleanup(() => {
    document.removeEventListener('click', onDocumentClick)
    document.removeEventListener('keydown', onKeydown)
  })
})
</script>

<template>
  <span
    ref="rootEl"
    class="ui-popover"
    :class="{ 'ui-popover--open': isOpen }"
    @focusout="onFocusOut"
  >
    <button
      ref="triggerEl"
      type="button"
      class="ui-popover__trigger"
      :aria-label="props.label"
      :aria-expanded="isOpen"
      :aria-controls="panelId"
      @click.stop="toggle"
    >
      <slot name="trigger" />
    </button>

    <div
      v-if="isOpen"
      :id="panelId"
      class="ui-popover__content"
      :class="[
        `ui-popover__content--${align}`,
        { 'ui-popover__content--below': openBelow },
      ]"
      role="dialog"
      :aria-label="props.label"
    >
      <slot />
    </div>
  </span>
</template>

<style lang="scss" scoped>
.ui-popover {
  position: relative;
  display: inline-flex;
  align-items: center;

  &--open {
    z-index: var(--z-popover);
  }

  &__trigger {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 26px;
    padding: 0;
    color: var(--color-text-muted);
    background: transparent;
    border: 1px solid transparent;
    border-radius: var(--radius-xs);
    transition:
      color var(--transition-fast),
      background-color var(--transition-fast),
      border-color var(--transition-fast);

    @include focus-ring;

    &:hover,
    &[aria-expanded='true'] {
      color: var(--color-text-primary);
      background: var(--color-bg-inset);
      border-color: var(--color-border-default);
    }
  }

  &__content {
    position: absolute;
    bottom: calc(100% + var(--space-xs));
    z-index: var(--z-popover);
    width: min(260px, calc(100vw - var(--space-xl)));
    padding: var(--space-xs) var(--space-sm);
    font-size: var(--text-xs);
    line-height: 1.45;
    color: var(--color-text-secondary);
    background: var(--color-bg-canvas);
    border: 1px solid var(--color-border-strong);
    border-top: 2px solid var(--color-weapon);
    border-radius: var(--radius-sm);
    box-shadow: var(--shadow-popover);

    &--below {
      bottom: auto;
      top: calc(100% + var(--space-xs));
    }

    &--right {
      right: 0;
    }

    &--left {
      left: 0;
    }
  }
}
</style>
