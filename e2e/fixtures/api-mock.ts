import type { Page, Route } from '@playwright/test'
import { Buffer } from 'node:buffer'
import {
  buildMockMatchMetadata,
  buildMockMateStats,
  buildMockPlayerHeroStats,
  buildMockPlayerMatchHistory,
  MATCH_ID_BRAWL,
  MATCH_ID_NORMAL,
  MOCK_ABILITIES,
  MOCK_GENERIC_DATA,
  MOCK_HERO_BENCHMARK_METRICS,
  MOCK_HERO_COUNTER_STATS,
  MOCK_HEROES,
  MOCK_ITEM_ENEMY_BUCKETS,
  MOCK_ITEM_FLOW,
  MOCK_ITEM_PAIRS,
  MOCK_ITEM_STATS,
  MOCK_ITEM_WPA,
  MOCK_ITEMS_UPGRADE,
  MOCK_MAP,
  MOCK_MISC_ENTITIES,
  MOCK_PATCH_DAYS,
  MOCK_PERFORMANCE_CURVE,
  MOCK_RANKS,
  MOCK_SINGLE_METRICS,
  MOCK_STEAM_PROFILES,
  PLAYER_ID_UNRANKED,
} from './deadlock-data'

export interface CapturedApiRequest {
  method: string
  url: string
  pathname: string
  searchParams: URLSearchParams
  headers: Record<string, string>
}

export interface ApiOverride {
  matcher: string | RegExp | ((url: URL) => boolean)
  once?: boolean
  handler: (route: Route, url: URL) => Promise<void> | void
}

const CORS_FORBIDDEN_HEADERS = new Set(['x-api-key', 'authorization'])
const TRANSPARENT_PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='

function matchesOverride(matcher: ApiOverride['matcher'], url: URL): boolean {
  if (typeof matcher === 'string')
    return url.pathname.includes(matcher) || url.href.includes(matcher)
  if (matcher instanceof RegExp)
    return matcher.test(url.href)
  return matcher(url)
}

function jsonHeaders(extra?: Record<string, string>): Record<string, string> {
  return {
    'content-type': 'application/json; charset=utf-8',
    'access-control-allow-origin': '*',
    'access-control-expose-headers': '*',
    ...extra,
  }
}

function fulfillJson(route: Route, body: unknown, status = 200, extraHeaders?: Record<string, string>) {
  return route.fulfill({
    status,
    headers: jsonHeaders(extraHeaders),
    body: JSON.stringify(body),
  })
}

function handleCatalogRoute(route: Route, pathname: string): Promise<void> | null {
  if (pathname === '/v1/assets/heroes')
    return fulfillJson(route, MOCK_HEROES)
  if (pathname === '/v1/assets/items/by-type/upgrade')
    return fulfillJson(route, MOCK_ITEMS_UPGRADE)
  if (pathname === '/v1/assets/items/by-type/ability')
    return fulfillJson(route, MOCK_ABILITIES)
  if (pathname === '/v1/assets/ranks')
    return fulfillJson(route, MOCK_RANKS)
  if (pathname === '/v1/assets/generic-data')
    return fulfillJson(route, MOCK_GENERIC_DATA)
  if (pathname === '/v1/assets/misc-entities')
    return fulfillJson(route, MOCK_MISC_ENTITIES)
  if (pathname === '/v1/patches/big-days')
    return fulfillJson(route, MOCK_PATCH_DAYS)
  if (pathname === '/v1/assets/map')
    return fulfillJson(route, MOCK_MAP)
  if (pathname === '/v1/assets/icons' || pathname === '/v1/assets/images')
    return fulfillJson(route, {})
  return null
}

