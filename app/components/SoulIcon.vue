<script setup lang="ts">
import { getLocalSemanticIcon } from '~~/shared/utils/local-assets'

withDefaults(
  defineProps<{
    size?: number
  }>(),
  {
    size: 14,
  },
)

const { fallbackIcons, loadFallbackIcons } = useSemanticIconsFallback()
const localSrc = computed(() => getLocalSemanticIcon('soul'))

watchEffect(() => {
  if (import.meta.client && !localSrc.value && !fallbackIcons.value) {
    void loadFallbackIcons()
  }
})

const src = computed(() => localSrc.value || fallbackIcons.value?.soul || '')

const maskStyle = computed(() => {
  if (!src.value)
    return undefined
  const url = `url("${src.value}")`
  return {
    maskImage: url,
    webkitMaskImage: url,
  }
})
</script>

<template>
  <span
    v-if="src"
    class="soul-icon"
    :style="[
      { width: `${size}px`, height: `${size}px` },
      maskStyle,
    ]"
    aria-hidden="true"
  />
</template>

<style lang="scss" scoped>
.soul-icon {
  display: inline-block;
  flex-shrink: 0;
  background-color: var(--color-soul-text);
  mask-repeat: no-repeat;
  mask-position: center;
  mask-size: contain;
}
</style>
