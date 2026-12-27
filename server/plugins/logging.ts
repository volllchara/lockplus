import { createLogger, serializeError } from '~~/server/utils/logger'
import { isAbortError } from '~~/shared/utils/abort'

const httpLog = createLogger('http')
const nitroLog = createLogger('nitro')

function shouldLogApiPath(path: string): boolean {
  return path.startsWith('/api/')
}

export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('request', (event) => {
    if (!shouldLogApiPath(event.path))
      return
    event.context._requestStartAt = Date.now()
  })

  nitroApp.hooks.hook('afterResponse', (event) => {
    if (!shouldLogApiPath(event.path))
      return

    const startedAt = typeof event.context._requestStartAt === 'number'
      ? event.context._requestStartAt
      : Date.now()
    const durationMs = Math.max(0, Date.now() - startedAt)
    const statusCode = event.node.res.statusCode || 200
    const context = {
      method: event.method,
      path: event.path.split('?')[0],
      statusCode,
      durationMs,
    }

    if (statusCode === 499) {
      httpLog.debug('Request aborted by client', context)
    }
    else if (statusCode >= 500) {
      httpLog.error('API request failed', context)
    }
    else if (statusCode >= 400) {
      httpLog.warn('API request client error', context)
    }
    else {
      httpLog.info('API request completed', context)
    }
  })

  nitroApp.hooks.hook('error', (error, { event }) => {
    if (isAbortError(error))
      return

    const serialized = serializeError(error)
    const statusCode = serialized.statusCode ?? 500
    if (statusCode === 499 || (statusCode >= 400 && statusCode < 500))
      return

    const path = event?.path
      ? event.path.split('?')[0]
      : undefined
    nitroLog.error('Unhandled server error', {
      method: event?.method,
      path,
      err: serialized,
    })
  })
})
