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
    <span v-if="item.shopImage || item.image" class="item-chip__well">
      <img
        class="item-chip__img"
        :src="item.shopImage || item.image"
        alt=""
        aria-hidden="true"
        width="20"
        height="20"
        loading="lazy"
        decoding="async"
      >
    </span>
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
  min-height: 28px;
  padding: var(--space-3xs) var(--space-xs) var(--space-3xs) var(--space-3xs);
  font-size: var(--text-xs);
  background: var(--color-bg-elevated);
  border: var(--border-ink-thin);
  border-left-width: 3px;
  border-radius: var(--radius-xs);
  box-shadow: var(--shadow-ink-xs);

  @include category-accent(border-left-color);

  &__well {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    background: var(--color-art-well);
    border: 1px solid var(--color-border-ink);
    border-radius: var(--radius-xs);
    overflow: hidden;
    flex-shrink: 0;
  }

  &__img {
    width: 20px;
    height: 20px;
    object-fit: cover;
    flex-shrink: 0;
  }

  &__name {
    font-weight: 600;
    color: var(--color-text-primary);
  }

  &__cost {
    display: inline-flex;
    align-items: center;
    gap: var(--space-3xs);

    @include tabular-nums;

    font-size: var(--text-2xs);
    font-weight: 600;
    color: var(--color-soul-text);
  }
}
</style>
