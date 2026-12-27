export type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'silent'
export type LogFormat = 'json' | 'pretty'

export interface LogContext {
  [key: string]: unknown
}

export interface SerializedError {
  name: string
  message: string
  statusCode?: number
  code?: string
  url?: string
  method?: string
  stack?: string
}

export interface LoggerOptions {
  level?: LogLevel
  format?: LogFormat
  includeStack?: boolean
  writeStdout?: (line: string) => void
  writeStderr?: (line: string) => void
}

export interface Logger {
  debug: (msg: string, context?: LogContext) => void
  info: (msg: string, context?: LogContext) => void
  warn: (msg: string, context?: LogContext) => void
  error: (msg: string, context?: LogContext) => void
  child: (extraContext: LogContext, subScope?: string) => Logger
}

interface ProcessLike {
  env?: Record<string, string | undefined>
  stdout?: { write: (chunk: string) => unknown }
  stderr?: { write: (chunk: string) => unknown }
}

interface ErrorLikeRecord {
  statusCode?: unknown
  status?: unknown
  code?: unknown
  response?: { status?: unknown }
  config?: { url?: unknown, method?: unknown }
}

const LEVEL_PRIORITY: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
  silent: 50,
}

const VALID_LEVELS = new Set<string>([
  'debug',
  'info',
  'warn',
  'error',
  'silent',
])
const VALID_FORMATS = new Set<string>(['json', 'pretty'])

const SENSITIVE_KEY_PATTERN = /authorization|api[-_]?key|token|password|secret|cookie/i
const MAX_SANITIZE_DEPTH = 4

function parseLogLevel(raw: unknown): LogLevel | null {
  if (typeof raw !== 'string')
    return null
  const normalized = raw.trim().toLowerCase()
  return VALID_LEVELS.has(normalized)
    ? (normalized as LogLevel)
    : null
}

function parseLogFormat(raw: unknown): LogFormat | null {
  if (typeof raw !== 'string')
    return null
  const normalized = raw.trim().toLowerCase()
  return VALID_FORMATS.has(normalized)
    ? (normalized as LogFormat)
    : null
}

function readRuntimeLogSettings(): { level?: unknown, format?: unknown } {
  try {
    const maybeUseRuntimeConfig = Reflect.get(globalThis, 'useRuntimeConfig')
    if (typeof maybeUseRuntimeConfig === 'function') {
      const cfg = maybeUseRuntimeConfig() as Record<string, unknown>
      return { level: cfg.logLevel, format: cfg.logFormat }
    }
  }
  catch {
    // Outside Nitro request/runtime context (e.g. unit tests)
  }
  return {}
}

function getProcess(): ProcessLike | undefined {
  return Reflect.get(globalThis, 'process') as ProcessLike | undefined
}

function getEnv(name: string): string | undefined {
  return getProcess()?.env?.[name]
}

function isProductionEnv(): boolean {
  return getEnv('NODE_ENV') === 'production'
}

function resolveDefaultLevel(): LogLevel {
  const runtime = readRuntimeLogSettings()
  const fromConfig = parseLogLevel(runtime.level) ?? parseLogLevel(getEnv('NUXT_LOG_LEVEL'))
  if (fromConfig)
    return fromConfig
  if (getEnv('VITEST'))
    return 'silent'
  return isProductionEnv()
    ? 'info'
    : 'debug'
}

function resolveDefaultFormat(): LogFormat {
  const runtime = readRuntimeLogSettings()
  const fromConfig = parseLogFormat(runtime.format) ?? parseLogFormat(getEnv('NUXT_LOG_FORMAT'))
  if (fromConfig)
    return fromConfig
  return isProductionEnv()
    ? 'json'
    : 'pretty'
}

function stripUrlQuery(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl, 'http://localhost')
    return parsed.pathname
  }
  catch {
    const queryIdx = rawUrl.indexOf('?')
    return queryIdx >= 0
      ? rawUrl.slice(0, queryIdx)
      : rawUrl
  }
}

function extractNumericStatus(record: ErrorLikeRecord): number | undefined {
  if (typeof record.statusCode === 'number')
    return record.statusCode
  if (typeof record.status === 'number')
    return record.status
  if (typeof record.response?.status === 'number')
    return record.response.status
  return undefined
}

function serializeErrorInstance(err: Error, includeStack: boolean): SerializedError {
  const record = err as Error & ErrorLikeRecord
  const serialized: SerializedError = {
    name: err.name || 'Error',
    message: err.message || 'Unknown error',
  }

  const statusCode = extractNumericStatus(record)
  if (statusCode !== undefined)
    serialized.statusCode = statusCode
  if (typeof record.code === 'string' && record.code)
    serialized.code = record.code
  if (typeof record.config?.method === 'string' && record.config.method)
    serialized.method = record.config.method.toUpperCase()
  if (typeof record.config?.url === 'string' && record.config.url)
    serialized.url = stripUrlQuery(record.config.url)
  if (includeStack && err.stack)
    serialized.stack = err.stack

  return serialized
}

