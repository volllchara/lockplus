<template>
  <div class="print-shell">
    <main id="main-content" class="print-main" tabindex="-1">
      <slot />
    </main>
  </div>
</template>

<style lang="scss" scoped>
.print-shell {
  min-height: 100dvh;
  background: var(--color-bg-canvas);
  padding: var(--space-lg) var(--space-md) var(--space-2xl);
}

.print-main {
  max-width: 920px;
  margin-inline: auto;

  &:focus {
    outline: none;
  }
}

@media print {
  .print-shell {
    min-height: auto;
    padding: 0;
    background: var(--color-bg-canvas);
  }

  .print-main {
    max-width: none;
  }
}
</style>
