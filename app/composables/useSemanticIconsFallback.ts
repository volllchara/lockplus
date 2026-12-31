import type { DeadlockSemanticIcons } from '~~/shared/types/deadlock'
import { getLocalSemanticIcon } from '~~/shared/utils/local-assets'
import { fetchDeadlockIcons } from '~/services/deadlock/catalog'

let inFlightRequest: Promise<DeadlockSemanticIcons | null> | null = null

export function useSemanticIconsFallback() {
  const fallbackIcons = useState<DeadlockSemanticIcons | null>(
    'deadlock-icons-fallback',
    () => null,
  )

  async function loadFallbackIcons(): Promise<DeadlockSemanticIcons | null> {
    if (!import.meta.client)
      return null
    if (fallbackIcons.value)
      return fallbackIcons.value
    if (!inFlightRequest) {
      inFlightRequest = fetchDeadlockIcons()
        .then((data) => {
          fallbackIcons.value = data
          return data
        })
        .catch(() => null)
        .finally(() => {
          inFlightRequest = null
        })
    }
    return await inFlightRequest
  }

  return {
    fallbackIcons,
    loadFallbackIcons,
  }
}

export function useSemanticIcon(name: MaybeRefOrGetter<keyof DeadlockSemanticIcons>) {
  const { fallbackIcons, loadFallbackIcons } = useSemanticIconsFallback()
  const localFailed = ref(false)
  const localSrc = computed(() => (localFailed.value
    ? null
    : getLocalSemanticIcon(toValue(name))))

  watch(() => toValue(name), () => {
    localFailed.value = false
  })

  watchEffect(() => {
    if (import.meta.client && !localSrc.value && !fallbackIcons.value)
      void loadFallbackIcons()
  })

  const src = computed(() => localSrc.value ?? fallbackIcons.value?.[toValue(name)] ?? null)

  const maskStyle = computed(() => {
    if (!src.value)
      return undefined
    const maskUrl = `url("${src.value}")`
    return {
      maskImage: maskUrl,
      webkitMaskImage: maskUrl,
    }
  })

  function markLocalFailed() {
    localFailed.value = true
    if (import.meta.client && !fallbackIcons.value)
      void loadFallbackIcons()
  }

  return {
    src,
    maskStyle,
    markLocalFailed,
  }
}
