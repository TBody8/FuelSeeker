import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import { Readable } from 'node:stream'
import { createGzip, gzipSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { extname, resolve, sep } from 'node:path'
import { readFeed, startCostcoScheduler } from './costco-local.js'
import { readNationalFeed, startNationalScheduler } from './national-local.js'
import { stationHistoryStore } from './station-history.js'

const dist = fileURLToPath(new URL('../dist', import.meta.url))
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.jpg': 'image/jpeg',
}
const mitecoPath = /^\/api\/(?:Listados\/(?:Provincias|MunicipiosPorProvincia\/\d+)|EstacionesTerrestres\/Filtro(?:Provincia|Municipio)\/\d+|EstacionesTerrestresHist\/FiltroProvincia\/\d{2}-\d{2}-\d{4}\/\d+)\/?$/

function acceptsGzip(request) {
  return String(request.headers['accept-encoding'] || '').split(',').some((part) =>
    part.trim().split(';')[0] === 'gzip' && !/;\s*q=0(?:\.0*)?\s*$/.test(part))
}

function json(response, status, data, head = false) {
  const body = Buffer.from(JSON.stringify(data))
  const compressed = response.compressJson && body.length > 512
  const payload = compressed ? gzipSync(body) : body
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
    'Content-Length': payload.length, Vary: 'Accept-Encoding',
    ...(compressed ? { 'Content-Encoding': 'gzip' } : {}),
  })
  response.end(head ? undefined : payload)
}

export function createAppServer({ historyStore = stationHistoryStore } = {}) {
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
        const feed = await readNationalFeed()
        return json(response, feed.periods['1y'].length ? 200 : 503, feed, head)
      }
      if (url.pathname === '/api/costco-prices') return json(response, 200, await readFeed(), head)
      if (url.pathname === '/api/health') return json(response, 200, { status: 'ok' }, head)
      if (url.pathname === '/api/station-history') {
        if (head) return json(response, 405, { error: 'Usar GET para consultar el histórico.' }, true)
        const result = await historyStore.get(
          Number(url.searchParams.get('province')), url.searchParams.get('station') || '',
        )
        return json(response, result.status, result.body)
      }
      if (url.pathname.startsWith('/api/')) {
        if (!mitecoPath.test(url.pathname)) return json(response, 404, { error: 'Endpoint no disponible.' }, head)
        const target = `https://sedeaplicaciones.minetur.gob.es/ServiciosRESTCarburantes/PreciosCarburantes${url.pathname.slice(4)}`
        const upstream = await fetch(target, { signal: AbortSignal.timeout(30000), headers: { Accept: 'application/json' } })
        response.writeHead(upstream.status, {
          'Content-Type': upstream.headers.get('content-type') || 'application/json; charset=utf-8',
          'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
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
      const pathname = decodeURIComponent(url.pathname)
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
        'X-Content-Type-Options': 'nosniff',
      })
      if (head) return response.end()
      const stream = createReadStream(file)
      stream.on('error', () => response.destroy())
      if (compressed) {
        const compressor = createGzip()
        compressor.on('error', () => response.destroy())
        stream.pipe(compressor).pipe(response)
      } else stream.pipe(response)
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
  const shutdown = () => server.close(() => process.exit(0))
  process.once('SIGTERM', shutdown)
  process.once('SIGINT', shutdown)
  return server
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  startApp().catch((error) => { console.error(error.message); process.exitCode = 1 })
}
