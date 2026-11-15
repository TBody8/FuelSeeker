import '../helpers/tsResolveHook.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { emptyFeed, parseTelegramPage, shouldRunScheduled, synchronizeFeed } from '../../server/costco-feed.js'
const { applyCostcoFeed, costcoDailyHistory, validateCostcoFeed } = await import('../../src/services/costcoService.ts')

function message(id, text, time = '2026-11-13T09:04:00+00:00') {
  return `<div data-post="costco_gasolineras/${id}"><div class="tgme_widget_message_text js-message_text">${text.replaceAll('\n', '<br/>')}</div><time datetime="${time}"></time></div>`
}

const currentText = `PRECIOS COMBUSTIBLE SOCIOS
Actualización: 13/11/2026 10:04
SESTAO · Bizkaia
Diesel Plus · 1.629 €
Gas95 E5 Plus · 1.379 €
Gas98 E5 Plus · 1.639 €
GETAFE · Madrid
Diesel Plus · 1.639 €
Gas95 E5 Plus · 1.389 €
ROZAS DE MADRID (LAS) · Madrid
Diesel Plus · 1.765 €
Gas95 E5 Plus · 1.425 €
MÁLAGA · Málaga
Diesel Plus · 1.655 €
Gas95 E5 Plus · 1.529 €
SEVILLA · Sevilla
Diesel Plus · 1.619 €
Gas95 E5 Plus · 1.339 €
ZARAGOZA · Zaragoza
Diesel Plus · 1.629 €
Gas95 E5 Plus · 1.305 €`

test('Telegram: extrae exactamente los seis pares de la publicación de referencia; ignora Gas98', () => {
  const { records, rejected } = parseTelegramPage(message(1384, currentText))
  assert.equal(records.length, 6)
  assert.deepEqual(rejected, [])
  assert.deepEqual(records.map((r) => [r.stationId, r.priceGasoline95, r.priceDieselA]), [
    ['15158', 1.379, 1.629], ['13253', 1.389, 1.639], ['15062', 1.425, 1.765],
    ['16542', 1.529, 1.655], ['14117', 1.339, 1.619], ['16078', 1.305, 1.629],
  ])
  assert.equal(records[0].publishedAt, '2026-11-13T09:04:00.000Z')
})

test('Telegram: formatos antiguos, mayúsculas, coma decimal y precio socio antes de paréntesis', () => {
  const old = `Precios Gasolina COSTCO 25/09/2023
Sestao, BIZKAIA
Diesel: 1.579 (1.974)
Gas95 E5: 1.639 (2.049)
Gas98 E5: 1.709 (2.136)`
  const parsed = parseTelegramPage(message(5, old, '2023-09-25T07:00:00+00:00'))
  assert.equal(parsed.records[0].priceDieselA, 1.579)
  assert.equal(parsed.records[0].priceGasoline95, 1.639)
  const updated = parseTelegramPage(message(8, 'Precios Combustible SOCIOS\nActualización: 02/01/2026 11:00\nGetafe, MADRID\nDiesel: 1,225\nGas95 E5: 1,279'))
  assert.equal(updated.records[0].priceGasoline95, 1.279)
})

test('Telegram: rechaza mensajes incompletos o precios inválidos sin guardar medias publicaciones', () => {
  assert.equal(parseTelegramPage(message(1, currentText.replace('Gas95 E5 Plus · 1.389 €', 'Gas95 E5 Plus · ???'))).records.length, 0)
  assert.equal(parseTelegramPage(message(2, currentText.replace('1.389 €', '99.389 €'))).rejected.length, 1)
})

test('23:00 Madrid: solo una consulta en invierno y verano, no en el otro disparo UTC', () => {
  const feed = emptyFeed()
  assert.equal(shouldRunScheduled(feed, new Date('2026-11-15T22:00:00Z')), true)
  assert.equal(shouldRunScheduled(feed, new Date('2026-11-15T21:00:00Z')), false)
  assert.equal(shouldRunScheduled(feed, new Date('2026-07-15T21:00:00Z')), true)
  assert.equal(shouldRunScheduled(feed, new Date('2026-07-15T22:00:00Z')), false)
  assert.equal(shouldRunScheduled({ ...feed, lastScheduledDate: '2026-11-15' }, new Date('2026-11-15T22:01:00Z')), false)
})

test('Sincronización: página conocida termina la consulta diaria, sin duplicados; errores no alteran datos', async () => {
  const previous = { ...emptyFeed(), records: parseTelegramPage(message(1384, currentText)).records }
  let requests = 0
  const next = await synchronizeFeed(previous, {
    pageDelayMs: 0,
    fetchPage: async () => {
      requests++
      return new Response(message(1384, currentText) + '<a href="/s/costco_gasolineras?before=1365" class="tme_messages_more">')
    },
  })
  assert.equal(requests, 1)
  assert.equal(next.records.length, 6)
  await assert.rejects(synchronizeFeed(previous, { fetchPage: async () => new Response('', { status: 503 }) }), /503/)
  assert.equal(previous.records.length, 6)
})

test('Histórico diario: último mensaje del día y precio actual idénticos; sin un punto ficticio de hoy', () => {
  const records = parseTelegramPage(message(1384, currentText)).records
  const older = { ...records.find((r) => r.stationId === '13253'), messageId: 1383, sourceUrl: 'https://t.me/costco_gasolineras/1383', priceGasoline95: 1.4, publishedAt: '2026-11-13T08:00:00Z' }
  const feed = { ...emptyFeed(), records: [...records, older] }
  validateCostcoFeed(feed)
  const station = { id: '13253', priceGasoline95: 1.543, priceDieselA: 1.821 }
  const adjusted = applyCostcoFeed([station], feed)[0]
  const history = costcoDailyHistory(feed, station.id)
  assert.equal(history.length, 1)
  assert.equal(history[0].date, '13-11-2026')
  assert.equal(history[0].priceGasoline95, adjusted.priceGasoline95)
  assert.equal(history[0].priceDieselA, adjusted.priceDieselA)
  assert.equal(adjusted.priceBasis, 'costco-telegram')
})

test('Archivo importado: conserva los seis precios de la publicación real de referencia 1384', async () => {
  const feed = JSON.parse(await readFile(new URL('../../data/costco-prices.json', import.meta.url), 'utf8'))
  validateCostcoFeed(feed)
  const expected = parseTelegramPage(message(1384, currentText)).records
  for (const record of expected) {
    const actual = feed.records.find((r) => r.stationId === record.stationId && r.messageId === record.messageId)
    assert.equal(actual.messageId, record.messageId)
    assert.equal(actual.priceGasoline95, record.priceGasoline95)
    assert.equal(actual.priceDieselA, record.priceDieselA)
  }
  assert.ok(feed.historyComplete)
})
