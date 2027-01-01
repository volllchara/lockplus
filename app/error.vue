<script setup lang="ts">
import type { NuxtError } from '#app'
import { Home, RefreshCw } from '@lucide/vue'

const props = defineProps<{
  error: NuxtError
}>()

const { t, te } = useI18n()

const statusCode = computed(() => {
  const code = Number(props.error?.statusCode)
  return Number.isInteger(code) && code >= 400 && code <= 599
    ? code
    : 500
})

const title = computed(() => {
  const key = `http.${statusCode.value}`
  return te(key)
    ? t(key)
    : t('http.fallback')
})

const description = computed(() => {
  const key = `http.desc.${statusCode.value}`
  return te(key)
    ? t(key)
    : t('http.desc.fallback')
})

function goHome() {
  void clearError({ redirect: '/' })
}

function retryCurrent() {
  void clearError()
}

useHead(() => ({
  title: `${statusCode.value} - ${title.value} - ${t('app.brand')}`,
}))
</script>

<template>
  <NuxtLayout name="default">
    <ErrorStage
      :status-code="statusCode"
      :title="title"
      :description="description"
    >
      <template #actions>
        <UiButton variant="primary" size="md" @click="goHome">
          <Home :size="15" :stroke-width="2.1" aria-hidden="true" />
          <span>{{ t('actions.goHome') }}</span>
        </UiButton>

        <UiButton
          v-if="statusCode !== 404 && statusCode !== 400"
          variant="secondary"
          size="md"
          @click="retryCurrent"
        >
          <RefreshCw :size="15" :stroke-width="2.1" aria-hidden="true" />
          <span>{{ t('actions.retry') }}</span>
        </UiButton>
      </template>
    </ErrorStage>
  </NuxtLayout>
</template>
