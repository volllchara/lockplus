import type { DeadlockSemanticIcons } from '~~/shared/types/deadlock'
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
