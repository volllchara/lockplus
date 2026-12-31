import { Configuration } from 'deadlock_api_client'
import { AnalyticsApi } from 'deadlock_api_client/apis/analytics-api'
import { AssetsBucketApi } from 'deadlock_api_client/apis/assets-bucket-api'
import { GenericDataApi } from 'deadlock_api_client/apis/generic-data-api'
import { HeroesApi } from 'deadlock_api_client/apis/heroes-api'
import { ItemsApi } from 'deadlock_api_client/apis/items-api'
import { MapApi } from 'deadlock_api_client/apis/map-api'
import { MatchesApi } from 'deadlock_api_client/apis/matches-api'
import { MiscEntitiesApi } from 'deadlock_api_client/apis/misc-entities-api'
import { PatchesApi } from 'deadlock_api_client/apis/patches-api'
import { PlayersApi } from 'deadlock_api_client/apis/players-api'
import { RanksApi } from 'deadlock_api_client/apis/ranks-api'
import { SteamApi } from 'deadlock_api_client/apis/steam-api'
import { isAbortError } from '~~/shared/utils/abort'

const DEFAULT_API_BASE = 'https://api.deadlock-api.com'
const POSITIVE_INT_RE = /^\d+$/

export class DeadlockClientError extends Error {
  readonly statusCode: number
  readonly retryAfter: string | null

  constructor(statusCode: number, message: string, retryAfter: string | null = null) {
    super(message)
    this.name = 'DeadlockClientError'
    this.statusCode = statusCode
    this.retryAfter = retryAfter
  }
}

export function isOverloadError(err: unknown): boolean {
  if (err instanceof DeadlockClientError) {
    return (
      err.statusCode === 408
      || err.statusCode === 429
      || err.statusCode === 503
      || err.statusCode === 504
    )
  }
  return false
}

export function parsePositiveSafeInt(raw: string | number | null | undefined, message: string): number {
  const str = typeof raw === 'number'
    ? String(raw)
    : typeof raw === 'string'
      ? raw.trim()
      : ''
  if (!POSITIVE_INT_RE.test(str))
    throw new DeadlockClientError(400, message)
  const parsed = Number(str)
  if (!Number.isSafeInteger(parsed) || parsed <= 0)
    throw new DeadlockClientError(400, message)
  return parsed
}

interface DeadlockApiClients {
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

let cachedBasePath = ''
let cachedClients: DeadlockApiClients | null = null

function resolveApiBasePath(): string {
  try {
    const config = useRuntimeConfig()
    const raw = typeof config.public?.deadlockApiBase === 'string'
      ? config.public.deadlockApiBase.trim()
      : ''
    return (raw || DEFAULT_API_BASE).replace(/\/$/, '')
  }
  catch {
    return DEFAULT_API_BASE
  }
}

export function getApiClients(): DeadlockApiClients {
  const basePath = resolveApiBasePath()
  if (cachedClients && cachedBasePath === basePath)
    return cachedClients

  // Keep headers CORS-safelisted (`Accept` only, no custom `X-API-Key`) so GET requests avoid OPTIONS preflight
  const configuration = new Configuration({
    basePath,
    baseOptions: {
      timeout: 20_000,
      headers: {
        Accept: 'application/json',
      },
    },
  })

  cachedBasePath = basePath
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

function parseRetryAfterSeconds(raw: string | number | undefined): string | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0)
    return String(Math.ceil(raw))
  if (typeof raw !== 'string')
    return null
  const trimmed = raw.trim()
  if (!trimmed)
    return null
  if (POSITIVE_INT_RE.test(trimmed)) {
    const secs = Number(trimmed)
    return Number.isFinite(secs) && secs > 0
      ? String(secs)
      : null
  }
  const dateMs = Date.parse(trimmed)
  if (Number.isFinite(dateMs)) {
    const deltaSecs = Math.ceil((dateMs - Date.now()) / 1000)
    return deltaSecs > 0
      ? String(deltaSecs)
      : null
  }
  return null
}

function readRetryAfterHeader(headers: Record<string, unknown> | undefined): string | null {
  const raw = headers?.['retry-after'] ?? headers?.['Retry-After']
  if (typeof raw === 'string' || typeof raw === 'number')
    return parseRetryAfterSeconds(raw)
  return null
}

