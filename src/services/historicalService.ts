import { fetchJsonWithRetry, mapWithConcurrency } from './api'
import {
  transformStations,
  validateMitecoResponse,
  type RawStationShape,
} from './transformers'
import type { HistoricalStationPoint, NationalAverage, Station } from '../types'
import { adjustCostcoStations, COSTCO_PRICING_VERSION } from '../utils/costcoPricing'

interface ApiResponse {
  Fecha: string
  ListaEESSPrecio: RawStationShape[]
  Nota: string
  ResultadoConsulta: string
}

type CompactStationPrices = [number | null, number | null]
type ProvinceHistoryMap = Record<string, CompactStationPrices>

const HIST_PROV_PREFIX = `gasolineras:${COSTCO_PRICING_VERSION}:hist_prov:`
const NATIONAL_PREFIX = 'gasolineras:v2:national:'
const MAX_HIST_PROV_CACHE_ENTRIES = 60

const sessionCache = new Map<string, unknown>()
let histProvLruOrder: string[] | null = null

function histProvKey(provinceId: number, date: string): string {
  return `${HIST_PROV_PREFIX}${provinceId}:${date}`
}

function nationalKey(date: string): string {
  return `${NATIONAL_PREFIX}${date}`
}

function ensureHistProvOrder(): string[] {
  if (histProvLruOrder !== null) return histProvLruOrder
  const keys: string[] = []
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i)
        if (key && key.startsWith(HIST_PROV_PREFIX)) {
          keys.push(key)
        }
      }
    }
  } catch {
    // Entornos sin acceso a localStorage
  }
  histProvLruOrder = keys
  return histProvLruOrder
}

function evictOldestHistProvEntries(count = 1): void {
  const order = ensureHistProvOrder()
  for (let i = 0; i < count && order.length > 0; i++) {
    const oldest = order.shift()
    if (!oldest) continue
    sessionCache.delete(oldest)
    try {
      localStorage.removeItem(oldest)
    } catch {
      // Ignorar errores de almacenamiento
    }
  }
}

function readCache<T>(key: string): T | undefined {
  if (sessionCache.has(key)) return sessionCache.get(key) as T
  try {
    if (typeof window === 'undefined' || !window.localStorage) return undefined
    const raw = localStorage.getItem(key)
    if (!raw) return undefined
    const parsed = JSON.parse(raw) as T
    sessionCache.set(key, parsed)
    return parsed
  } catch {
    return undefined
  }
}

function writeCache<T>(key: string, value: T): void {
  sessionCache.set(key, value)
  try {
    if (typeof window === 'undefined' || !window.localStorage) return
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // localStorage puede estar lleno; la caché en memoria es suficiente.
  }
}

function writeHistProvCache(
  provinceId: number,
  date: string,
  map: ProvinceHistoryMap,
): void {
  const key = histProvKey(provinceId, date)
  sessionCache.set(key, map)

  if (typeof window === 'undefined' || !window.localStorage) return

  const order = ensureHistProvOrder()
  const existingIdx = order.indexOf(key)
  if (existingIdx !== -1) {
    order.splice(existingIdx, 1)
  }
  order.push(key)

  while (order.length > MAX_HIST_PROV_CACHE_ENTRIES) {
    evictOldestHistProvEntries(1)
  }

  const serialized = JSON.stringify(map)
  try {
    localStorage.setItem(key, serialized)
  } catch {
    // QuotaExceededError u otro límite: desalojar entradas antiguas sin borrar la recién insertada
    const maxEvictable = Math.max(0, order.length - 1)
    const toEvict = Math.min(maxEvictable, Math.max(1, Math.ceil(maxEvictable / 3)))
    if (toEvict > 0) {
      evictOldestHistProvEntries(toEvict)
    }
    try {
      localStorage.setItem(key, serialized)
    } catch {
      // Si sigue sin caber, la caché en memoria mantiene los datos
    }
  }
}

export function toApiDate(date: Date): string {
  const d = new Date(date)
  const dd = String(d.getDate()).padStart(2, '0')
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  return `${dd}-${mm}-${d.getFullYear()}`
}

