import type { MatchOverviewInteractions } from '~~/shared/types/deadlock'
import { createError, getRouterParam } from 'h3'
import { BoundedTtlCache } from '~~/server/utils/cache'
import { fetchDeadlockCatalog } from '~~/server/utils/deadlock/catalog'
import { fetchNormalizedMatch } from '~~/server/utils/deadlock/match'
import { createLogger } from '~~/server/utils/logger'
import { buildMatchOverviewInteractions } from '~~/shared/analyzer/match-interactions'
import { isAbortError } from '~~/shared/utils/abort'

const REPLAY_CACHE_TTL_MS = 10 * 60 * 1000
const replayCache = new BoundedTtlCache<MatchOverviewInteractions>(24)
const log = createLogger('api:match:replay')

export default defineEventHandler(async (event): Promise<MatchOverviewInteractions> => {
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({ statusCode: 400, message: 'Не указан Match ID.' })
  }

  const cached = replayCache.get(id)
  if (cached)
    return cached

  const clientController = new AbortController()
  const onClose = () => {
    if (!event.node.res.writableEnded)
      clientController.abort()
  }
  event.node.req.on('close', onClose)

  try {
    const [match, catalog] = await Promise.all([
      fetchNormalizedMatch(id, clientController.signal),
      fetchDeadlockCatalog(),
    ])

    const replay = buildMatchOverviewInteractions({ match, catalog })
    replayCache.set(String(match.matchId), replay, REPLAY_CACHE_TTL_MS)
    if (String(match.matchId) !== id)
      replayCache.set(id, replay, REPLAY_CACHE_TTL_MS)

    return replay
  }
  catch (err: unknown) {
    if (isAbortError(err)) {
      log.debug('Match replay request aborted by client', { matchId: id })
      throw createError({ statusCode: 499, statusMessage: 'Client Closed Request' })
    }
    throw err
  }
  finally {
    event.node.req.off('close', onClose)
  }
})
