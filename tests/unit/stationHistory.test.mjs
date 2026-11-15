import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createStationHistoryStore, stationHistoryDates, compactHistorySnapshot } from '../../server/station-history.js'

const initial = new Date('2026-11-16T12:00:00Z')
const snapshot = () => ({
  ResultadoConsulta: 'OK',
  ListaEESSPrecio: [
    { IDEESS: '9001', 'Precio Gasolina 95 E5': '1,459', 'Precio Gasoleo A': '1,359', Dirección: 'No almacenar' },
    { IDEESS: '9002', 'Precio Gasolina 95 E5': '', 'Precio Gasoleo A': '0,000' },
  ],
})

test('Históricos compartidos: 26 fechas fijas, cambio de día reutiliza 25 fechas', () => {
  const dates = stationHistoryDates(initial)
  const next = stationHistoryDates(new Date('2026-11-17T12:00:00Z'))
  assert.equal(dates.length, 26)
  assert.equal(dates[0], '15-11-2026')
  assert.equal(next.filter((date) => !dates.includes(date)).length, 1)
  assert.equal(stationHistoryDates(new Date('2027-01-01T12:00:00Z'))[0], '31-12-2026')
})

test('Históricos compartidos: compacta datos reales, preserva null y rechaza snapshots vacíos', () => {
  assert.deepEqual(compactHistorySnapshot(snapshot()), { 9001: [1.459, 1.359], 9002: [null, null] })
  assert.throws(() => compactHistorySnapshot({ ResultadoConsulta: 'ERROR', ListaEESSPrecio: [] }))
  assert.throws(() => compactHistorySnapshot({ ResultadoConsulta: 'OK', ListaEESSPrecio: [] }))
})

test('Históricos compartidos: deduplicación, límite global, persistencia, otras estaciones y actualización incremental', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'fuelseeker-history-'))
  let date = initial
  let calls = 0
  let active = 0
  let maxActive = 0
  const options = {
    directory, now: () => date,
    fetchSnapshot: async () => {
      calls++
      active++
      maxActive = Math.max(maxActive, active)
      await new Promise((resolve) => setImmediate(resolve))
      active--
      return Response.json(snapshot())
    },
  }
  const store = createStationHistoryStore(options)
  try {
    const first = await Promise.all([store.get(28, '9001'), store.get(28, '9002'), store.get(8, '9001')])
    assert.ok(first.every((result) => result.status === 202))
    await store.idle()
    assert.equal(calls, 52)
    assert.ok(maxActive <= 3)
    const cached = await store.get(28, '9001')
    assert.equal(cached.status, 200)
    assert.equal(cached.body.data.length, 26)
    assert.equal(cached.body.data[0].priceGasoline95, 1.459)
    assert.equal((await store.get(28, '9002')).body.data[0].priceGasoline95, null)
    assert.equal((await store.get(28, '9999')).body.data[0].priceGasoline95, null)
    const saved = await readFile(join(directory, '28.json'), 'utf8')
    assert.ok(!saved.includes('Dirección'))
    const restarted = createStationHistoryStore(options)
    assert.equal((await restarted.get(28, '9001')).status, 200)
    assert.equal(calls, 52)
    date = new Date('2026-11-17T12:00:00Z')
    assert.equal((await restarted.get(28, '9001')).status, 202)
    await restarted.idle()
    assert.equal(calls, 53)
    const disk = JSON.parse(await readFile(join(directory, '28.json'), 'utf8'))
    assert.equal(Object.keys(disk.snapshots).length, 26)
    assert.equal((await restarted.get(28, '9001')).body.data[0].date, '16-11-2026')
  } finally { await rm(directory, { recursive: true, force: true }) }
})

test('Históricos compartidos: fallos parciales no inventan datos, conservan punto previo y reintentan tras pausa', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'fuelseeker-history-'))
  let date = initial
  let fail = false
  let calls = 0
  const store = createStationHistoryStore({
    directory, now: () => date,
    fetchSnapshot: async () => {
      calls++
      return fail ? new Response('', { status: 503 }) : Response.json(snapshot())
    },
  })
  try {
    await store.get(28, '9001')
    await store.idle()
    fail = true
    date = new Date('2026-11-17T12:00:00Z')
    await store.get(28, '9001')
    await store.idle()
    const result = await store.get(28, '9001')
    assert.equal(result.status, 200)
    assert.deepEqual(result.body.missingDates, ['16-11-2026'])
    assert.ok(result.body.data.some((point) => point.date === '15-11-2026'))
    assert.ok(!result.body.data.some((point) => point.date === '16-11-2026'))
    assert.equal(calls, 27)
    fail = false
    date = new Date('2026-11-17T12:02:00Z')
    await store.get(28, '9001')
    await store.idle()
    assert.equal(calls, 28)
    assert.deepEqual((await store.get(28, '9001')).body.missingDates, [])
    assert.equal((await store.get(0, '9001')).status, 400)
    assert.equal((await store.get(28, '../secret')).status, 400)
  } finally { await rm(directory, { recursive: true, force: true }) }
})

test('Históricos compartidos: cola acotada y fallo total sin bucle de descargas', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'fuelseeker-history-'))
  let release
  const gate = new Promise((resolve) => { release = resolve })
  let calls = 0
  const store = createStationHistoryStore({
    directory, now: () => initial,
    fetchSnapshot: async () => {
      calls++
      await gate
      return new Response('', { status: 503 })
    },
  })
  try {
    for (const province of [1, 2, 3, 4]) assert.equal((await store.get(province, '9001')).status, 202)
    assert.equal((await store.get(5, '9001')).status, 429)
    release()
    await store.idle()
    assert.equal((await store.get(1, '9001')).status, 503)
    assert.equal(calls, 104)
    assert.equal((await store.get(1, '9001')).status, 503)
    assert.equal(calls, 104)
  } finally {
    release()
    await store.idle()
    await rm(directory, { recursive: true, force: true })
  }
})
