<script setup lang="ts">
import type { NuxtError } from '#app'
import { Home, RefreshCw } from '@lucide/vue'

const props = defineProps<{
  error: NuxtError
}>()

const TITLE_BY_STATUS: Record<number, string> = {
  400: 'Некорректный запрос',
  403: 'Доступ ограничен',
  404: 'Страница не найдена',
  408: 'Превышено время ожидания',
  429: 'Слишком много запросов',
  500: 'Внутренняя ошибка',
  502: 'Сервер недоступен',
  503: 'Сервис перегружен',
  504: 'Таймаут шлюза',
}

const statusCode = computed(() => {
  const code = Number(props.error?.statusCode)
  return Number.isInteger(code) && code >= 400 && code <= 599
    ? code
    : 500
})

const title = computed(() => TITLE_BY_STATUS[statusCode.value] ?? 'Произошла ошибка')

function goHome() {
  void clearError({ redirect: '/' })
}

function retryCurrent() {
  void clearError()
}

useHead(() => ({
  title: `${statusCode.value} - ${title.value} - LOCK+`,
}))
</script>

<template>
  <NuxtLayout name="fullbleed">
    <ErrorRiftStage
      :status-code="statusCode"
      :title="title"
    >
      <template #actions>
        <UiButton variant="primary" size="md" @click="goHome">
          <Home :size="15" :stroke-width="2.1" aria-hidden="true" />
          <span>На главную</span>
        </UiButton>

        <UiButton
          v-if="statusCode !== 404 && statusCode !== 400"
          variant="secondary"
          size="md"
          @click="retryCurrent"
        >
          <RefreshCw :size="15" :stroke-width="2.1" aria-hidden="true" />
          <span>Повторить</span>
        </UiButton>
      </template>
    </ErrorRiftStage>
  </NuxtLayout>
</template>
