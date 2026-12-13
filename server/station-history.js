import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { MITECO_BASE, madridParts, writeJsonAtomic } from './shared.js'

const DAY = 86400000
const MITECO = MITECO_BASE

export function stationHistoryDates(now = new Date()) {
  const yesterday = Date.parse(madridParts(now).date) - DAY
  // Quincenas ancladas a un lunes fijo, no a la fecha de cada visita.
  const anchor = Date.UTC(2020, 0, 6)
  const latest = anchor + Math.floor((yesterday - anchor) / (14 * DAY)) * 14 * DAY
  const dates = [yesterday, ...Array.from({ length: 26 }, (_, i) => latest - i * 14 * DAY)]
  return [...new Set(dates)].slice(0, 26).map((time) => {
    const date = new Date(time)
    return `${String(date.getUTCDate()).padStart(2, '0')}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${date.getUTCFullYear()}`
  })
}

function price(value) {
  const number = Number(String(value ?? '').trim().replace(',', '.'))
  return Number.isFinite(number) && number > 0 ? number : null
}

export function compactHistorySnapshot(body) {
  if (body?.ResultadoConsulta?.trim().toUpperCase() !== 'OK' || !Array.isArray(body.ListaEESSPrecio)) {
    throw new Error('Respuesta histórica de MITECO inválida.')
  }
  const prices = {}
  for (const row of body.ListaEESSPrecio) {
    if (/^\d+$/.test(String(row.IDEESS))) {
      prices[row.IDEESS] = [price(row['Precio Gasolina 95 E5']), price(row['Precio Gasoleo A'])]
    }
  }
  if (!Object.keys(prices).length) throw new Error('Snapshot histórico vacío.')
  return prices
}

