import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import { Readable } from 'node:stream'
import { createGzip, gzipSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { extname, resolve, sep } from 'node:path'
import { readFeedPayload, startCostcoScheduler } from './costco-local.js'
import { readNationalPayload, startNationalScheduler } from './national-local.js'
import { MITECO_BASE, MITECO_PATH_RE } from './shared.js'
import { stationHistoryStore } from './station-history.js'

const dist = fileURLToPath(new URL('../dist', import.meta.url))
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.jpg': 'image/jpeg',
}
const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
}
const PROXY_CACHE_TTL_MS = 5 * 60 * 1000
const PROXY_CACHE_MAX = 60
const RATE_LIMIT_WINDOW_MS = 60 * 1000
const RATE_LIMIT_MAX = 120

function acceptsGzip(request) {
  return String(request.headers['accept-encoding'] || '').split(',').some((part) =>
    part.trim().split(';')[0] === 'gzip' && !/;\s*q=0(?:\.0*)?\s*$/.test(part))
}

function json(response, status, data, head = false, extraHeaders = {}) {
  const body = Buffer.from(JSON.stringify(data))
  const compressed = response.compressJson && body.length > 512
  const payload = compressed ? gzipSync(body) : body
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...SECURITY_HEADERS,
    'Content-Length': payload.length,
    Vary: 'Accept-Encoding',
    ...(compressed ? { 'Content-Encoding': 'gzip' } : {}),
    ...extraHeaders,
  })
  response.end(head ? undefined : payload)
}

function sendCachedJson(request, response, status, entry, head = false) {
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'public, max-age=60, must-revalidate',
    ETag: entry.etag,
    Vary: 'Accept-Encoding',
    ...SECURITY_HEADERS,
  }
  if (status === 200 && request.headers['if-none-match'] === entry.etag) {
    response.writeHead(304, headers)
    return response.end()
  }
  const compressed = Boolean(response.compressJson && entry.gzip)
  const payload = compressed ? entry.gzip : entry.raw
  response.writeHead(status, {
    ...headers,
    'Content-Length': payload.length,
    ...(compressed ? { 'Content-Encoding': 'gzip' } : {}),
  })
  response.end(head ? undefined : payload)
}

