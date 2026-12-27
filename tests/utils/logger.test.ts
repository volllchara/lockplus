import { describe, expect, it } from 'vitest'
import { createLogger, serializeError } from '../../server/utils/logger'

describe('server/utils/logger', () => {
  it('routes debug/info to stdout and warn/error to stderr in JSON format', () => {
    const out: string[] = []
    const err: string[] = []

    const log = createLogger('test:scope', { service: 'lock-plus' }, {
      level: 'debug',
      format: 'json',
      writeStdout: line => out.push(line),
      writeStderr: line => err.push(line),
    })

    log.debug('cache hit', { key: 'match:1' })
    log.info('loaded', { count: 42 })
    log.warn('rate limit', { status: 429 })
    log.error('upstream down', { status: 503 })

    expect(out).toHaveLength(2)
    expect(err).toHaveLength(2)

    const parsedInfo = JSON.parse(out[1]!)
    expect(parsedInfo).toMatchObject({
      level: 'info',
      scope: 'test:scope',
      msg: 'loaded',
      service: 'lock-plus',
      count: 42,
    })
    expect(typeof parsedInfo.ts).toBe('string')

    const parsedWarn = JSON.parse(err[0]!)
    expect(parsedWarn).toMatchObject({
      level: 'warn',
      scope: 'test:scope',
      msg: 'rate limit',
      status: 429,
    })
  })

  it('filters log entries below configured level', () => {
    const out: string[] = []
    const err: string[] = []

    const log = createLogger('filter', {}, {
      level: 'warn',
      format: 'json',
      writeStdout: line => out.push(line),
      writeStderr: line => err.push(line),
    })

    log.debug('ignored')
    log.info('ignored')
    log.warn('kept')
    log.error('kept')

    expect(out).toHaveLength(0)
    expect(err).toHaveLength(2)
  })

  it('supports pretty format and child loggers with merged context', () => {
    const out: string[] = []

    const parent = createLogger('api', { matchId: 123 }, {
      level: 'info',
      format: 'pretty',
      writeStdout: line => out.push(line),
      writeStderr: () => {},
    })

    const child = parent.child({ heroId: 7 }, 'analyze')
    child.info('computed', { durationMs: 85 })

    expect(out).toHaveLength(1)
    expect(out[0]).toContain('INFO ')
    expect(out[0]).toContain('[api:analyze]')
    expect(out[0]).toContain('computed')
    expect(out[0]).toContain('"matchId":123')
    expect(out[0]).toContain('"heroId":7')
    expect(out[0]).toContain('"durationMs":85')
  })

  it('redacts sensitive keys in context and never exposes secret headers from errors', () => {
    const err: string[] = []

    const log = createLogger('security', {}, {
      level: 'debug',
      format: 'json',
      includeStack: false,
      writeStdout: () => {},
      writeStderr: line => err.push(line),
    })

    const fakeAxiosError = Object.assign(new Error('Request failed with status 503'), {
      code: 'ERR_BAD_RESPONSE',
      response: {
        status: 503,
        headers: { 'x-api-key': 'super-secret' },
      },
      config: {
        method: 'get',
        url: 'https://api.deadlock-api.com/v1/matches/123?api_key=leak',
        headers: {
          'X-API-Key': 'super-secret',
          'Authorization': 'Bearer top-secret',
        },
      },
    })

    log.error('upstream failure', {
      headers: {
        'X-API-Key': 'my-secret-key',
        'Authorization': 'Bearer abc',
        'Accept': 'application/json',
      },
      err: fakeAxiosError,
    })

    expect(err).toHaveLength(1)
    expect(err[0]).not.toContain('super-secret')
    expect(err[0]).not.toContain('top-secret')
    expect(err[0]).not.toContain('my-secret-key')
    expect(err[0]).not.toContain('Bearer abc')
    expect(err[0]).not.toContain('api_key=leak')

    const parsed = JSON.parse(err[0]!)
    expect(parsed.headers).toEqual({
      'X-API-Key': '[REDACTED]',
      'Authorization': '[REDACTED]',
      'Accept': 'application/json',
    })
    expect(parsed.err).toEqual({
      name: 'Error',
      message: 'Request failed with status 503',
      statusCode: 503,
      code: 'ERR_BAD_RESPONSE',
      method: 'GET',
      url: '/v1/matches/123',
    })
  })

  it('serializes non-Error values safely', () => {
    expect(serializeError({ statusCode: 404, message: 'Not found' })).toEqual({
      name: 'UnknownError',
      message: 'Not found',
      statusCode: 404,
    })
    expect(serializeError('raw string error')).toEqual({
      name: 'UnknownError',
      message: 'raw string error',
    })
  })
})
