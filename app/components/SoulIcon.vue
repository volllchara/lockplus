<script setup lang="ts">
withDefaults(
  defineProps<{
    size?: number
  }>(),
  {
    size: 14,
  },
)
</script>

<template>
  <svg
    class="soul-icon"
    :width="size"
    :height="size"
    viewBox="0 0 16 16"
    fill="none"
    aria-hidden="true"
  >
    <path
      d="M8 1.2L13.4 6.2L11.6 13.8L8 15L4.4 13.8L2.6 6.2L8 1.2Z"
      fill="currentColor"
      fill-opacity="0.22"
      stroke="currentColor"
      stroke-width="1.3"
      stroke-linejoin="round"
    />
    <circle cx="8" cy="7.6" r="2.2" fill="currentColor" />
  </svg>
</template>

<style lang="scss" scoped>
.soul-icon {
  display: inline-block;
  flex-shrink: 0;
  color: var(--color-soul);
}
</style>
