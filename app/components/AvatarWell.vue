<script setup lang="ts">
const props = withDefaults(
  defineProps<{
    src?: string | null
    fallback?: string
    kind?: 'hero' | 'player'
    size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl'
    elevated?: boolean
    loading?: 'lazy' | 'eager'
  }>(),
  {
    src: null,
    fallback: '?',
    kind: 'hero',
    size: 'sm',
    elevated: false,
    loading: 'lazy',
  },
)

const DIMENSIONS: Record<'hero' | 'player', Record<'xs' | 'sm' | 'md' | 'lg' | 'xl', [number, number]>> = {
  hero: {
    xs: [22, 26],
    sm: [28, 34],
    md: [34, 42],
    lg: [44, 54],
    xl: [84, 106],
  },
  player: {
    xs: [18, 18],
    sm: [28, 28],
    md: [32, 32],
    lg: [40, 40],
    xl: [72, 72],
  },
}

const dims = computed(() => DIMENSIONS[props.kind][props.size])
const fallbackChar = computed(() => props.fallback?.trim().slice(0, 1).toUpperCase() || '?')
</script>

<template>
  <span
    class="avatar-well"
    :class="[
      `avatar-well--${kind}`,
      `avatar-well--${size}`,
      { 'avatar-well--elevated': elevated },
    ]"
    aria-hidden="true"
  >
    <img
      v-if="src"
      class="avatar-well__img"
      :src="src"
      alt=""
      :width="dims[0]"
      :height="dims[1]"
      :loading="loading"
      decoding="async"
    >
    <span v-else class="avatar-well__fallback">{{ fallbackChar }}</span>
  </span>
</template>

<style lang="scss" scoped>
.avatar-well {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  overflow: hidden;
  background: var(--color-art-well);
  border: 1px solid var(--color-border-ink);
  border-radius: var(--radius-xs);

  &--elevated {
    border: var(--border-ink);
    box-shadow: var(--shadow-ink-xs);
  }

  &__img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  &--hero .avatar-well__img {
    object-position: center 12%;
  }

  &__fallback {
    font-family: var(--font-sans);
    font-weight: 700;
    line-height: 1;
    color: var(--color-text-muted);
  }

  // Hero portrait sizes
  &--hero.avatar-well--xs {
    width: 22px;
    height: 26px;

    .avatar-well__fallback {
      font-size: var(--text-2xs);
    }
  }

  &--hero.avatar-well--sm {
    width: 28px;
    height: 34px;

    .avatar-well__fallback {
      font-size: var(--text-2xs);
    }
  }

  &--hero.avatar-well--md {
    width: 34px;
    height: 42px;

    .avatar-well__fallback {
      font-size: var(--text-xs);
    }
  }

  &--hero.avatar-well--lg {
    width: 44px;
    height: 54px;

    .avatar-well__fallback {
      font-size: var(--text-sm);
    }
  }

  &--hero.avatar-well--xl {
    width: 84px;
    height: 106px;

    .avatar-well__fallback {
      font-size: var(--text-lg);
    }
  }

  // Player avatar sizes
  &--player.avatar-well--xs {
    width: 18px;
    height: 18px;

    .avatar-well__fallback {
      font-size: var(--text-2xs);
    }
  }

  &--player.avatar-well--sm {
    width: 28px;
    height: 28px;

    .avatar-well__fallback {
      font-size: var(--text-2xs);
    }
  }

  &--player.avatar-well--md {
    width: 32px;
    height: 32px;

    .avatar-well__fallback {
      font-size: var(--text-xs);
    }
  }

  &--player.avatar-well--lg {
    width: 40px;
    height: 40px;

    .avatar-well__fallback {
      font-size: var(--text-xs);
    }
  }

  &--player.avatar-well--xl {
    width: 72px;
    height: 72px;

    .avatar-well__fallback {
      font-size: var(--text-xl);
    }
  }
}
</style>
