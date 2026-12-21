<script setup lang="ts">
import type { CatalogItem } from '~~/shared/types/deadlock'
import { formatSoulsExact } from '~/utils/formatters'

withDefaults(
  defineProps<{
    item: Pick<CatalogItem, 'id' | 'name' | 'slotType' | 'cost' | 'shopImage' | 'image' | 'summary'>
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
      :alt="item.name"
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
  gap: 6px;
  min-height: 26px;
  padding: 2px 8px 2px 4px;
  font-size: var(--text-xs);
  background: var(--color-bg-inset);
  border: 1px solid var(--color-border-subtle);
  border-left-width: 2px;
  border-radius: var(--radius-xs);

  &--weapon {
    border-left-color: var(--color-weapon);
  }

  &--vitality {
    border-left-color: var(--color-vitality);
  }

  &--spirit {
    border-left-color: var(--color-spirit);
  }

  &__img {
    width: 20px;
    height: 20px;
    border-radius: 2px;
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
    gap: 2px;

    @include tabular-nums;

    font-size: var(--text-2xs);
    color: var(--color-soul);
  }
}
</style>
