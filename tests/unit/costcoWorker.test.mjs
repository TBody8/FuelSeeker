import test from 'node:test'
import assert from 'node:assert/strict'
import worker from '../../server/cloudflare-worker.js'
import { emptyFeed, FEED_KEY } from '../../server/costco-feed.js'

function storage(initial) {
  let value = JSON.stringify(initial)
  return {
    async get(key) { assert.equal(key, FEED_KEY); return JSON.parse(value) },
    async put(key, next) { assert.equal(key, FEED_KEY); value = next },
  }
}

test('Worker: GET solo lee almacenamiento; cron consulta Telegram una vez a las 23h Madrid', async () => {
  const original = globalThis.fetch
  let requests = 0
  const env = { COSTCO_PRICES: storage(emptyFeed()) }
  globalThis.fetch = async () => {
    requests++
    return new Response(`<div data-post="costco_gasolineras/2000"><div class="tgme_widget_message_text js-message_text">
      PRECIOS COMBUSTIBLE SOCIOS<br/>Actualización: 16/11/2026 10:04<br/>
      GETAFE · Madrid<br/>Diesel Plus · 1.639 €<br/>Gas95 E5 Plus · 1.389 €
      </div></div>`)
  }
  try {
    const request = new Request('https://example.com/api/costco-prices')
    assert.equal((await worker.fetch(request, env)).status, 200)
    assert.equal(requests, 0)
    const tasks = []
    const ctx = { waitUntil: (task) => tasks.push(task) }
    await worker.scheduled({ scheduledTime: Date.parse('2026-11-16T21:00:00Z') }, env, ctx)
    assert.equal(requests, 0, 'El disparo de las 22h locales no consulta Telegram')
    await worker.scheduled({ scheduledTime: Date.parse('2026-11-16T22:00:00Z') }, env, ctx)
    await Promise.all(tasks)
    assert.equal(requests, 1)
    await worker.scheduled({ scheduledTime: Date.parse('2026-11-16T22:05:00Z') }, env, ctx)
    assert.equal(requests, 1, 'No repite el intento diario')
    const result = await (await worker.fetch(request, env)).json()
    assert.equal(result.records[0].priceGasoline95, 1.389)
    assert.equal(result.lastScheduledDate, '2026-11-16')
    assert.equal(requests, 1, 'Los visitantes no fuerzan peticiones a Telegram')
  } finally { globalThis.fetch = original }
})

test('Worker: un fallo conserva los precios y registra la fecha del intento sin reintentar ese día', async () => {
  const original = globalThis.fetch
  const previous = { ...emptyFeed(), records: [{ stationId: '13253', priceGasoline95: 1.389 }] }
  const env = { COSTCO_PRICES: storage(previous) }
  globalThis.fetch = async () => new Response('', { status: 503 })
  const tasks = []
  try {
    await worker.scheduled({ scheduledTime: Date.parse('2026-11-16T22:00:00Z') }, env, { waitUntil: task => tasks.push(task) })
    await assert.rejects(tasks[0], /503/)
    const saved = await env.COSTCO_PRICES.get(FEED_KEY)
    assert.deepEqual(saved.records, previous.records)
    assert.equal(saved.lastScheduledDate, '2026-11-16')
    assert.match(saved.lastError, /503/)
  } finally { globalThis.fetch = original }
})