export function createStationHistoryStore({
  directory = resolve(process.env.DATA_DIR || fileURLToPath(new URL('../data', import.meta.url)), 'station-history'),
  fetchSnapshot = fetch,
  now = () => new Date(),
} = {}) {
  const jobs = new Map()
  const locks = new Map()
  const storageFailures = new Map()
  let active = 0
  const waiting = []

  async function limited(task) {
    if (active >= 3) await new Promise((resolve) => waiting.push(resolve))
    else active++
    try { return await task() } finally {
      const next = waiting.shift()
      if (next) next()
      else active--
    }
  }

  const pathFor = (province) => resolve(directory, `${province}.json`)
  async function read(province) {
    try {
      const value = JSON.parse(await readFile(pathFor(province), 'utf8'))
      if (value.schemaVersion !== 1 || !value.snapshots) throw new Error('Caché histórica inválida.')
      return value
    } catch (error) {
      if (error.code === 'ENOENT') return { schemaVersion: 1, snapshots: {}, lastAttemptAt: null }
      if (error instanceof SyntaxError || error.message === 'Caché histórica inválida.') {
        console.error(`Caché histórica corrupta para provincia ${province}, regenerando:`, error.message)
        return { schemaVersion: 1, snapshots: {}, lastAttemptAt: null }
      }
      throw error
    }
  }

  async function build(province, job, dates) {
    const snapshots = { ...job.feed.snapshots }
    const missing = dates.filter((date) => !snapshots[date])
    let cursor = 0
    const worker = async () => {
      while (cursor < missing.length) {
        const date = missing[cursor++]
        try {
          snapshots[date] = await limited(async () => {
            const response = await fetchSnapshot(`${MITECO}/EstacionesTerrestresHist/FiltroProvincia/${date}/${province}`, {
              signal: AbortSignal.timeout(30000), headers: { Accept: 'application/json' },
            })
            if (!response.ok) throw new Error(`MITECO respondió ${response.status}.`)
            return compactHistorySnapshot(await response.json())
          })
        } catch {
          // No guardar fallos como fechas vacías: se podrán reintentar.
        } finally { job.done++ }
      }
    }
    await Promise.all(Array.from({ length: Math.min(3, missing.length) }, worker))
    const retained = new Set(dates)
    // Conservar el último punto reciente conocido si falla el de ayer.
    const fallback = latestDate(job.feed.snapshots)
    if (!snapshots[dates[0]] && fallback) retained.add(fallback)
    const feed = {
      schemaVersion: 1, dates, lastAttemptAt: now().toISOString(),
      snapshots: Object.fromEntries(Object.entries(snapshots).filter(([date]) => retained.has(date))),
    }
    await writeJsonAtomic(pathFor(province), feed)
  }

  function series(feed, station, dates) {
    const available = [...dates]
    if (!feed.snapshots[dates[0]]) {
      const fallback = latestDate(feed.snapshots)
      if (fallback && !available.includes(fallback)) available.push(fallback)
    }
    return available.filter((date) => feed.snapshots[date]).map((date) => {
      const pair = feed.snapshots[date][station]
      return { date, priceGasoline95: pair?.[0] ?? null, priceDieselA: pair?.[1] ?? null }
    })
  }

  async function getUnlocked(province, station) {
    const dates = stationHistoryDates(now())
    if (now().getTime() - (storageFailures.get(province) ?? -Infinity) < 60000) {
      return { status: 503, body: { error: 'No se pudo guardar el histórico. Comprueba los permisos del almacenamiento.' } }
    }
    const job = jobs.get(province)
    if (job) return { status: 202, body: { data: series(job.feed, station, dates), done: job.done, total: dates.length, missingDates: [] } }
    const feed = await read(province)
    const missingDates = dates.filter((date) => !feed.snapshots[date])
    const data = series(feed, station, dates)
    const lastAttemptMs = feed.lastAttemptAt ? Date.parse(feed.lastAttemptAt) : -Infinity
    if (!missingDates.length || now().getTime() - lastAttemptMs < 60000) {
      return { status: data.length ? 200 : 503, body: { data, done: dates.length, total: dates.length, missingDates } }
    }
    if (jobs.size >= 4) return { status: 429, body: { error: 'Hay varias provincias preparándose. Inténtalo de nuevo en unos instantes.' } }
    const next = { feed, done: dates.length - missingDates.length }
    jobs.set(province, next)
    next.promise = build(province, next, dates).catch((error) => {
      storageFailures.set(province, now().getTime())
      console.error('Caché de históricos:', error.message)
    }).finally(() => jobs.delete(province))
    return { status: 202, body: { data, done: next.done, total: dates.length, missingDates: [] } }
  }

  return {
    async get(province, station) {
      if (!Number.isInteger(province) || province < 1 || province > 52 || !/^\d{1,10}$/.test(station)) {
        return { status: 400, body: { error: 'Provincia o estación inválida.' } }
      }
      // Serializar la lectura/inicio para que dos visitantes no dupliquen el trabajo.
      const previous = locks.get(province) || Promise.resolve()
      const current = previous.catch(() => {}).then(() => getUnlocked(province, station))
      locks.set(province, current)
      try { return await current } finally {
        if (locks.get(province) === current) locks.delete(province)
      }
    },
    async idle() { await Promise.all([...jobs.values()].map((job) => job.promise)) },
  }
}

function latestDate(snapshots) {
  return Object.keys(snapshots).sort((a, b) =>
    Date.parse(b.split('-').reverse().join('-')) - Date.parse(a.split('-').reverse().join('-')))[0]
}

export const stationHistoryStore = createStationHistoryStore()

export function stationHistoryPlugin() {
  const configure = (server) => {
    server.middlewares.use('/api/station-history', async (request, response) => {
      response.setHeader('Content-Type', 'application/json; charset=utf-8')
      response.setHeader('Cache-Control', 'no-store')
      if (request.method !== 'GET') {
        response.statusCode = 405
        response.setHeader('Allow', 'GET')
        response.end(JSON.stringify({ error: 'Método no permitido.' }))
        return
      }
      try {
        const url = new URL(request.url, 'http://localhost')
        const result = await stationHistoryStore.get(Number(url.searchParams.get('province')), url.searchParams.get('station') || '')
        response.statusCode = result.status
        response.end(JSON.stringify(result.body))
      } catch {
        response.statusCode = 503
        response.end(JSON.stringify({ error: 'No se pudo leer o guardar el histórico en el servidor.' }))
      }
    })
  }
  return { name: 'station-history', configureServer: configure, configurePreviewServer: configure }
}
