import type { DeadlockSemanticIcons } from '~~/shared/types/deadlock'
import { getLocalSemanticIcon } from '~~/shared/utils/local-assets'
import { fetchDeadlockIcons } from '~/services/deadlock/catalog'

const fallbackIcons = shallowRef<DeadlockSemanticIcons | null>(null)

async function loadFallbackIcons(): Promise<DeadlockSemanticIcons | null> {
  if (fallbackIcons.value)
    return fallbackIcons.value
  try {
    const data = await fetchDeadlockIcons()
    if (Object.values(data).some(Boolean)) {
      fallbackIcons.value = data
      return data
    }
    return null
  }
  catch {
    return null
  }
}

export function useSemanticIcon(name: MaybeRefOrGetter<keyof DeadlockSemanticIcons>) {
  const localFailed = ref(false)
  const localSrc = computed(() => (localFailed.value
    ? null
    : getLocalSemanticIcon(toValue(name))))

  watch(() => toValue(name), () => {
    localFailed.value = false
  })

  watchEffect(() => {
    if (!localSrc.value && !fallbackIcons.value)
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
    if (!fallbackIcons.value)
      void loadFallbackIcons()
  }

  return {
    src,
    maskStyle,
    markLocalFailed,
  }
}
