<script setup lang="ts">
import type { DeadlockSemanticIcons } from '~~/shared/types/deadlock'

const props = withDefaults(
  defineProps<{
    name: keyof DeadlockSemanticIcons
    size?: number
  }>(),
  {
    size: 16,
  },
)

const { data: icons } = useAsyncData('deadlock-icons', () =>
  $fetch<DeadlockSemanticIcons>('/api/assets/icons'),
)

const src = computed(() => icons.value?.[props.name] ?? '')
</script>

<template>
  <img
    v-if="src"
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
