<script setup lang="ts">
import { Home, RefreshCw } from '@lucide/vue'
import { extractApiError } from '~/utils/formatters'

function handleBoundaryReset(clearBoundaryError: () => void) {
  clearBoundaryError()
}

async function handleGoHome(clearBoundaryError: () => void) {
  await navigateTo('/')
  clearBoundaryError()
}
</script>

<template>
  <NuxtLoadingIndicator color="var(--color-border-brass)" :height="3" />
  <NuxtLayout>
    <NuxtErrorBoundary>
      <NuxtPage />

      <template #error="{ error, clearError: clearBoundaryError }">
        <div class="container app-boundary">
          <UiState
            kind="error"
            heading-tag="h1"
            title="Внутренний сбой интерфейса"
            :description="extractApiError(error, 'Непредвиденная ошибка при отрисовке страницы. Попробуйте обновить экран или вернуться на главную.')"
          >
            <template #actions>
              <UiButton variant="primary" size="sm" @click="handleGoHome(clearBoundaryError)">
                <Home :size="14" :stroke-width="2" aria-hidden="true" />
                На главную
              </UiButton>
              <UiButton variant="secondary" size="sm" @click="handleBoundaryReset(clearBoundaryError)">
                <RefreshCw :size="14" :stroke-width="2" aria-hidden="true" />
                Повторить
              </UiButton>
            </template>
          </UiState>
        </div>
      </template>
    </NuxtErrorBoundary>
  </NuxtLayout>
</template>

<style lang="scss" scoped>
.app-boundary {
  padding-block: var(--space-xl);
}
</style>
