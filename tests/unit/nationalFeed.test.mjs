import '../helpers/tsResolveHook.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { nationalDates, synchronizeNational, emptyNationalFeed, shouldRunNational } from '../../server/national-feed.js'
const { validateNationalFeed, readNationalCache, saveNationalCache } = await import('../../src/services/nationalService.ts')

const initialDate = new Date('2026-11-15T12:00:00Z')
function snapshotFetcher(calls, failedDate) {
  return async (url) => {
    calls.push(url)
    if (failedDate && url.includes(failedDate)) return new Response('', { status: 503 })
    const prices = url.endsWith('/1') ? ['1,400', '1,600'] : ['1,700', '1,900']
    return Response.json({
      ResultadoConsulta: 'OK',
      ListaEESSPrecio: [...prices.map((PrecioProducto) => ({ PrecioProducto })), { PrecioProducto: '' }, { PrecioProducto: '-1,000' }],
    })
  }
}

test('Nacional: fechas de calendario fijas; solo cambia el punto reciente de un día a otro', () => {
  const first = nationalDates(initialDate)
  const next = nationalDates(new Date('2026-11-16T12:00:00Z'))
  assert.equal(first['1y'][0], '14-11-2026')
  assert.equal(first['1y'].length, 13)
  assert.equal(first['5y'].length, 21)
  assert.equal(first['5y'].at(-1), '01-10-2021')
  assert.deepEqual(first['1y'].slice(1), next['1y'].slice(1))
  assert.deepEqual(first['5y'].slice(1), next['5y'].slice(1))
  const yearChange = nationalDates(new Date('2027-01-01T01:00:00Z'))
  assert.equal(yearChange['1y'][0], '31-12-2026')
  assert.equal(yearChange['1y'][1], '01-12-2026')
})

test('Nacional: medias oficiales, caché reutilizable, cero consultas al repetir y dos al día siguiente', async () => {
  const calls = []
  const fetchSnapshot = snapshotFetcher(calls)
  const result = await synchronizeNational(emptyNationalFeed(), {}, { now: initialDate, fetchSnapshot })
  validateNationalFeed(result.feed)
  assert.equal(calls.length, 60)
  assert.equal(result.feed.periods['1y'][0].avgGasoline95, 1.5)
  assert.ok(Math.abs(result.feed.periods['1y'][0].avgDieselA - 1.8) < 1e-12)
  assert.equal(result.feed.periods['1y'][0].stationCount, 2)
  calls.length = 0
  await synchronizeNational(result.feed, result.snapshots, { now: initialDate, fetchSnapshot })
  assert.equal(calls.length, 0)
  const next = await synchronizeNational(result.feed, result.snapshots, { now: new Date('2026-11-16T12:00:00Z'), fetchSnapshot })
  assert.equal(calls.length, 2)
  assert.equal(next.feed.periods['1y'][0].date, '15-11-2026')
  assert.equal(next.feed.periods['5y'][0].date, '15-11-2026')
})

test('Nacional: un fallo conserva el último punto conocido y avisa sin inventar la fecha nueva', async () => {
  const initial = await synchronizeNational(emptyNationalFeed(), {}, { now: initialDate, fetchSnapshot: snapshotFetcher([]) })
  const result = await synchronizeNational(initial.feed, initial.snapshots, {
    now: new Date('2026-11-16T12:00:00Z'), fetchSnapshot: snapshotFetcher([], '15-11-2026'),
  })
  assert.equal(result.feed.periods['1y'][0].date, '14-11-2026')
  assert.equal(result.feed.periods['5y'][0].date, '14-11-2026')
  assert.deepEqual(result.feed.missingDates, ['15-11-2026'])
  assert.ok(result.feed.lastError)
  await assert.rejects(synchronizeNational(emptyNationalFeed(), {}, {
    now: initialDate, fetchSnapshot: async () => new Response('', { status: 503 }),
  }), /conserva la serie anterior/)
})

test('Nacional: programador a las 06h Madrid con horario de verano/invierno y un intento diario', () => {
  const feed = emptyNationalFeed()
  assert.ok(shouldRunNational(feed, new Date('2026-11-15T05:00:00Z')))
  assert.ok(shouldRunNational(feed, new Date('2026-07-15T04:00:00Z')))
  assert.equal(shouldRunNational(feed, new Date('2026-11-15T04:00:00Z')), false)
  assert.equal(shouldRunNational({ ...feed, lastScheduledDate: '2026-11-15' }, new Date('2026-11-15T05:10:00Z')), false)
})

test('Nacional: la caché precalculada sobrevive a la purga de las cachés antiguas de estaciones', async () => {
  const previousWindow = globalThis.window
  const previousStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const values = new Map()
  const storage = {
    get length() { return values.size },
    key: (index) => [...values.keys()][index] ?? null,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  }
  globalThis.window = { localStorage: storage }
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: storage })
  try {
    const { feed } = await synchronizeNational(emptyNationalFeed(), {}, {
      now: initialDate, fetchSnapshot: snapshotFetcher([]),
    })
    saveNationalCache(feed)
    await import('../../src/services/stationsService.ts')
    assert.deepEqual(readNationalCache(), feed)
  } finally {
    if (previousWindow === undefined) delete globalThis.window
    else globalThis.window = previousWindow
    if (previousStorage === undefined) delete globalThis.localStorage
    else Object.defineProperty(globalThis, 'localStorage', previousStorage)
  }
})
