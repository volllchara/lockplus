<script setup lang="ts">
import type { DeadlockSemanticIcons } from '~~/shared/types/deadlock'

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

const { src, markLocalFailed } = useSemanticIcon(() => props.name)

function handleError() {
  markLocalFailed()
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
    filter: drop-shadow(0 1px 0 var(--color-icon-drop-shadow)) contrast(1.15);
  }
}
</style>