// Genera fechas de muestreo hacia atrás desde ayer (D-1).
// La API histórica de MITECO no permite consultar la fecha en curso.
export function sampleDates(
  samples: number,
  stepWeeks = 1,
  end?: Date,
): string[] {
  const dates: string[] = []
  const cursor = end ? new Date(end) : new Date()
  if (!end) {
    cursor.setDate(cursor.getDate() - 1) // Iniciar en ayer
  }
  for (let i = 0; i < samples; i++) {
    dates.push(toApiDate(cursor))
    cursor.setDate(cursor.getDate() - 7 * stepWeeks)
  }
  return dates
}

// Genera fechas de muestreo de calendario para medias nacionales empezando en ayer (D-1).
// '1y' = 13 muestras mensuales (12 meses exactos); '5y' = 21 muestras trimestrales (60 meses = 5 años exactos).
export function sampleNationalDates(
  period: '1y' | '5y',
  end?: Date,
): string[] {
  const anchor = end ? new Date(end) : new Date()
  if (!end) {
    anchor.setDate(anchor.getDate() - 1)
  }

  const samples = period === '5y' ? 21 : 13
  const stepMonths = period === '5y' ? 3 : 1
  const dates: string[] = []

  for (let i = 0; i < samples; i++) {
    const targetMonthStart = new Date(
      anchor.getFullYear(),
      anchor.getMonth() - i * stepMonths,
      1,
    )
    const daysInMonth = new Date(
      targetMonthStart.getFullYear(),
      targetMonthStart.getMonth() + 1,
      0,
    ).getDate()
    const targetDate = new Date(
      targetMonthStart.getFullYear(),
      targetMonthStart.getMonth(),
      Math.min(anchor.getDate(), daysInMonth),
    )
    dates.push(toApiDate(targetDate))
  }

  return dates
}

export type ProgressCallback = (done: number, total: number) => void

// --- Histórico de UNA estación (endpoint ligero por provincia) ---
// El endpoint histórico por provincia devuelve todas las estaciones de la
// provincia en esa fecha con todos sus precios; localizamos la nuestra por id.
export async function fetchStationHistory(
  station: Station,
  dates: string[],
  signal?: AbortSignal,
  onProgress?: ProgressCallback,
): Promise<HistoricalStationPoint[]> {
  const mapByDate = new Map<string, HistoricalStationPoint>()
  const failures: unknown[] = []

  const missing = dates.filter((date) => {
    const provMap = readCache<ProvinceHistoryMap>(
      histProvKey(station.provinceId, date),
    )
    if (provMap) {
      const tuple = provMap[station.id]
      mapByDate.set(date, {
        date,
        priceGasoline95: tuple ? tuple[0] : null,
        priceDieselA: tuple ? tuple[1] : null,
      })
      return false
    }
    return true
  })

  let done = dates.length - missing.length
  onProgress?.(done, dates.length)
  await mapWithConcurrency(
    missing,
    5,
    async (date) => {
      try {
        const res = await fetchJsonWithRetry<ApiResponse>(
          `/EstacionesTerrestresHist/FiltroProvincia/${date}/${station.provinceId}`,
          { signal },
        )
        validateMitecoResponse(res)

        const stations = adjustCostcoStations(transformStations(res.ListaEESSPrecio))
        const provMap: ProvinceHistoryMap = {}

        for (const s of stations) {
          provMap[s.id] = [s.priceGasoline95, s.priceDieselA]
        }

        writeHistProvCache(station.provinceId, date, provMap)

        const tuple = provMap[station.id]
        mapByDate.set(date, {
          date,
          priceGasoline95: tuple ? tuple[0] : null,
          priceDieselA: tuple ? tuple[1] : null,
        })
      } catch (err) {
        if (signal?.aborted) throw err
        failures.push(err)
      } finally {
        done += 1
        onProgress?.(done, dates.length)
      }
    },
    signal,
  )

  if (mapByDate.size === 0 && failures.length > 0) throw failures[0]
  return dates
    .map((date) => mapByDate.get(date))
    .filter((p): p is HistoricalStationPoint => Boolean(p))
}

