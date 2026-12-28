<script setup lang="ts">
import { getLocalSemanticIcon } from '~~/shared/utils/local-assets'
import { formatTeamName } from '~/utils/formatters'

const props = withDefaults(
  defineProps<{
    team: 0 | 1
    size?: 'xs' | 'sm' | 'md'
    decorative?: boolean
  }>(),
  {
    size: 'sm',
    decorative: false,
  },
)

const { fallbackIcons, loadFallbackIcons } = useSemanticIconsFallback()

const iconKey = computed<'teamAmber' | 'teamSapphire'>(() =>
  props.team === 0
    ? 'teamAmber'
    : 'teamSapphire',
)
const localSrc = computed(() => getLocalSemanticIcon(iconKey.value))
const label = computed(() => formatTeamName(props.team))

watchEffect(() => {
  if (import.meta.client && !localSrc.value && !fallbackIcons.value) {
    void loadFallbackIcons()
  }
})

const src = computed(() => localSrc.value || fallbackIcons.value?.[iconKey.value] || '')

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
    class="team-logo"
    :class="[
      `team-logo--${size}`,
      team === 0 ? 'team-logo--amber' : 'team-logo--sapphire',
    ]"
    :title="decorative ? undefined : label"
    :aria-hidden="decorative ? 'true' : undefined"
  >
    <span
      v-if="src"
      class="team-logo__mark"
      :style="maskStyle"
      aria-hidden="true"
    />
    <span
      v-if="!decorative || !src"
      :class="src ? 'sr-only' : 'team-logo__fallback'"
    >
      {{ label }}
    </span>
  </span>
</template>

<style lang="scss" scoped>
.team-logo {
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
  line-height: 1;

  &__mark {
    display: block;
    height: var(--team-logo-height, 28px);
    aspect-ratio: 2735 / 870;
    background-color: currentcolor;
    mask-repeat: no-repeat;
    mask-position: left center;
    mask-size: contain;
    filter: drop-shadow(1px 1px 0 var(--color-border-ink));
  }

  &__fallback {
    font-family: var(--font-display);
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  &--amber {
    color: var(--color-team-amber-text);
  }

  &--sapphire {
    color: var(--color-team-sapphire-text);

    .team-logo__mark {
      aspect-ratio: 2387 / 692;
      mask-size: 114.58% 125.72%;
      mask-position: 52.87% 50%;
    }
  }

  &--xs {
    --team-logo-height: 24px;
  }

  &--sm {
    --team-logo-height: 28px;
  }

  &--md {
    --team-logo-height: 38px;
  }
}
</style>
