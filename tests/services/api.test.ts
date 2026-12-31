import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DeadlockClientError, isOverloadError, runApiCall } from '../../app/services/deadlock/api'

function makeAxiosError(extra: Record<string, unknown>, message = 'Request failed'): Error {
  return Object.assign(new Error(message), extra)
}

describe('runApiCall error classification', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-31T10:00:00Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('classifies Axios ECONNABORTED / ETIMEDOUT as 408 timeout instead of network error', async () => {
    await expect(
      runApiCall(() => Promise.reject(makeAxiosError({ code: 'ECONNABORTED', response: undefined }, 'timeout of 20000ms exceeded'))),
    ).rejects.toMatchObject({
      name: 'DeadlockClientError',
      statusCode: 408,
    })

    await expect(
      runApiCall(() => Promise.reject(makeAxiosError({ code: 'ETIMEDOUT' }))),
    ).rejects.toMatchObject({
      name: 'DeadlockClientError',
      statusCode: 408,
    })
  })

  it('classifies ERR_NETWORK and undefined response without timeout code as network error (0)', async () => {
    await expect(
      runApiCall(() => Promise.reject(makeAxiosError({ code: 'ERR_NETWORK' }))),
    ).rejects.toMatchObject({
      name: 'DeadlockClientError',
      statusCode: 0,
    })

    await expect(
      runApiCall(() => Promise.reject(makeAxiosError({ response: undefined }))),
    ).rejects.toMatchObject({
      name: 'DeadlockClientError',
      statusCode: 0,
    })
  })

  it('parses Retry-After both as integer seconds and as HTTP-date', async () => {
    await expect(
      runApiCall(() => Promise.reject(makeAxiosError({
        response: {
          status: 429,
          headers: { 'retry-after': '15' },
        },
      }))),
    ).rejects.toMatchObject({
      statusCode: 429,
      retryAfter: '15',
      message: expect.stringContaining('~15 с'),
    })

    const futureDate = new Date(Date.now() + 45_000).toUTCString()
    await expect(
      runApiCall(() => Promise.reject(makeAxiosError({
        response: {
          status: 503,
          headers: { 'Retry-After': futureDate },
        },
      }))),
    ).rejects.toMatchObject({
      statusCode: 503,
      retryAfter: '45',
      message: expect.stringContaining('~45 с'),
    })
  })

  it('preserves 400, 403, 422, and 500 HTTP status codes', async () => {
    for (const status of [400, 403, 422, 500]) {
      await expect(
        runApiCall(() => Promise.reject(makeAxiosError({
          response: { status },
        }))),
      ).rejects.toMatchObject({
        name: 'DeadlockClientError',
        statusCode: status,
      })
    }
  })

  it('passes through DeadlockClientError unchanged', async () => {
    const custom = new DeadlockClientError(404, 'Кастомная ошибка')
    await expect(runApiCall(() => Promise.reject(custom))).rejects.toBe(custom)
  })

  it('treats 408 timeout alongside 429/503/504 as overload errors', () => {
    expect(isOverloadError(new DeadlockClientError(408, 'timeout'))).toBe(true)
    expect(isOverloadError(new DeadlockClientError(429, 'rate limit'))).toBe(true)
    expect(isOverloadError(new DeadlockClientError(503, 'unavailable'))).toBe(true)
    expect(isOverloadError(new DeadlockClientError(504, 'gateway timeout'))).toBe(true)
    expect(isOverloadError(new DeadlockClientError(404, 'not found'))).toBe(false)
    expect(isOverloadError(new DeadlockClientError(400, 'bad request'))).toBe(false)
  })
})
