import { fetchDeadlockCatalog } from '~~/server/utils/deadlock-client'

export default defineCachedEventHandler(
  async () => {
    return await fetchDeadlockCatalog()
  },
  {
    maxAge: 60 * 60 * 6, // 6 hours
    swr: true,
    name: 'deadlock-catalog',
  },
)
