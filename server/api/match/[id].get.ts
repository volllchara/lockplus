import type { HeroRoleBenchmark, MatchOverviewSummary, MatchRosterResponse } from '~~/shared/types/deadlock'
import { createError, getRouterParam } from 'h3'
import { BoundedTtlCache } from '~~/server/utils/cache'
import { fetchHeroRoleBenchmarks } from '~~/server/utils/deadlock/analytics'
import { fetchDeadlockCatalog } from '~~/server/utils/deadlock/catalog'
import { fetchNormalizedMatch } from '~~/server/utils/deadlock/match'
import { projectMatchOverview, toHeroSummary } from '~~/server/utils/dto'
import { createLogger } from '~~/server/utils/logger'
import { buildMatchOverview } from '~~/shared/analyzer/match-overview'
import { buildRankFilterOptions, DEFAULT_FALLBACK_MIN_BADGE, resolveBadgeInfo } from '~~/shared/analyzer/ranks'
import { OVERVIEW_BENCHMARK_TIMEOUT_MS } from '~~/shared/constants/analysis-thresholds'
import { isAbortError } from '~~/shared/utils/abort'

import { createFallbackHero } from '~~/shared/utils/hero-fallback'

const OVERVIEW_CACHE_TTL_MS = 10 * 60 * 1000
const overviewCache = new BoundedTtlCache<MatchOverviewSummary>(32)
const log = createLogger('api:match')

async function fetchBenchmarksWithSoftBudget(params: {
  requestedMinBadge: number
  gameMode: number
  latestBigPatchTs?: number | null
  signal?: AbortSignal
}): Promise<Record<number, HeroRoleBenchmark> | null> {
  const { signal } = params
  let timer: ReturnType<typeof setTimeout> | null = null
  let settledByTimeout = false

  const timeoutPromise = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      settledByTimeout = true
      resolve(null)
    }, OVERVIEW_BENCHMARK_TIMEOUT_MS)
  })

  try {
    // Allow background warm-up to complete even if SSR hits soft timeout, unless client aborted
    const benchPromise = fetchHeroRoleBenchmarks(params).catch((err: unknown) => {
      if (isAbortError(err) && !settledByTimeout)
        throw err
      return null
    })
    return await Promise.race([benchPromise, timeoutPromise])
  }
  finally {
    if (timer)
      clearTimeout(timer)
    if (signal?.aborted) {
      log.debug('Overview benchmarks cancelled by client disconnect')
    }
  }
}

export default defineEventHandler(async (event): Promise<MatchRosterResponse> => {
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({ statusCode: 400, message: 'Не указан Match ID.' })
  }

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

    const matchRank = match.averageBadge
      ? resolveBadgeInfo(match.averageBadge, catalog.ranks)
      : null

    const heroBenchmarks = await fetchBenchmarksWithSoftBudget({
      requestedMinBadge: match.averageBadge ?? DEFAULT_FALLBACK_MIN_BADGE,
      gameMode: match.gameMode,
      latestBigPatchTs: catalog.latestBigPatchTs,
      signal: clientController.signal,
    })

    const hasBenchmarks = heroBenchmarks !== null && Object.keys(heroBenchmarks).length > 0
    const overviewKey = `${match.matchId}:${hasBenchmarks ? 'bench' : 'local'}`
    let overview = overviewCache.get(overviewKey)
    if (!overview) {
      overview = projectMatchOverview(
        buildMatchOverview({
          match,
          catalog,
          heroBenchmarks,
        }),
      )
      overviewCache.set(overviewKey, overview, OVERVIEW_CACHE_TTL_MS)
    }

    return {
      matchId: match.matchId,
      durationS: match.durationS,
      startTime: match.startTime,
      winningTeam: match.winningTeam,
      gameMode: match.gameMode,
      matchMode: match.matchMode,
      matchRank,
      rankOptions: buildRankFilterOptions(catalog.ranks),
      players: match.players.map(p => ({
        accountId: p.accountId,
        personaName: p.personaName,
        avatarUrl: p.avatarUrl,
        team: p.team,
        kills: p.kills,
        deaths: p.deaths,
        assists: p.assists,
        netWorth: p.netWorth,
        lastHits: p.lastHits,
        itemCount: p.items.filter(i => i.soldTimeS === 0 && catalog.items[i.itemId]?.shopable).length,
        hero: toHeroSummary(catalog.heroes[p.heroId] ?? createFallbackHero(p.heroId)),
      })),
      overview,
    }
  }
  catch (err: unknown) {
    if (isAbortError(err)) {
      log.debug('Match roster request aborted by client', { matchId: id })
      throw createError({ statusCode: 499, statusMessage: 'Client Closed Request' })
    }
    throw err
  }
  finally {
    event.node.req.off('close', onClose)
  }
})
