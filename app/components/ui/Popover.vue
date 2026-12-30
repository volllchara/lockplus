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
const placement = ref<'below' | 'above'>('below')
const rootEl = ref<HTMLElement | null>(null)
const triggerEl = ref<HTMLButtonElement | null>(null)
const contentEl = ref<HTMLElement | null>(null)
const scrollEl = ref<HTMLElement | null>(null)
const panelStyle = ref<Record<string, string>>({})
const panelId = useId()

const FOCUSABLE_SELECTOR = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'

function updatePlacement() {
  if (!import.meta.client || !triggerEl.value)
    return
  const rect = triggerEl.value.getBoundingClientRect()
  const margin = 12
  const gap = 10
  const desiredWidth = props.wide
    ? 320
    : 264
  const width = Math.min(desiredWidth, window.innerWidth - margin * 2)
  const rawLeft = props.align === 'right'
    ? rect.right - width
    : rect.left
  const left = Math.max(margin, Math.min(rawLeft, window.innerWidth - width - margin))

  const spaceBelow = window.innerHeight - rect.bottom - margin - gap
  const spaceAbove = rect.top - margin - gap
  const openBelow = spaceBelow >= 240 || spaceBelow >= spaceAbove
  const availableSpace = openBelow ? spaceBelow : spaceAbove
  const maxHeight = Math.max(140, Math.floor(availableSpace))
  const triggerCenter = rect.left + rect.width / 2
  const tailOffset = Math.max(16, Math.min(width - 16, Math.round(triggerCenter - left)))

  placement.value = openBelow ? 'below' : 'above'

  panelStyle.value = openBelow
    ? {
        'top': `${Math.round(rect.bottom + gap)}px`,
        'left': `${Math.round(left)}px`,
        'width': `${Math.round(width)}px`,
        'maxHeight': `${maxHeight}px`,
        '--popover-tail-x': `${tailOffset}px`,
      }
    : {
        'bottom': `${Math.round(window.innerHeight - rect.top + gap)}px`,
        'left': `${Math.round(left)}px`,
        'width': `${Math.round(width)}px`,
        'maxHeight': `${maxHeight}px`,
        '--popover-tail-x': `${tailOffset}px`,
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
    scrollEl.value?.focus()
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
  if (!isOpen.value)
    return

  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    close(true)
    return
  }

  if (event.key === 'Tab') {
    const focusables = contentEl.value
      ? Array.from(contentEl.value.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
      : []
    if (focusables.length === 0) {
      event.preventDefault()
      close(true)
      return
    }
    const active = document.activeElement as HTMLElement | null
    const first = focusables[0]!
    const last = focusables.at(-1)!
    if (event.shiftKey && (active === first || active === scrollEl.value || active === contentEl.value)) {
      event.preventDefault()
      close(true)
    }
    else if (!event.shiftKey && active === last) {
      event.preventDefault()
      close(true)
    }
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
        :class="`ui-popover__content--${placement}`"
        :style="panelStyle"
        role="dialog"
        :aria-label="props.label"
        @focusout="onFocusOut"
      >
        <div ref="scrollEl" class="ui-popover__scroll" tabindex="-1">
          <slot />
        </div>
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
    border: 1.5px solid transparent;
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
      background: var(--color-bg-elevated);
      border-color: var(--color-border-ink);
    }
  }

  &__content {
    position: fixed;
    z-index: var(--z-popover);
    display: flex;
    flex-direction: column;
    font-size: var(--text-xs);
    line-height: 1.45;
    color: var(--color-text-secondary);
    background: var(--color-bg-surface);
    border: var(--border-ink);
    border-top: 3px solid var(--color-border-brass);
    border-radius: var(--radius-sm);
    box-shadow: var(--shadow-popover);

    @include focus-ring;

    &::before {
      content: '';
      position: absolute;
      left: calc(var(--popover-tail-x, 24px) - 5px);
      width: 10px;
      height: 10px;
      background: var(--color-bg-surface);
      border-left: var(--border-ink);
      border-top: var(--border-ink);
      pointer-events: none;
    }

    &--below::before {
      top: -6px;
      border-left: 2px solid var(--color-border-brass);
      border-top: 2px solid var(--color-border-brass);
      transform: rotate(45deg);
    }

    &--above::before {
      bottom: -6px;
      transform: rotate(225deg);
    }
  }

  &__scroll {
    overflow-y: auto;
    padding: var(--space-sm);

    @include focus-ring;
  }
}
</style>