function handleSteamAndPlayerRoute(route: Route, url: URL): Promise<void> | null {
  const { pathname, searchParams } = url

  if (pathname === '/v1/players/steam-search') {
    const query = (searchParams.get('search_query') || '').trim().toLowerCase()
    const matches = MOCK_STEAM_PROFILES.filter(
      p => p.personaname.toLowerCase().includes(query) || String(p.account_id).includes(query),
    )
    return fulfillJson(route, matches)
  }

  if (pathname === '/v1/players/steam') {
    const rawIds = searchParams.getAll('account_ids').flatMap(v => v.split(','))
    const ids = new Set(rawIds.map(Number).filter(n => Number.isInteger(n) && n > 0))
    const profiles = MOCK_STEAM_PROFILES.filter(p => ids.has(p.account_id))
    return fulfillJson(route, profiles)
  }

  if (pathname === '/v1/players/rank') {
    const rawIds = searchParams.getAll('account_ids').flatMap(v => v.split(','))
    const ids = rawIds.map(Number).filter(n => Number.isInteger(n) && n > 0)
    const ranks = ids.map(id => ({
      account_id: id,
      badge: id === PLAYER_ID_UNRANKED
        ? 0
        : 73,
      ranked_rank: id === PLAYER_ID_UNRANKED
        ? 0
        : 7,
      ranked_subrank: id === PLAYER_ID_UNRANKED
        ? 0
        : 3,
      last_match: id === PLAYER_ID_UNRANKED
        ? null
        : MATCH_ID_NORMAL,
    }))
    return fulfillJson(route, ranks)
  }

  const singleRankMatch = pathname.match(/^\/v1\/players\/(\d+)\/rank$/)
  if (singleRankMatch) {
    const accountId = Number(singleRankMatch[1])
    const isUnranked = accountId === PLAYER_ID_UNRANKED
    return fulfillJson(route, {
      account_id: accountId,
      badge: isUnranked ? 0 : 73,
      ranked_rank: isUnranked ? 0 : 7,
      ranked_subrank: isUnranked ? 0 : 3,
      last_match: isUnranked ? null : MATCH_ID_NORMAL,
    })
  }

  const historyMatch = pathname.match(/^\/v1\/players\/(\d+)\/match-history$/)
  if (historyMatch)
    return fulfillJson(route, buildMockPlayerMatchHistory(Number(historyMatch[1])))

  const mateMatch = pathname.match(/^\/v1\/players\/(\d+)\/mate-stats$/)
  if (mateMatch)
    return fulfillJson(route, buildMockMateStats(Number(mateMatch[1])))

  if (pathname === '/v1/players/hero-stats') {
    const rawIds = searchParams.getAll('account_ids').flatMap(v => v.split(','))
    const accountId = Number(rawIds[0] || 1001)
    return fulfillJson(route, buildMockPlayerHeroStats(accountId))
  }

  return null
}

const STATIC_ANALYTICS_RESPONSES: Record<string, unknown> = {
  '/v1/analytics/item-flow-stats': MOCK_ITEM_FLOW,
  '/v1/analytics/item-permutation-stats': MOCK_ITEM_PAIRS,
  '/v1/analytics/item-wpa-stats': MOCK_ITEM_WPA,
  '/v1/analytics/player-performance-curve': MOCK_PERFORMANCE_CURVE,
  '/v1/analytics/ability-max-first-stats': [
    {
      ability_id: 5011,
      wins: 320,
      losses: 240,
      matches: 560,
      players: 540,
    },
  ],
  '/v1/analytics/ability-order-tree': [],
  '/v1/analytics/buff-stats': [
    {
      is_permanent: true,
      pickups: 420,
      matches: 200,
      timed_matches: 180,
      avg_first_pickup_time_s: 340,
    },
  ],
  '/v1/analytics/lane-matchup-stats': [],
  '/v1/analytics/hero-counter-stats': MOCK_HERO_COUNTER_STATS,
  '/v1/analytics/hero-stats': [],
  '/v1/analytics/game-stats': [],
}

