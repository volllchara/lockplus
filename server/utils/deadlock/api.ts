import {
  AnalyticsApi,
  AssetsBucketApi,
  Configuration,
  GenericDataApi,
  HeroesApi,
  ItemsApi,
  MapApi,
  MatchesApi,
  MiscEntitiesApi,
  PatchesApi,
  PlayersApi,
  RanksApi,
  SteamApi,
} from 'deadlock_api_client'
import { createError } from 'h3'
import { createLogger, serializeError } from '~~/server/utils/logger'
import { isAbortError } from '~~/shared/utils/abort'

const log = createLogger('deadlock:api')

export interface DeadlockApiClients {
  heroes: HeroesApi
  items: ItemsApi
  ranks: RanksApi
  steam: SteamApi
  matches: MatchesApi
  analytics: AnalyticsApi
  assetsBucket: AssetsBucketApi
  genericData: GenericDataApi
  miscEntities: MiscEntitiesApi
  patches: PatchesApi
  players: PlayersApi
  map: MapApi
}

let cachedClientsKey = ''
let cachedClients: DeadlockApiClients | null = null

export function getApiClients(): DeadlockApiClients {
  const config = useRuntimeConfig()
  const basePath = (config.deadlockApiBase || 'https://api.deadlock-api.com').replace(/\/$/, '')
  const apiKey = config.deadlockApiKey || ''
  const key = `${basePath}|${apiKey}`

  if (cachedClients && cachedClientsKey === key) {
    return cachedClients
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
  }
  if (apiKey) {
    headers['X-API-Key'] = apiKey
  }

  const configuration = new Configuration({
    basePath,
    baseOptions: {
      timeout: 15000,
      headers,
    },
  })

  cachedClientsKey = key
  cachedClients = {
    heroes: new HeroesApi(configuration),
    items: new ItemsApi(configuration),
    ranks: new RanksApi(configuration),
    steam: new SteamApi(configuration),
    matches: new MatchesApi(configuration),
    analytics: new AnalyticsApi(configuration),
    assetsBucket: new AssetsBucketApi(configuration),
    genericData: new GenericDataApi(configuration),
    miscEntities: new MiscEntitiesApi(configuration),
    patches: new PatchesApi(configuration),
    players: new PlayersApi(configuration),
    map: new MapApi(configuration),
  }

  return cachedClients
}

function extractHttpErrorInfo(err: unknown): { status: number, retryAfter: string | null } {
  if (typeof err === 'object' && err !== null) {
    if ('response' in err) {
      const response = (
        err as { response?: { status?: unknown, headers?: Record<string, unknown> } }
      ).response
      const status = typeof response?.status === 'number'
        ? response.status
        : 502
      const rawRetry = response?.headers?.['retry-after'] ?? response?.headers?.['Retry-After']
      const retryAfter = typeof rawRetry === 'string' || typeof rawRetry === 'number'
        ? String(rawRetry)
        : null
      return { status, retryAfter }
    }
    if ('status' in err && typeof (err as { status?: unknown }).status === 'number') {
      return { status: (err as { status: number }).status, retryAfter: null }
    }
  }
  return { status: 502, retryAfter: null }
}

function toDeadlockError(err: unknown, durationMs: number): never {
  if (isAbortError(err)) {
    log.debug('Upstream request aborted', { durationMs })
    throw err
  }

  const { status, retryAfter } = extractHttpErrorInfo(err)
  const retryHint = retryAfter
    ? ` (повторите через ~${retryAfter} с)`
    : ''
  const logContext = {
    status,
    retryAfter: retryAfter ?? undefined,
    durationMs,
    err: serializeError(err, status >= 500),
  }

  if (status === 404) {
    log.warn('Deadlock API resource not found', logContext)
    throw createError({
      statusCode: 404,
      message: 'Матч с таким ID не найден или ещё не проиндексирован в Deadlock API.',
    })
  }
  if (status === 429) {
    log.warn('Deadlock API rate limited', logContext)
    throw createError({
      statusCode: 429,
      message: `Deadlock API временно ограничил частоту запросов (429)${retryHint}.`,
    })
  }
  if (status === 503 || status === 504) {
    log.error('Deadlock API overloaded or timed out', logContext)
    throw createError({
      statusCode: status,
      message: `Аналитическая база Deadlock API сейчас перегружена (${status})${retryHint}.`,
    })
  }

  log.error('Deadlock API request failed', logContext)
  throw createError({
    statusCode: 502,
    message: 'Не удалось получить данные от Deadlock API. Попробуйте позже.',
  })
}

export async function runApiCall<T>(call: () => Promise<{ data: T }>): Promise<T> {
  const startedAt = Date.now()
  try {
    const response = await call()
    return response.data
  }
  catch (err: unknown) {
    toDeadlockError(err, Math.max(0, Date.now() - startedAt))
  }
}
