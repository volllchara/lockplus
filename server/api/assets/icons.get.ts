import { fetchDeadlockIcons } from '~~/server/utils/deadlock-client'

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