function handleMatchAndAnalyticsRoute(route: Route, url: URL): Promise<void> | null {
  const { pathname, searchParams } = url

  const metaMatch = pathname.match(/^\/v1\/matches\/(\d+)\/metadata$/)
  if (metaMatch) {
    const matchId = Number(metaMatch[1])
    if (matchId === MATCH_ID_NORMAL)
      return fulfillJson(route, buildMockMatchMetadata(matchId, 'normal'))
    if (matchId === MATCH_ID_BRAWL)
      return fulfillJson(route, buildMockMatchMetadata(matchId, 'brawl'))
    return fulfillJson(route, { error: 'Not Found' }, 404)
  }

  if (pathname === '/v1/analytics/item-stats') {
    const bucket = searchParams.get('bucket')
    if (bucket === 'enemy_hero')
      return fulfillJson(route, MOCK_ITEM_ENEMY_BUCKETS)
    if (bucket === 'imbued_ability')
      return fulfillJson(route, [])
    return fulfillJson(route, MOCK_ITEM_STATS)
  }

  if (pathname === '/v1/analytics/player-stats/metrics') {
    const payload = searchParams.get('bucket') === 'hero'
      ? MOCK_HERO_BENCHMARK_METRICS
      : MOCK_SINGLE_METRICS
    return fulfillJson(route, payload)
  }

  if (pathname in STATIC_ANALYTICS_RESPONSES)
    return fulfillJson(route, STATIC_ANALYTICS_RESPONSES[pathname])

  return null
}

export class DeadlockApiMock {
  readonly requests: CapturedApiRequest[] = []
  readonly corsViolations: string[] = []
  readonly unhandledUrls: string[] = []
  private overrides: ApiOverride[] = []

  override(override: ApiOverride) {
    this.overrides.unshift(override)
  }

  failWithStatus(
    matcher: ApiOverride['matcher'],
    status: number,
    options?: { once?: boolean, retryAfter?: string, body?: unknown },
  ) {
    this.override({
      matcher,
      once: options?.once,
      handler: route =>
        fulfillJson(
          route,
          options?.body ?? { error: `Mocked HTTP ${status}` },
          status,
          options?.retryAfter
            ? { 'retry-after': options.retryAfter }
            : undefined,
        ),
    })
  }

  abortWithNetworkError(matcher: ApiOverride['matcher'], once = false) {
    this.override({
      matcher,
      once,
      handler: route => route.abort('failed'),
    })
  }

  delayResponse(matcher: ApiOverride['matcher'], delayMs: number, once = false) {
    this.override({
      matcher,
      once,
      handler: async (route, url) => {
        await new Promise(resolve => setTimeout(resolve, delayMs))
        await this.handleDefault(route, url)
      },
    })
  }

  resetOverrides() {
    this.overrides = []
  }

  async handleApiRoute(route: Route) {
    const req = route.request()
    const url = new URL(req.url())
    const headers = req.headers()

    this.requests.push({
      method: req.method(),
      url: url.href,
      pathname: url.pathname,
      searchParams: url.searchParams,
      headers,
    })

    if (req.method() === 'OPTIONS') {
      this.corsViolations.push(`Unexpected OPTIONS preflight: ${url.pathname}`)
    }
    for (const key of Object.keys(headers)) {
      if (CORS_FORBIDDEN_HEADERS.has(key.toLowerCase()))
        this.corsViolations.push(`Forbidden non-CORS header "${key}" on ${url.pathname}`)
    }

    const matchIdx = this.overrides.findIndex(o => matchesOverride(o.matcher, url))
    if (matchIdx >= 0) {
      const entry = this.overrides[matchIdx]!
      if (entry.once)
        this.overrides.splice(matchIdx, 1)
      await entry.handler(route, url)
      return
    }

    await this.handleDefault(route, url)
  }

  private async handleDefault(route: Route, url: URL) {
    const handled
      = handleCatalogRoute(route, url.pathname)
        ?? handleSteamAndPlayerRoute(route, url)
        ?? handleMatchAndAnalyticsRoute(route, url)

    if (handled) {
      await handled
      return
    }

    this.unhandledUrls.push(url.href)
    await fulfillJson(route, { error: `Unhandled mocked API path: ${url.pathname}` }, 501)
  }
}

export async function installDeadlockApiMock(page: Page): Promise<DeadlockApiMock> {
  const mock = new DeadlockApiMock()

  await page.route('https://api.deadlock-api.com/**', route => mock.handleApiRoute(route))
  await page.route('https://assets-bucket.deadlock-api.com/**', route =>
    route.fulfill({
      status: 200,
      contentType: 'image/png',
      body: Buffer.from(TRANSPARENT_PNG_BASE64, 'base64'),
    }))

  return mock
}
