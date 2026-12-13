import '../helpers/tsResolveHook.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createAppServer } from '../../server/app.js'
import { emptyFeed, madridTimestamp, parseTelegramPage } from '../../server/costco-feed.js'
import worker from '../../server/cloudflare-worker.js'

const { applyCostcoFeed } = await import('../../src/services/costcoService.ts')
const { withCurrentStationPrice } = await import('../../src/services/stationHistoryService.ts')
const { fetchJson } = await import('../../src/services/api.ts')

function telegramMessage(id, text) {
  return `<div data-post="costco_gasolineras/${id}"><div class="tgme_widget_message_text js-message_text">${text.replaceAll('\n', '<br/>')}</div></div>`
}

test('Telegram: una estación nueva no mapeada NO sobrescribe los precios de la estación anterior', () => {
  const html = telegramMessage(
    2500,
    `PRECIOS COMBUSTIBLE SOCIOS
Actualización: 15/11/2026 10:00
ZARAGOZA · Zaragoza
Diesel Plus · 1.610 €
Gas95 E5 Plus · 1.310 €
VALENCIA · Valencia
Diesel Plus · 1.999 €
Gas95 E5 Plus · 1.888 €`,
  )
  const parsed = parseTelegramPage(html)
  assert.equal(parsed.rejected.length, 0)
  assert.equal(parsed.records.length, 1)
  assert.equal(parsed.records[0].stationId, '16078')
  assert.equal(parsed.records[0].priceDieselA, 1.61)
  assert.equal(parsed.records[0].priceGasoline95, 1.31)
})

test('madridTimestamp: resuelve correctamente horario de invierno (CET +1) y verano (CEST +2)', () => {
  assert.equal(madridTimestamp(15, 1, 2026, 10, 0), '2026-01-15T09:00:00.000Z')
  assert.equal(madridTimestamp(15, 7, 2026, 10, 0), '2026-07-15T08:00:00.000Z')
  // Cambio a verano (29/03/2026 03:30 CEST = 01:30Z)
  assert.equal(madridTimestamp(29, 3, 2026, 3, 30), '2026-03-29T01:30:00.000Z')
})

test('applyCostcoFeed: ordena por timestamp numérico incluso con offsets ISO distintos (+02:00 vs Z)', () => {
  const feed = {
    ...emptyFeed(),
    records: [
      {
        stationId: '13253',
        messageId: 100,
        publishedAt: '2026-07-15T10:30:00+02:00', // 08:30Z (más antiguo)
        sourceUrl: 'https://t.me/costco_gasolineras/100',
        priceGasoline95: 1.5,
        priceDieselA: 1.6,
      },
      {
        stationId: '13253',
        messageId: 101,
        publishedAt: '2026-07-15T09:00:00.000Z', // 09:00Z (más reciente aunque string '09' < '10')
        sourceUrl: 'https://t.me/costco_gasolineras/101',
        priceGasoline95: 1.35,
        priceDieselA: 1.45,
      },
    ],
  }
  const [station] = applyCostcoFeed([{ id: '13253', priceGasoline95: 1.8, priceDieselA: 1.9 }], feed)
  assert.equal(station.priceGasoline95, 1.35)
  assert.equal(station.priceDieselA, 1.45)
})

test('withCurrentStationPrice: añade el punto de hoy sin duplicarlo', () => {
  const station = { id: '1', priceGasoline95: 1.45, priceDieselA: 1.55 }
  const first = withCurrentStationPrice([{ date: '01-01-2026', priceGasoline95: 1.4, priceDieselA: 1.5 }], station)
  assert.equal(first.length, 2)
  assert.equal(first.at(-1).priceGasoline95, 1.45)
  const second = withCurrentStationPrice(first, { ...station, priceGasoline95: 1.49 })
  assert.equal(second.length, 2)
  assert.equal(second.at(-1).priceGasoline95, 1.49)
})

test('server/app.js: ETag 304 en feeds cacheados, 400 en ruta malformada, Allow en HEAD histórico y cabeceras de seguridad', async () => {
  const server = createAppServer()
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}`
  try {
    const first = await fetch(`${base}/api/costco-prices`)
    assert.equal(first.status, 200)
    const etag = first.headers.get('etag')
    assert.ok(etag, 'Debe devolver ETag en /api/costco-prices')
    assert.equal(first.headers.get('x-frame-options'), 'DENY')
    assert.equal(first.headers.get('referrer-policy'), 'strict-origin-when-cross-origin')

    const second = await fetch(`${base}/api/costco-prices`, { headers: { 'If-None-Match': etag } })
    assert.equal(second.status, 304)

    const malformed = await fetch(`${base}/%ZZ`)
    assert.equal(malformed.status, 400)

    const headHistory = await fetch(`${base}/api/station-history?province=28&station=13253`, { method: 'HEAD' })
    assert.equal(headHistory.status, 405)
    assert.equal(headHistory.headers.get('allow'), 'GET')
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
})

test('cloudflare-worker.js: bloquea EstacionesTerrestres sin distinguir mayúsculas y rechaza rutas fuera de allowlist', async () => {
  const blocked = await worker.fetch(new Request('https://example.com/api/estacionesterrestres'), {})
  assert.equal(blocked.status, 403)
  const unknown = await worker.fetch(new Request('https://example.com/api/RutaDesconocida/123'), {})
  assert.equal(unknown.status, 404)
})

test('fetchJson: soporta AbortSignal ya abortado y cabeceras Headers sin errores', async () => {
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(
    fetchJson('/Listados/Provincias', { signal: controller.signal, headers: new Headers({ 'X-Test': '1' }) }),
    { name: 'AbortError' },
  )
})

test('server/app.js: stale-if-error sirve caché previa con X-FuelSeeker-Stale cuando MITECO cae con 503', async () => {
  let call = 0
  const server = createAppServer({
    proxyCacheTtlMs: 0,
    fetchImpl: async () => {
      call += 1
      if (call === 1) {
        return Response.json({ ResultadoConsulta: 'OK', ListaEESSPrecio: [{ IDEESS: '123' }] })
      }
      return new Response('Service Unavailable', { status: 503, headers: { 'Content-Type': 'text/html' } })
    },
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}`
  try {
    const first = await fetch(`${base}/api/EstacionesTerrestres/FiltroProvincia/28`)
    assert.equal(first.status, 200)
    assert.equal(first.headers.get('x-fuelseeker-stale'), null)

    const second = await fetch(`${base}/api/EstacionesTerrestres/FiltroProvincia/28`)
    assert.equal(second.status, 200)
    assert.equal(second.headers.get('x-fuelseeker-stale'), '1')
    const body = await second.json()
    assert.equal(body.ListaEESSPrecio[0].IDEESS, '123')
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
})