export function withCurrentStationPrice(
  history: HistoricalStationPoint[],
  station: Station,
  now = new Date(),
): HistoricalStationPoint[] {
  const date = toApiDate(now)
  return [
    ...history.filter((point) => point.date !== date),
    { date, priceGasoline95: station.priceGasoline95, priceDieselA: station.priceDieselA },
  ]
}

// --- Medias nacionales (serie temporal) ---
// Estrategia de rendimiento: consumimos el endpoint por producto + fecha
// (`FiltroProducto/{FECHA}/{IDProducto}`), varios órdenes de magnitud más
// ligero que el nacional completo. Respuestas cacheadas en memoria/localStorage.
interface NationalEntry {
  avgGasoline95: number
  avgDieselA: number
  stationCount: number
}

function isValidNationalEntry(entry: unknown): entry is NationalEntry {
  if (typeof entry !== 'object' || entry === null) return false
  const cached = entry as Partial<NationalEntry>
  return (
    typeof cached.avgGasoline95 === 'number' &&
    cached.avgGasoline95 > 0 &&
    typeof cached.avgDieselA === 'number' &&
    cached.avgDieselA > 0
  )
}

export async function fetchNationalAverages(
  dates: string[],
  onProgress?: ProgressCallback,
  signal?: AbortSignal,
): Promise<NationalAverage[]> {
  const entriesByDate = new Map<string, NationalEntry>()
  const failures: unknown[] = []

  const missing = dates.filter((date) => {
    const cached = readCache<unknown>(nationalKey(date))
    if (isValidNationalEntry(cached)) {
      entriesByDate.set(date, cached)
      return false
    }
    return true
  })

  let done = dates.length - missing.length
  const total = dates.length
  onProgress?.(done, total)

  await mapWithConcurrency(
    missing,
    3,
    async (date) => {
      try {
        const entry = await nationalSnapshotEntry(date, signal)
        if (entry) {
          writeCache(nationalKey(date), entry)
          entriesByDate.set(date, entry)
        }
      } catch (err) {
        if (signal?.aborted) throw err
        failures.push(err)
      } finally {
        done += 1
        onProgress?.(done, total)
      }
    },
    signal,
  )

  const results = dates
    .map((date) => {
      const e = entriesByDate.get(date)
      if (!e) return undefined
      return { date, ...e }
    })
    .filter((r): r is NationalAverage => Boolean(r))

  if (dates.length > 0 && results.length === 0) {
    if (failures.length > 0) throw failures[0]
    throw new Error('No se obtuvieron datos históricos válidos del Ministerio.')
  }

  return results
}

// Media nacional de ambos productos para una fecha dada (2 llamadas en paralelo).
async function nationalSnapshotEntry(
  date: string,
  signal?: AbortSignal,
): Promise<NationalEntry | null> {
  const [g95, g4] = await Promise.all([
    productSnapshot(date, 1, 'priceGasoline95', signal),
    productSnapshot(date, 4, 'priceDieselA', signal),
  ])

  if (
    g95.count === 0 ||
    g4.count === 0 ||
    g95.avg === null ||
    g4.avg === null
  ) {
    return null
  }

  return {
    avgGasoline95: g95.avg,
    avgDieselA: g4.avg,
    stationCount: Math.max(g95.count, g4.count),
  }
}

async function productSnapshot(
  date: string,
  productId: number,
  priceKey: 'priceGasoline95' | 'priceDieselA',
  signal?: AbortSignal,
): Promise<{ avg: number | null; count: number }> {
  const res = await fetchJsonWithRetry<ApiResponse>(
    `/EstacionesTerrestresHist/FiltroProducto/${date}/${productId}`,
    { signal },
  )
  validateMitecoResponse(res)

  const stations = transformStations(res.ListaEESSPrecio)
  let sum = 0
  let count = 0
  for (const s of stations) {
    const price = s[priceKey]
    if (price !== null) {
      sum += price
      count++
    }
  }
  return { avg: count > 0 ? sum / count : null, count }
}
