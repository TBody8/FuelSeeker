import '../helpers/tsResolveHook.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fetchSharedStationHistory } from '../../src/services/stationHistoryService.ts'

const station = { id: '9001', provinceId: 28 }
const body = {
  data: [{ date: '15-11-2026', priceGasoline95: 1.459, priceDieselA: null }],
  done: 26, total: 26, missingDates: [],
}

test('Cliente histórico: solo consulta serie compacta, transmite progreso y respeta null', async () => {
  const original = globalThis.fetch
  const requested = []
  globalThis.fetch = async (url) => {
    requested.push(url)
    return Response.json(body)
  }
  try {
    let progress
    const result = await fetchSharedStationHistory(station, undefined, (done, total) => { progress = [done, total] })
    assert.deepEqual(result, body)
    assert.deepEqual(progress, [26, 26])
    assert.deepEqual(requested, ['/api/station-history?province=28&station=9001'])
  } finally { globalThis.fetch = original }
})

test('Cliente histórico: cancela la espera 202 sin iniciar descargas provinciales', async () => {
  const original = globalThis.fetch
  const controller = new AbortController()
  globalThis.fetch = async () => Response.json({ ...body, done: 2 }, { status: 202 })
  try {
    await assert.rejects(fetchSharedStationHistory(station, controller.signal, () => controller.abort()), /abort/i)
  } finally { globalThis.fetch = original }
})

test('Cliente histórico: errores y respuestas inválidas no se convierten en gráficos vacíos', async () => {
  const original = globalThis.fetch
  try {
    globalThis.fetch = async () => new Response('', { status: 429 })
    await assert.rejects(fetchSharedStationHistory(station), /otras provincias/)
    globalThis.fetch = async () => new Response('', { status: 503 })
    await assert.rejects(fetchSharedStationHistory(station), /No se pudo preparar/)
    globalThis.fetch = async () => Response.json({ ...body, data: [{ ...body.data[0], priceGasoline95: 0 }] })
    await assert.rejects(fetchSharedStationHistory(station), /inválida/)
  } finally { globalThis.fetch = original }
})
