import '../helpers/tsResolveHook.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { adjustCostcoStations } from '../../src/utils/costcoPricing.ts'
import { transformStations } from '../../src/services/transformers.ts'
import {
  fetchStationHistory, fetchNationalAverages, withCurrentStationPrice,
} from '../../src/services/historicalService.ts'

function snapshot(gas = '1,400', diesel = '1,300') {
  const base = {
    IDProvincia: '28', Municipio: 'MADRID', Latitud: '40,4168',
    'Longitud (WGS84)': '-3,7038',
  }
  return [
    { ...base, IDEESS: '13253', Rótulo: 'COSTCO', 'Precio Gasolina 95 E5': '1,600', 'Precio Gasoleo A': '1,500' },
    { ...base, IDEESS: '9001', Rótulo: 'REPSOL', 'Precio Gasolina 95 E5': gas, 'Precio Gasoleo A': diesel },
  ]
}

test('Costco: mismo cálculo para ambos productos, sin descuento duplicado ni cambios en competidores', () => {
  const raw = transformStations(snapshot())
  const adjusted = adjustCostcoStations(raw)
  assert.equal(adjusted[0].priceGasoline95, 1.390)
  assert.equal(adjusted[0].priceDieselA, 1.290)
  assert.equal(raw[0].priceGasoline95, 1.600)
  assert.strictEqual(adjusted[1], raw[1])
  assert.deepEqual(adjustCostcoStations(adjusted), adjusted)
  const alone = adjustCostcoStations([raw[0]])[0]
  assert.equal(alone.priceGasoline95, 1.432)
  assert.equal(alone.priceDieselA, 1.335)
})

test('Costco: histórico usa el mercado de cada fecha, conserva fechas válidas y termina con el precio de tarjeta', async () => {
  const originalFetch = globalThis.fetch
  const target = adjustCostcoStations(transformStations(snapshot()))[0]
  const dates = ['12-10-2025', '13-10-2025', '14-10-2025']
  let fail = true
  const requested = []
  globalThis.fetch = async (url) => {
    requested.push(String(url))
    if (String(url).includes(dates[1]) && fail) return new Response('', { status: 503 })
    const rows = String(url).includes(dates[0]) ? snapshot('1,200', '1,100') : snapshot('1,300', '1,200')
    return Response.json({ ResultadoConsulta: 'OK', ListaEESSPrecio: rows })
  }
  try {
    const history = await fetchStationHistory(target, dates)
    assert.equal(history.length, 2)
    assert.equal(history[0].priceGasoline95, 1.190)
    assert.equal(history[0].priceDieselA, 1.090)
    assert.equal(history[1].priceGasoline95, 1.290)
    const series = withCurrentStationPrice(history, target, new Date(2025, 9, 15))
    assert.equal(series.at(-1).priceGasoline95, target.priceGasoline95)
    assert.equal(series.at(-1).priceDieselA, target.priceDieselA)
    fail = false
    requested.length = 0
    const retried = await fetchStationHistory(target, dates)
    assert.equal(retried.length, 3)
    assert.equal(requested.length, 1, 'Reintenta solo la fecha que faltaba')
    assert.ok(requested[0].includes(dates[1]))
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('Nacional: conserva muestras válidas ante un fallo sin aplicar estimaciones Costco', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (url) => {
    if (String(url).includes('16-10-2025')) return new Response('', { status: 503 })
    return Response.json({
      ResultadoConsulta: 'OK',
      ListaEESSPrecio: snapshot().map((s) => ({ ...s, PrecioProducto: '1,600' })),
    })
  }
  try {
    const result = await fetchNationalAverages(['15-10-2025', '16-10-2025'])
    assert.equal(result.length, 1)
    assert.equal(result[0].avgGasoline95, 1.600)
    assert.equal(result[0].avgDieselA, 1.600)
  } finally {
    globalThis.fetch = originalFetch
  }
})
