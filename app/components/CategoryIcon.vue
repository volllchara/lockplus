<script setup lang="ts">
import type { DeadlockSemanticIcons } from '~~/shared/types/deadlock'
import { getLocalSemanticIcon } from '~~/shared/utils/local-assets'

const props = withDefaults(
  defineProps<{
    name: keyof DeadlockSemanticIcons
    size?: number
    onHood?: boolean
  }>(),
  {
    size: 16,
    onHood: false,
  },
)

const { fallbackIcons, loadFallbackIcons } = useSemanticIconsFallback()
const localFailed = ref(false)

const localSrc = computed(() => getLocalSemanticIcon(props.name))
const useFallback = computed(() => !localSrc.value || localFailed.value)

watch(
  () => props.name,
  () => {
    localFailed.value = false
  },
)

watchEffect(() => {
  if (import.meta.client && useFallback.value && !fallbackIcons.value) {
    void loadFallbackIcons()
  }
})

const src = computed(() => {
  if (!useFallback.value) {
    return localSrc.value
  }
  return fallbackIcons.value?.[props.name] ?? ''
})

function handleError() {
  if (!localFailed.value) {
    localFailed.value = true
    if (import.meta.client) {
      void loadFallbackIcons()
    }
  }
}
</script>

<template>
  <img
    v-if="src"
    class="category-icon"
    :class="[`category-icon--${name}`, { 'category-icon--hood': onHood }]"
    :src="src"
    :width="size"
    :height="size"
    alt=""
    aria-hidden="true"
    loading="lazy"
    decoding="async"
    @error="handleError"
  >
</template>

<style lang="scss" scoped>
.category-icon {
  display: inline-block;
  flex-shrink: 0;
  object-fit: contain;

  &--weapon,
  &--vitality,
  &--spirit {
    filter: brightness(1.45) saturate(1.2);
  }

  &--hood {
    filter: drop-shadow(0 1px 0 rgb(0 0 0 / 35%)) contrast(1.15);
  }
}

:global(html[data-theme='broadsheet']) .category-icon--weapon,
:global(html[data-theme='broadsheet']) .category-icon--vitality,
:global(html[data-theme='broadsheet']) .category-icon--spirit {
  filter: brightness(0.75) contrast(1.25) saturate(1.3);
}

:global(html[data-theme='broadsheet']) .category-icon--hood {
  filter: drop-shadow(0 1px 0 rgb(0 0 0 / 35%)) contrast(1.15);
}
</style>
