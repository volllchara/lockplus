<script setup lang="ts">
const props = withDefaults(
  defineProps<{
    label: string
    align?: 'left' | 'right'
    size?: 'sm' | 'md'
    triggerVariant?: 'icon' | 'auto'
    wide?: boolean
  }>(),
  {
    align: 'right',
    size: 'md',
    triggerVariant: 'icon',
    wide: false,
  },
)

const isOpen = ref(false)
const rootEl = ref<HTMLElement | null>(null)
const triggerEl = ref<HTMLButtonElement | null>(null)
const contentEl = ref<HTMLElement | null>(null)
const panelStyle = ref<Record<string, string>>({})
const panelId = useId()

function updatePlacement() {
  if (!import.meta.client || !triggerEl.value)
    return
  const rect = triggerEl.value.getBoundingClientRect()
  const margin = 12
  const gap = 8
  const desiredWidth = props.wide
    ? 320
    : 260
  const width = Math.min(desiredWidth, window.innerWidth - margin * 2)
  const rawLeft = props.align === 'right'
    ? rect.right - width
    : rect.left
  const left = Math.max(margin, Math.min(rawLeft, window.innerWidth - width - margin))
  const openBelow = rect.top < 220

  panelStyle.value = openBelow
    ? {
        top: `${Math.round(rect.bottom + gap)}px`,
        left: `${Math.round(left)}px`,
        width: `${Math.round(width)}px`,
      }
    : {
        bottom: `${Math.round(window.innerHeight - rect.top + gap)}px`,
        left: `${Math.round(left)}px`,
        width: `${Math.round(width)}px`,
      }
}

function toggle() {
  if (isOpen.value) {
    close()
    return
  }
  updatePlacement()
  isOpen.value = true
  nextTick(() => {
    contentEl.value?.focus()
  })
}

function close(restoreFocus = false) {
  isOpen.value = false
  if (restoreFocus) {
    nextTick(() => triggerEl.value?.focus())
  }
}

function isInsidePopover(node: Node | null): boolean {
  if (!node)
    return false
  return Boolean(rootEl.value?.contains(node) || contentEl.value?.contains(node))
}

function onDocumentClick(event: MouseEvent) {
  if (!isOpen.value)
    return
  if (!isInsidePopover(event.target as Node | null))
    close(false)
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && isOpen.value) {
    event.stopPropagation()
    close(true)
  }
}

function onFocusOut(event: FocusEvent) {
  if (!isOpen.value)
    return
  const nextTarget = event.relatedTarget as Node | null
  if (nextTarget && !isInsidePopover(nextTarget))
    close(false)
}

function onViewportChange() {
  if (isOpen.value)
    updatePlacement()
}

watch(isOpen, (open) => {
  if (!open || !import.meta.client)
    return
  document.addEventListener('click', onDocumentClick)
  document.addEventListener('keydown', onKeydown)
  window.addEventListener('resize', onViewportChange)
  window.addEventListener('scroll', onViewportChange, true)
  onWatcherCleanup(() => {
    document.removeEventListener('click', onDocumentClick)
    document.removeEventListener('keydown', onKeydown)
    window.removeEventListener('resize', onViewportChange)
    window.removeEventListener('scroll', onViewportChange, true)
  })
})
</script>

<template>
  <div
    ref="rootEl"
    class="ui-popover"
    :class="{ 'ui-popover--open': isOpen }"
    @focusout="onFocusOut"
  >
    <button
      ref="triggerEl"
      type="button"
      class="ui-popover__trigger"
      :class="[
        props.triggerVariant === 'auto'
          ? 'ui-popover__trigger--auto'
          : `ui-popover__trigger--${props.size}`,
      ]"
      :aria-label="props.label"
      aria-haspopup="dialog"
      :aria-expanded="isOpen"
      :aria-controls="isOpen ? panelId : undefined"
      @click="toggle"
    >
      <slot name="trigger" />
    </button>

    <Teleport to="body">
      <div
        v-if="isOpen"
        :id="panelId"
        ref="contentEl"
        class="ui-popover__content"
        :style="panelStyle"
        role="dialog"
        tabindex="-1"
        :aria-label="props.label"
        @focusout="onFocusOut"
      >
        <slot />
      </div>
    </Teleport>
  </div>
</template>

<style lang="scss" scoped>
.ui-popover {
  position: relative;
  display: inline-flex;
  align-items: center;

  &__trigger {
    display: inline-flex;
    align-items: center;
    justify-content: center;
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

    &--md {
      width: 26px;
      height: 26px;
    }

    &--sm {
      width: 24px;
      height: 24px;
    }

    &--auto {
      width: auto;
      height: auto;
      border-radius: var(--radius-xs);
    }

    &:hover,
    &[aria-expanded='true'] {
      color: var(--color-text-primary);
      background: var(--color-bg-inset);
      border-color: var(--color-border-default);
    }
  }

  &__content {
    position: fixed;
    z-index: var(--z-popover);
    max-height: calc(100dvh - 24px);
    overflow-y: auto;
    padding: var(--space-xs) var(--space-sm);
    font-size: var(--text-xs);
    line-height: 1.45;
    color: var(--color-text-secondary);
    background: var(--color-bg-canvas);
    border: 1px solid var(--color-border-strong);
    border-top: 2px solid var(--color-weapon);
    border-radius: var(--radius-sm);
    box-shadow: var(--shadow-popover);

    @include focus-ring;
  }
}
</style>
