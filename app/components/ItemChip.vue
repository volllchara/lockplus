<script setup lang="ts">
import type { ItemSummary } from '~~/shared/types/deadlock'
import { formatSoulsExact } from '~/utils/formatters'

withDefaults(
  defineProps<{
    item: Pick<ItemSummary, 'id' | 'name' | 'slotType' | 'cost' | 'shopImage' | 'image' | 'summary'>
    showCost?: boolean
  }>(),
  {
    showCost: false,
  },
)
</script>

<template>
  <span
    class="item-chip"
    :class="`item-chip--${item.slotType}`"
    :title="item.summary ? `${item.name} - ${item.summary}` : `${item.name} (${formatSoulsExact(item.cost)})`"
  >
    <img
      v-if="item.shopImage || item.image"
      class="item-chip__img"
      :src="item.shopImage || item.image"
      alt=""
      aria-hidden="true"
      width="20"
      height="20"
      loading="lazy"
      decoding="async"
    >
    <span class="item-chip__name">{{ item.name }}</span>
    <span v-if="showCost" class="item-chip__cost">
      <SoulIcon :size="10" />
      {{ formatSoulsExact(item.cost) }}
    </span>
  </span>
</template>

<style lang="scss" scoped>
.item-chip {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2xs);
  min-height: 26px;
  padding: var(--space-3xs) var(--space-xs) var(--space-3xs) var(--space-2xs);
  font-size: var(--text-xs);
  background: var(--color-bg-inset);
  border: 1px solid var(--color-border-subtle);
  border-left-width: 2px;
  border-radius: var(--radius-xs);

  @include category-accent(border-left-color);

  &__img {
    width: 20px;
    height: 20px;
    border-radius: var(--radius-xs);
    object-fit: cover;
    flex-shrink: 0;
  }

  &__name {
    font-weight: 500;
    color: var(--color-text-primary);
  }

  &__cost {
    display: inline-flex;
    align-items: center;
    gap: var(--space-3xs);

    @include tabular-nums;

    font-size: var(--text-2xs);
    color: var(--color-soul);
  }
}
</style>
