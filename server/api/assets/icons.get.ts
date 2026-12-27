import { fetchDeadlockIcons } from '~~/server/utils/deadlock/catalog'

export default defineCachedEventHandler(
  async () => {
    return await fetchDeadlockIcons()
  },
  {
    maxAge: 60 * 60 * 6, // 6 hours
    swr: true,
    name: 'deadlock-icons',
  },
)
