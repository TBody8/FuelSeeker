import '../helpers/tsResolveHook.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { adjustCostcoStations } from '../../src/utils/costcoPricing.ts'

const { parsePrice, validateMitecoResponse } = await import('../../src/services/transformers.ts')
const { sampleNationalDates } = await import('../../src/services/historicalService.ts')

test('Costco con precio oficial null preserva null y no inventa precio', () => {
  const stations = [
    {
      id: '15062',
      postalCode: '28232',
      address: 'CALLE LONDRES 1',
      schedule: '24H',
      lat: 40.5234,
      lng: -3.8912,
      municipality: 'LAS ROZAS DE MADRID',
      municipalityId: 28115,
      province: 'MADRID',
      provinceId: 28,
      brand: 'COSTCO',
      priceGasoline95: null, // No vende o sin precio oficial
      priceDieselA: 1.299,
    },
    {
      id: '9001',
      postalCode: '28230',
      address: 'CARRETERA CORUÑA KM 18',
      schedule: '24H',
      lat: 40.5210,
      lng: -3.8900,
      municipality: 'LAS ROZAS DE MADRID',
      municipalityId: 28115,
      province: 'MADRID',
      provinceId: 28,
      brand: 'REPSOL',
      priceGasoline95: 1.459,
      priceDieselA: 1.359,
    },
  ]

  const adjusted = adjustCostcoStations(stations)
  const costco = adjusted.find((s) => s.id === '15062')

  assert.ok(costco, 'Costco station must exist in output')
  assert.strictEqual(
    costco.priceGasoline95,
    null,
    `El precio oficial null de Gasolina 95 debe preservarse como null; se obtuvo: ${costco.priceGasoline95}`,
  )
})

test('parsePrice rechaza cero, negativos, vacíos y acepta coma decimal', () => {
  assert.strictEqual(parsePrice('0,000'), null)
  assert.strictEqual(parsePrice('0'), null)
  assert.strictEqual(parsePrice('-1,200'), null)
  assert.strictEqual(parsePrice(''), null)
  assert.strictEqual(parsePrice(null), null)
  assert.strictEqual(parsePrice('1,459'), 1.459)
})

test('validateMitecoResponse rechaza ResultadoConsulta !== "OK" y payloads inválidos', () => {
  assert.throws(
    () =>
      validateMitecoResponse({
        Fecha: '01/01/2026 12:00:00',
        ListaEESSPrecio: [],
        Nota: 'Error',
        ResultadoConsulta: 'ERROR',
      }),
    /Error en consulta del Ministerio/i,
  )

  assert.throws(() => validateMitecoResponse(null), /inválida o vacía/i)
  assert.throws(
    () => validateMitecoResponse({ ResultadoConsulta: 'OK' }),
    /no contiene la lista esperada/i,
  )

  assert.doesNotThrow(() =>
    validateMitecoResponse({
      Fecha: '01/01/2026 12:00:00',
      ListaEESSPrecio: [],
      Nota: 'OK',
      ResultadoConsulta: 'OK',
    }),
  )
})

test('sampleNationalDates("1y") devuelve 13 fechas y sampleNationalDates("5y") devuelve 21 fechas cubriendo 60 meses', () => {
  const anchor = new Date(2026, 10, 14) // 14-11-2026

  const dates1y = sampleNationalDates('1y', anchor)
  assert.strictEqual(dates1y.length, 13, `Se esperaban 13 fechas para 1y, se obtuvieron ${dates1y.length}`)
  assert.strictEqual(dates1y[0], '14-11-2026')
  assert.strictEqual(dates1y[12], '14-11-2025')

  const dates5y = sampleNationalDates('5y', anchor)
  assert.strictEqual(dates5y.length, 21, `Se esperaban 21 fechas para 5y, se obtuvieron ${dates5y.length}`)
  assert.strictEqual(dates5y[0], '14-11-2026')
  assert.strictEqual(dates5y[20], '14-11-2021') // 20 * 3 meses = 60 meses exactos
})
