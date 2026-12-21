<script setup lang="ts">
useHead({
  title: 'LOCK+ - Анализ матчей Deadlock',
})
</script>

<template>
  <div class="container home">
    <section class="hero" aria-labelledby="hero-heading">
      <h1 id="hero-heading" class="hero__title">
        Анализ матчей Deadlock
      </h1>
      <p class="hero__lead">
        Введите ID матча и выберите игрока - разберём билд, экономику, пороги инвестов и профиль угроз.
      </p>

      <UiPanel class="hero__panel" as="div" padding="md">
        <MatchSearchForm />
      </UiPanel>
    </section>
  </div>
</template>

<style lang="scss" scoped>
.home {
  display: grid;
  place-items: center;
  min-height: calc(100dvh - 180px);
}

.hero {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  width: 100%;
  max-width: 560px;

  &__title {
    font-family: var(--font-poster);
    font-size: var(--text-hero);
    line-height: 1.08;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--color-text-primary);
  }

  &__lead {
    margin-top: var(--space-sm);
    max-width: 46ch;
    font-size: var(--text-sm);
    color: var(--color-text-secondary);
  }

  &__panel {
    width: 100%;
    margin-top: var(--space-lg);
    text-align: left;
  }
}
</style>
