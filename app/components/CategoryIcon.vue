<script setup lang="ts">
import { DEADLOCK_ICONS, type DeadlockSemanticIcons } from '~~/shared/types/deadlock'

const props = withDefaults(
  defineProps<{
    name: keyof DeadlockSemanticIcons
    size?: number
  }>(),
  {
    size: 16,
  },
)

const src = computed(() => DEADLOCK_ICONS[props.name])
</script>

<template>
  <img
    class="category-icon"
    :src="src"
    :width="size"
    :height="size"
    alt=""
    aria-hidden="true"
    loading="lazy"
    decoding="async"
  >
</template>

<style lang="scss" scoped>
.category-icon {
  display: inline-block;
  flex-shrink: 0;
  object-fit: contain;
}
</style>
