<script setup lang="ts">
import type { DeadlockSemanticIcons } from '~~/shared/types/deadlock'
import { getLocalSemanticIcon } from '~~/shared/utils/local-assets'

const props = withDefaults(
  defineProps<{
    name: keyof DeadlockSemanticIcons
    size?: number
  }>(),
  {
    size: 16,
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
    :class="`category-icon--${name}`"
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
    filter: brightness(1.55) saturate(1.25);
  }
}
</style>