export function createAppServer({
  historyStore = stationHistoryStore,
  fetchImpl = fetch,
  proxyCacheTtlMs = PROXY_CACHE_TTL_MS,
} = {}) {
  const proxyCache = new Map()
  const rateWindows = new Map()

  function isRateLimited(ip) {
    const now = Date.now()
    const bucket = rateWindows.get(ip)
    if (!bucket || now - bucket.start >= RATE_LIMIT_WINDOW_MS) {
      if (rateWindows.size > 2000) rateWindows.clear()
      rateWindows.set(ip, { start: now, count: 1 })
      return false
    }
    bucket.count += 1
    return bucket.count > RATE_LIMIT_MAX
  }

  return createServer(async (request, response) => {
    response.compressJson = acceptsGzip(request)
    const head = request.method === 'HEAD'
    if (request.method !== 'GET' && !head) {
      response.setHeader('Allow', 'GET, HEAD')
      return json(response, 405, { error: 'Método no permitido.' })
    }
    try {
      const url = new URL(request.url, 'http://localhost')
      if (url.pathname === '/api/national-averages') {
        const entry = await readNationalPayload()
        return sendCachedJson(request, response, entry.data.periods?.['1y']?.length ? 200 : 503, entry, head)
      }
      if (url.pathname === '/api/costco-prices') {
        return sendCachedJson(request, response, 200, await readFeedPayload(), head)
      }
      if (url.pathname === '/api/health') return json(response, 200, { status: 'ok' }, head)
      if (url.pathname === '/api/station-history') {
        if (head) return json(response, 405, { error: 'Usar GET para consultar el histórico.' }, true, { Allow: 'GET' })
        const result = await historyStore.get(
          Number(url.searchParams.get('province')), url.searchParams.get('station') || '',
        )
        return json(response, result.status, result.body)
      }
      if (url.pathname.startsWith('/api/')) {
        if (!MITECO_PATH_RE.test(url.pathname)) return json(response, 404, { error: 'Endpoint no disponible.' }, head)
        const clientIp = String(request.headers['x-forwarded-for'] || request.socket.remoteAddress || 'local').split(',')[0].trim()
        if (isRateLimited(clientIp)) {
          return json(response, 429, { error: 'Demasiadas solicitudes. Inténtalo de nuevo en un minuto.' }, head, { 'Retry-After': '60' })
        }
        const cacheKey = url.pathname
        const cached = proxyCache.get(cacheKey)
        const sendProxyEntry = (entry, stale = false) => {
          const payload = response.compressJson && entry.gzip ? entry.gzip : entry.raw
          response.writeHead(200, {
            'Content-Type': entry.contentType,
            'Cache-Control': stale ? 'no-cache' : 'public, max-age=60',
            'Content-Length': payload.length,
            Vary: 'Accept-Encoding',
            ...(response.compressJson && entry.gzip ? { 'Content-Encoding': 'gzip' } : {}),
            ...(stale ? { 'X-FuelSeeker-Stale': '1' } : {}),
            ...SECURITY_HEADERS,
          })
          return response.end(head ? undefined : payload)
        }
        if (cached && Date.now() - cached.ts < proxyCacheTtlMs) {
          return sendProxyEntry(cached, false)
        }
        const target = `${MITECO_BASE}${url.pathname.slice(4)}`
        let upstream
        try {
          upstream = await fetchImpl(target, { signal: AbortSignal.timeout(30000), headers: { Accept: 'application/json' } })
        } catch (fetchErr) {
          if (cached) return sendProxyEntry(cached, true)
          throw fetchErr
        }
        const contentType = upstream.headers.get('content-type') || 'application/json; charset=utf-8'
        if (upstream.ok && !head) {
          const raw = Buffer.from(await upstream.arrayBuffer())
          const gzip = raw.length > 512 ? gzipSync(raw) : null
          if (proxyCache.size >= PROXY_CACHE_MAX) {
            proxyCache.delete(proxyCache.keys().next().value)
          }
          const entry = { raw, gzip, contentType, ts: Date.now() }
          proxyCache.set(cacheKey, entry)
          return sendProxyEntry(entry, false)
        }
        // Stale-if-error: si MITECO devuelve 5xx (ej. 503) y tenemos copia previa válida, servirla.
        if (!upstream.ok && upstream.status >= 500 && cached) {
          await upstream.body?.cancel()
          return sendProxyEntry(cached, true)
        }
        response.writeHead(upstream.status, {
          'Content-Type': contentType,
          'Cache-Control': 'no-store',
          ...SECURITY_HEADERS,
        })
        if (head || !upstream.body) {
          await upstream.body?.cancel()
          return response.end()
        }
        const stream = Readable.fromWeb(upstream.body)
        stream.on('error', () => response.destroy())
        response.on('close', () => stream.destroy())
        return stream.pipe(response)
      }
      let pathname
      try {
        pathname = decodeURIComponent(url.pathname)
      } catch {
        return json(response, 400, { error: 'Ruta malformada.' }, head)
      }
      let file = resolve(dist, `.${pathname}`)
      if (file !== dist && !file.startsWith(`${dist}${sep}`)) return json(response, 403, { error: 'Ruta no permitida.' }, head)
      let info
      try { info = await stat(file) } catch (error) {
        if (error.code !== 'ENOENT') throw error
      }
      if (!info?.isFile()) {
        if (extname(pathname)) return json(response, 404, { error: 'Archivo no encontrado.' }, head)
        file = resolve(dist, 'index.html')
        info = await stat(file)
      }
      const compressed = acceptsGzip(request) && /\.(?:html|js|css|json|svg)$/.test(file)
      response.writeHead(200, {
        'Content-Type': types[extname(file)] || 'application/octet-stream',
        ...(compressed ? { 'Content-Encoding': 'gzip' } : { 'Content-Length': info.size }),
        Vary: 'Accept-Encoding',
        'Cache-Control': file.includes(`${sep}assets${sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache',
        ...SECURITY_HEADERS,
      })
      if (head) return response.end()
      const stream = createReadStream(file)
      stream.on('error', () => response.destroy())
      if (compressed) {
        const compressor = createGzip()
        compressor.on('error', () => response.destroy())
        response.on('close', () => {
          stream.destroy()
          compressor.destroy()
        })
        stream.pipe(compressor).pipe(response)
      } else {
        response.on('close', () => stream.destroy())
        stream.pipe(response)
      }
    } catch (error) {
      console.error('Petición fallida:', error.message)
      if (response.headersSent) return response.destroy()
      json(response, 502, { error: 'El servicio no está disponible temporalmente.' }, head)
    }
  })
}

export async function startApp() {
  // Fallar al arrancar si el build no existe, en lugar de servir una SPA vacía.
  await readFile(resolve(dist, 'index.html'))
  const server = createAppServer()
  const stops = process.argv.includes('--no-jobs') ? [] : [startCostcoScheduler(), startNationalScheduler()]
  server.once('close', () => stops.forEach((stop) => stop()))
  server.listen(Number(process.env.PORT || 3000), '0.0.0.0', () => {
    console.log(`Web y API disponibles en http://localhost:${server.address().port}`)
  })
  const shutdown = () => {
    const forceExit = setTimeout(() => process.exit(1), 5000)
    forceExit.unref()
    server.close(() => {
      clearTimeout(forceExit)
      process.exit(0)
    })
    server.closeIdleConnections?.()
  }
  process.once('SIGTERM', shutdown)
  process.once('SIGINT', shutdown)
  return server
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  startApp().catch((error) => { console.error(error.message); process.exitCode = 1 })
}
