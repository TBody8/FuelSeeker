import seed from '../data/costco-prices.json' with { type: 'json' }
import { FEED_KEY, madridParts, shouldRunScheduled, synchronizeFeed } from './costco-feed.js'

import { MITECO_BASE, MITECO_PATH_RE } from './shared.js'

const CACHE_TTL_SECONDS = 900 // 15 minutos (MITECO actualiza precios cada 30 min)

export default {
  async scheduled(controller, env, context) {
    const now = new Date(controller.scheduledTime)
    if (!env.COSTCO_PRICES) throw new Error('Falta el binding KV COSTCO_PRICES.')
    const previous = await env.COSTCO_PRICES.get(FEED_KEY, 'json') || seed
    if (!shouldRunScheduled(previous, now)) return
    context.waitUntil((async () => {
      const lastScheduledDate = madridParts(now).date
      // Se registra el intento incluso si Telegram falla: una consulta programada al día.
      await env.COSTCO_PRICES.put(FEED_KEY, JSON.stringify({
        ...previous, lastScheduledDate, lastAttemptAt: now.toISOString(),
      }))
      try {
        const feed = await synchronizeFeed(previous)
        await env.COSTCO_PRICES.put(FEED_KEY, JSON.stringify({ ...feed, lastScheduledDate }))
      } catch (error) {
        await env.COSTCO_PRICES.put(FEED_KEY, JSON.stringify({
          ...previous, lastScheduledDate, lastAttemptAt: now.toISOString(), lastError: error.message,
        }))
        throw error
      }
    })())
  },
  async fetch(request, env, ctx) {
    // Manejar preflight OPTIONS para CORS
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, Authorization',
          'Access-Control-Max-Age': '86400',
        },
      })
    }

    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method Not Allowed', {
        status: 405,
        headers: {
          'Access-Control-Allow-Origin': '*',
        },
      })
    }

    const url = new URL(request.url)
    if (url.pathname === '/api/costco-prices') {
      const feed = env?.COSTCO_PRICES
        ? await env.COSTCO_PRICES.get(FEED_KEY, 'json') || seed
        : { ...seed, lastError: 'Sincronización diaria pendiente: configura el binding COSTCO_PRICES.' }
      return new Response(request.method === 'HEAD' ? null : JSON.stringify(feed), {
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'no-store',
        },
      })
    }
    if (url.pathname !== '/api' && !url.pathname.startsWith('/api/')) {
      return new Response(JSON.stringify({ error: 'Not Found' }), {
        status: 404,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Content-Type': 'application/json',
        },
      })
    }

    // Validar ruta contra allowlist case-insensitive (bloquea listado nacional y path traversal)
    const targetPath = url.pathname.replace(/^\/api\/?/, '')
    const normalizedPath = targetPath.replace(/^\/+|\/+$/g, '')
    if (/^estacionesterrestres$/i.test(normalizedPath)) {
      return new Response(
        JSON.stringify({ error: 'Endpoint nacional completo bloqueado. Filtra por provincia o municipio.' }),
        {
          status: 403,
          headers: {
            'Access-Control-Allow-Origin': '*',
            'Content-Type': 'application/json',
          },
        },
      )
    }
    if (!MITECO_PATH_RE.test(url.pathname)) {
      return new Response(JSON.stringify({ error: 'Endpoint no disponible.' }), {
        status: 404,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Content-Type': 'application/json',
        },
      })
    }

    const targetUrl = `${MITECO_BASE}/${targetPath}${url.search}`

    // 1. Consultar la caché de Cloudflare Edge
    const cache = caches.default
    let response = await cache.match(request)

    if (response) {
      // Cabecera indicando hit de caché
      const cachedHeaders = new Headers(response.headers)
      cachedHeaders.set('X-FuelSeeker-Cache', 'HIT')
      cachedHeaders.set('Access-Control-Allow-Origin', '*')
      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers: cachedHeaders,
      })
    }

    // 2. Si no está en caché, consultar al servidor del MITECO
    try {
      const apiResponse = await fetch(targetUrl, {
        method: request.method,
        headers: {
          'Accept': 'application/json',
          'User-Agent': 'FuelSeeker-App/1.0',
        },
      })

      if (!apiResponse.ok) {
        return new Response(apiResponse.body, {
          status: apiResponse.status,
          headers: {
            'Access-Control-Allow-Origin': '*',
            'Content-Type': apiResponse.headers.get('Content-Type') || 'text/plain; charset=utf-8',
          },
        })
      }

      // 3. Crear respuesta con cabeceras de compresión y caché Edge
      const responseHeaders = new Headers(apiResponse.headers)
      responseHeaders.set('Access-Control-Allow-Origin', '*')
      responseHeaders.set('Cache-Control', `public, max-age=${CACHE_TTL_SECONDS}, s-maxage=${CACHE_TTL_SECONDS}`)
      responseHeaders.set('X-FuelSeeker-Cache', 'MISS')

      response = new Response(apiResponse.body, {
        status: apiResponse.status,
        statusText: apiResponse.statusText,
        headers: responseHeaders,
      })

      // Guardar en la caché Edge de Cloudflare (solo peticiones GET)
      if (request.method === 'GET') {
        const putPromise = cache.put(request, response.clone())
        if (ctx?.waitUntil) ctx.waitUntil(putPromise)
        else await putPromise
      }

      return response
    } catch {
      return new Response(
        JSON.stringify({ error: 'Error conectando con la API del Ministerio' }),
        {
          status: 502,
          headers: {
            'Access-Control-Allow-Origin': '*',
            'Content-Type': 'application/json',
          },
        },
      )
    }
  },
}
