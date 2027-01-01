<script setup lang="ts">
const { t } = useI18n()
</script>

<template>
  <div class="fullbleed-shell">
    <a class="skip-link" href="#main-content">{{ t('app.skipToContent') }}</a>
    <main id="main-content" class="fullbleed-shell__main" tabindex="-1">
      <slot />
    </main>
  </div>
</template>

<style lang="scss" scoped>
.fullbleed-shell {
  min-height: 100dvh;
  display: flex;
  flex-direction: column;

  &__main {
    flex: 1;
    display: flex;
    flex-direction: column;

    &:focus {
      outline: none;
    }
  }
}
</style>
