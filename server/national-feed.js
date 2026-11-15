import { madridParts } from './costco-feed.js'

const MITECO = 'https://sedeaplicaciones.minetur.gob.es/ServiciosRESTCarburantes/PreciosCarburantes'

function apiDate(date) {
  return `${String(date.getUTCDate()).padStart(2, '0')}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${date.getUTCFullYear()}`
}

export function nationalDates(now = new Date()) {
  const [year, month, day] = madridParts(now).date.split('-').map(Number)
  const yesterday = apiDate(new Date(Date.UTC(year, month - 1, day - 1)))
  const monthly = Array.from({ length: 12 }, (_, i) => apiDate(new Date(Date.UTC(year, month - 2 - i, 1))))
  const quarterMonth = Math.floor((month - 1) / 3) * 3
  const quarterly = Array.from({ length: 20 }, (_, i) => apiDate(new Date(Date.UTC(year, quarterMonth - 3 * (i + 1), 1))))
  return { '1y': [...new Set([yesterday, ...monthly])], '5y': [...new Set([yesterday, ...quarterly])] }
}

function timestamp(date) {
  const [day, month, year] = date.split('-').map(Number)
  return Date.UTC(year, month - 1, day)
}

function validPoint(point) {
  return point && typeof point.date === 'string' && /^\d{2}-\d{2}-\d{4}$/.test(point.date) &&
    Number.isFinite(point.avgGasoline95) && point.avgGasoline95 > 0 &&
    Number.isFinite(point.avgDieselA) && point.avgDieselA > 0 &&
    Number.isInteger(point.stationCount) && point.stationCount > 0
}

export function emptyNationalFeed() {
  return {
    schemaVersion: 1, source: 'MITECO', updatedAt: null, lastAttemptAt: null,
    lastScheduledDate: null, lastError: null, missingDates: [], periods: { '1y': [], '5y': [] },
  }
}

async function productAverage(date, productId, fetchSnapshot) {
  const response = await fetchSnapshot(`${MITECO}/EstacionesTerrestresHist/FiltroProducto/${date}/${productId}`, {
    signal: AbortSignal.timeout(45000), headers: { Accept: 'application/json' },
  })
  if (!response.ok) throw new Error(`MITECO respondió ${response.status} para ${date}, producto ${productId}.`)
  const body = await response.json()
  if (body.ResultadoConsulta?.trim().toUpperCase() !== 'OK' || !Array.isArray(body.ListaEESSPrecio)) {
    throw new Error(`Respuesta de MITECO inválida para ${date}.`)
  }
  let sum = 0
  let count = 0
  for (const station of body.ListaEESSPrecio) {
    const value = Number(String(station.PrecioProducto ?? '').trim().replace(',', '.'))
    if (Number.isFinite(value) && value > 0) {
      sum += value
      count++
    }
  }
  if (!count) throw new Error(`MITECO no devolvió precios válidos para ${date}, producto ${productId}.`)
  return { average: sum / count, count }
}

export async function synchronizeNational(previous = emptyNationalFeed(), cached = {}, options = {}) {
  const { now = new Date(), fetchSnapshot = fetch, onProgress } = options
  const dates = nationalDates(now)
  const requested = [...new Set([...dates['1y'], ...dates['5y']])]
  const snapshots = Object.fromEntries(Object.entries(cached).filter(([date, point]) => validPoint(point) && point.date === date))
  for (const point of [...previous.periods['1y'], ...previous.periods['5y']]) {
    if (validPoint(point) && !snapshots[point.date]) snapshots[point.date] = point
  }
  const missing = requested.filter((date) => !snapshots[date])
  const failures = []
  let cursor = 0
  let done = requested.length - missing.length
  onProgress?.({ done, total: requested.length, date: null })
  const worker = async () => {
    while (cursor < missing.length) {
      const date = missing[cursor++]
      try {
        // El pool limita a tres fechas; cada fecha consulta dos productos.
        const [gasoline, diesel] = await Promise.all([
          productAverage(date, 1, fetchSnapshot), productAverage(date, 4, fetchSnapshot),
        ])
        snapshots[date] = {
          date, avgGasoline95: gasoline.average, avgDieselA: diesel.average,
          stationCount: Math.max(gasoline.count, diesel.count),
        }
      } catch (error) {
        failures.push({ date, message: error.message })
      }
      done++
      onProgress?.({ done, total: requested.length, date })
    }
  }
  await Promise.all(Array.from({ length: Math.min(3, missing.length) }, worker))
  const periods = {}
  for (const period of ['1y', '5y']) {
    periods[period] = dates[period].map((date) => snapshots[date]).filter(Boolean)
    // Si falla el punto reciente, la serie conserva el último dato conocido.
    const lastKnown = previous.periods[period][0]
    if (!snapshots[dates[period][0]] && validPoint(lastKnown) &&
        !periods[period].some((point) => point.date === lastKnown.date)) periods[period].push(lastKnown)
    periods[period].sort((a, b) => timestamp(b.date) - timestamp(a.date))
  }
  if (!periods['1y'].length || !periods['5y'].length) throw new Error('No se pudieron calcular las medias nacionales. Se conserva la serie anterior.')
  const usedDates = new Set([...requested, ...periods['1y'].map((point) => point.date), ...periods['5y'].map((point) => point.date)])
  return {
    feed: {
      ...previous, updatedAt: now.toISOString(), lastAttemptAt: now.toISOString(),
      lastError: failures.length ? `${failures.length} fechas no pudieron actualizarse.` : null,
      missingDates: failures.map(({ date }) => date), periods,
    },
    snapshots: Object.fromEntries(Object.entries(snapshots).filter(([date]) => usedDates.has(date))),
  }
}

export function shouldRunNational(feed, now = new Date()) {
  const local = madridParts(now)
  return local.hour === 6 && feed.lastScheduledDate !== local.date
}
