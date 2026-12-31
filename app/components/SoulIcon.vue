<script setup lang="ts">
withDefaults(
  defineProps<{
    size?: number
  }>(),
  {
    size: 14,
  },
)

const { src, maskStyle } = useSemanticIcon('soul')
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