function readDirectStatusCode(record: Record<string, unknown>): number | null {
  if (typeof record.statusCode === 'number')
    return record.statusCode
  if (typeof record.status === 'number')
    return record.status
  return null
}

interface HttpErrorInfo {
  status: number
  retryAfter: string | null
  isNetworkError: boolean
  isTimeout: boolean
}

function isTimeoutCode(code: unknown): boolean {
  return code === 'ECONNABORTED' || code === 'ETIMEDOUT'
}

function extractHttpErrorInfo(err: unknown): HttpErrorInfo {
  if (typeof err !== 'object' || err === null) {
    return {
      status: 502,
      retryAfter: null,
      isNetworkError: false,
      isTimeout: false,
    }
  }

  const record = err as Record<string, unknown>
  if (isTimeoutCode(record.code)) {
    return {
      status: 408,
      retryAfter: null,
      isNetworkError: false,
      isTimeout: true,
    }
  }

  if ('response' in record) {
    const response = record.response as { status?: unknown, headers?: Record<string, unknown> } | undefined
    if (!response) {
      return {
        status: 0,
        retryAfter: null,
        isNetworkError: true,
        isTimeout: false,
      }
    }
    const status = typeof response.status === 'number'
      ? response.status
      : 502
    return {
      status,
      retryAfter: readRetryAfterHeader(response.headers),
      isNetworkError: false,
      isTimeout: false,
    }
  }

  if (record.code === 'ERR_NETWORK') {
    return {
      status: 0,
      retryAfter: null,
      isNetworkError: true,
      isTimeout: false,
    }
  }

  const directStatus = readDirectStatusCode(record)
  if (directStatus !== null) {
    return {
      status: directStatus,
      retryAfter: null,
      isNetworkError: false,
      isTimeout: false,
    }
  }

  return {
    status: 502,
    retryAfter: null,
    isNetworkError: false,
    isTimeout: false,
  }
}

function toDeadlockError(err: unknown, notFoundMessage?: string): never {
  if (isAbortError(err) || err instanceof DeadlockClientError)
    throw err

  const { status, retryAfter, isNetworkError, isTimeout } = extractHttpErrorInfo(err)
  const retryHint = retryAfter
    ? ` (повторите через ~${retryAfter} с)`
    : ''

  if (isTimeout) {
    throw new DeadlockClientError(
      408,
      'Превышено время ожидания ответа от Deadlock API (20 с). Попробуйте повторить запрос.',
    )
  }
  if (status === 400 || status === 422) {
    throw new DeadlockClientError(
      status,
      'Некорректные параметры запроса к Deadlock API.',
    )
  }
  if (status === 403) {
    throw new DeadlockClientError(
      403,
      'Доступ к запрошенным данным Deadlock API ограничен (403).',
    )
  }
  if (status === 404) {
    throw new DeadlockClientError(
      404,
      notFoundMessage ?? 'Запрошенные данные не найдены в Deadlock API.',
    )
  }
  if (status === 429) {
    throw new DeadlockClientError(
      429,
      `Deadlock API временно ограничил частоту запросов для вашего IP (429)${retryHint}.`,
      retryAfter,
    )
  }
  if (status === 503 || status === 504) {
    throw new DeadlockClientError(
      status,
      `Аналитическая база Deadlock API сейчас перегружена (${status})${retryHint}.`,
      retryAfter,
    )
  }
  if (isNetworkError) {
    throw new DeadlockClientError(
      0,
      'Не удалось подключиться к api.deadlock-api.com. Проверьте интернет-соединение или настройки блокировщика рекламы.',
    )
  }

  throw new DeadlockClientError(
    status >= 500 && status < 600
      ? status
      : 502,
    'Не удалось получить данные от Deadlock API. Попробуйте позже.',
  )
}

export function parseMatchId(rawId: string | number): number {
  return parsePositiveSafeInt(
    rawId,
    'Некорректный Match ID. Введите числовой идентификатор матча (например, 157818363).',
  )
}

export async function runApiCall<T>(
  call: () => Promise<{ data: T }>,
  options?: { notFoundMessage?: string },
): Promise<T> {
  try {
    const response = await call()
    return response.data
  }
  catch (err: unknown) {
    toDeadlockError(err, options?.notFoundMessage)
  }
}