function serializeErrorRecord(record: Record<string, unknown>): SerializedError {
  const name = typeof record.name === 'string'
    ? record.name
    : 'UnknownError'
  const message = typeof record.message === 'string'
    ? record.message
    : 'Non-Error exception thrown'

  const serialized: SerializedError = { name, message }
  const statusCode = extractNumericStatus(record as ErrorLikeRecord)
  if (statusCode !== undefined)
    serialized.statusCode = statusCode
  return serialized
}

export function serializeError(err: unknown, includeStack = !isProductionEnv()): SerializedError {
  if (err instanceof Error)
    return serializeErrorInstance(err, includeStack)
  if (typeof err === 'object' && err !== null)
    return serializeErrorRecord(err as Record<string, unknown>)

  return {
    name: 'UnknownError',
    message: String(err),
  }
}

function sanitizeValue(value: unknown, depth: number, includeStack: boolean): unknown {
  if (value === null || value === undefined)
    return value
  if (value instanceof Error)
    return serializeError(value, includeStack)
  if (typeof value !== 'object')
    return value
  if (depth >= MAX_SANITIZE_DEPTH)
    return '[MaxDepth]'

  if (Array.isArray(value)) {
    return value.map(item => sanitizeValue(item, depth + 1, includeStack))
  }

  const out: Record<string, unknown> = {}
  for (const [key, val] of Object.entries(value)) {
    if (val === undefined)
      continue
    out[key] = SENSITIVE_KEY_PATTERN.test(key)
      ? '[REDACTED]'
      : sanitizeValue(val, depth + 1, includeStack)
  }
  return out
}

function mergeSanitizedContext(
  target: Record<string, unknown>,
  source: LogContext | undefined,
  includeStack: boolean,
): void {
  if (!source)
    return
  for (const [key, val] of Object.entries(source)) {
    if (val === undefined)
      continue
    target[key] = SENSITIVE_KEY_PATTERN.test(key)
      ? '[REDACTED]'
      : sanitizeValue(val, 0, includeStack)
  }
}

function formatPrettyEntry(
  ts: string,
  level: Exclude<LogLevel, 'silent'>,
  scope: string,
  msg: string,
  context: Record<string, unknown>,
): string {
  const time = ts.slice(11, 23)
  const tag = level.toUpperCase().padEnd(5, ' ')
  const suffix = Object.keys(context).length > 0
    ? ` ${JSON.stringify(context)}`
    : ''
  return `${time} ${tag} [${scope}] ${msg}${suffix}\n`
}

function formatJsonEntry(
  ts: string,
  level: Exclude<LogLevel, 'silent'>,
  scope: string,
  msg: string,
  context: Record<string, unknown>,
): string {
  return `${JSON.stringify({ ts, level, scope, msg, ...context })}\n`
}

export function createLogger(
  scope: string,
  baseContext: LogContext = {},
  options: LoggerOptions = {},
): Logger {
  const writeStdout = options.writeStdout ?? ((line: string) => {
    getProcess()?.stdout?.write(line)
  })
  const writeStderr = options.writeStderr ?? ((line: string) => {
    getProcess()?.stderr?.write(line)
  })

  function emit(level: Exclude<LogLevel, 'silent'>, msg: string, context?: LogContext): void {
    const activeLevel = options.level ?? resolveDefaultLevel()
    if (LEVEL_PRIORITY[level] < LEVEL_PRIORITY[activeLevel])
      return

    const includeStack = options.includeStack ?? (!isProductionEnv() || level === 'error')
    const merged: Record<string, unknown> = {}
    mergeSanitizedContext(merged, baseContext, includeStack)
    mergeSanitizedContext(merged, context, includeStack)

    const ts = new Date().toISOString()
    const format = options.format ?? resolveDefaultFormat()
    const line = format === 'json'
      ? formatJsonEntry(ts, level, scope, msg, merged)
      : formatPrettyEntry(ts, level, scope, msg, merged)

    const write = level === 'warn' || level === 'error'
      ? writeStderr
      : writeStdout
    write(line)
  }

  return {
    debug: (msg, context) => emit('debug', msg, context),
    info: (msg, context) => emit('info', msg, context),
    warn: (msg, context) => emit('warn', msg, context),
    error: (msg, context) => emit('error', msg, context),
    child: (extraContext, subScope) => {
      const nextScope = subScope
        ? `${scope}:${subScope}`
        : scope
      return createLogger(
        nextScope,
        {
          ...baseContext,
          ...extraContext,
        },
        options,
      )
    },
  }
}
