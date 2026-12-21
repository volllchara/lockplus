import { fetchDeadlockCatalog, fetchRecentStandardMatches } from '~~/server/utils/deadlock-client'
import { resolveBadgeInfo } from '~~/shared/analyzer/ranks'

export default defineCachedEventHandler(
  async () => {
    const [matches, catalog] = await Promise.all([
      fetchRecentStandardMatches(),
      fetchDeadlockCatalog().catch(() => null),
    ])

    return matches.map(m => ({
      ...m,
      rank: m.averageBadge
        ? resolveBadgeInfo(m.averageBadge, catalog?.ranks)
        : null,
    }))
  },
  {
    maxAge: 180, // 3 minutes
    swr: true,
    name: 'deadlock-recent-matches',
  },
)
