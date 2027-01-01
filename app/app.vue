<script setup lang="ts">
import { Home, RefreshCw } from '@lucide/vue'
import { extractApiError } from '~/utils/formatters'

const { t } = useI18n()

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
            :title="t('http.boundaryTitle')"
            :description="extractApiError(error, t('http.boundaryDesc'))"
          >
            <template #actions>
              <UiButton variant="primary" size="sm" @click="handleGoHome(clearBoundaryError)">
                <Home :size="14" :stroke-width="2" aria-hidden="true" />
                {{ t('actions.goHome') }}
              </UiButton>
              <UiButton variant="secondary" size="sm" @click="handleBoundaryReset(clearBoundaryError)">
                <RefreshCw :size="14" :stroke-width="2" aria-hidden="true" />
                {{ t('actions.retry') }}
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
