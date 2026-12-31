import { existsSync, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, normalize, resolve } from 'node:path'
import process from 'node:process'

const PORT = Number(process.env.E2E_PORT || 4173)
const PUBLIC_DIR = resolve(process.cwd(), '.output/public')

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
}

function resolveSpaFallback(): string {
  const spa200 = join(PUBLIC_DIR, '200.html')
  if (existsSync(spa200))
    return spa200
  return join(PUBLIC_DIR, 'index.html')
}

function resolveRequestFile(rawUrl: string): string {
  const pathname = decodeURIComponent(new URL(rawUrl, 'http://127.0.0.1').pathname)
  const safePath = normalize(pathname).replace(/^(\.\.[/\\])+/, '')
  const candidate = join(PUBLIC_DIR, safePath)

  if (candidate.startsWith(PUBLIC_DIR) && existsSync(candidate)) {
    const stats = statSync(candidate)
    if (stats.isFile())
      return candidate
    const nestedIndex = join(candidate, 'index.html')
    if (stats.isDirectory() && existsSync(nestedIndex))
      return nestedIndex
  }

  return resolveSpaFallback()
}

if (!existsSync(PUBLIC_DIR)) {
  console.error(`Static SPA output not found at ${PUBLIC_DIR}. Run "pnpm generate" first.`)
  process.exit(1)
}

const server = createServer((req, res) => {
  const filePath = resolveRequestFile(req.url || '/')
  const ext = extname(filePath).toLowerCase()
  const contentType = MIME_TYPES[ext] || 'application/octet-stream'

  try {
    const data = readFileSync(filePath)
    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': ext === '.html'
        ? 'no-cache'
        : 'public, max-age=3600',
    })
    res.end(data)
  }
  catch {
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end('Internal static server error')
  }
})

server.listen(PORT, '127.0.0.1', () => {
  console.warn(`E2E static SPA server ready at http://127.0.0.1:${PORT}`)
})
