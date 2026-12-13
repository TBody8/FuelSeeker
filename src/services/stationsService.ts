import { fetchJsonWithRetry, mapWithConcurrency } from './api'
import {
  transformStations,
  validateMitecoResponse,
  isValidStation,
  type MitecoResponse,
} from './transformers'
import { adjustCostcoStations, COSTCO_PRICING_VERSION } from '../utils/costcoPricing'
import { OFFICIAL_PROVINCES } from '../utils/provincesData'
import type { Station } from '../types'

interface CacheEntry {
  timestamp: number
  data: Station[]
  version: string
}

const CACHE_VERSION = COSTCO_PRICING_VERSION
const CACHE_PREFIX = `gasolineras:${CACHE_VERSION}:`
const CACHE_FRESH_MS = 15 * 60 * 1000 // 15 minutos

const provinceCache = new Map<number, CacheEntry>()
let nationwideCache: CacheEntry | null = null

// Registro para deduplicación de peticiones en vuelo
const inFlightRequests = new Map<string, Promise<Station[]>>()

const LEGACY_CONTAMINATED_PREFIXES = [
  'gasolineras:prov_',
  'gasolineras:nationwide',
  'gasolineras:hist',
  'gasolineras:national',
  'gasolineras:v2:',
  'gasolineras:member-v2:',
]

/**
 * Invalida y purga cachés heredadas no versionadas o contaminadas en localStorage.
 * Nunca elimina claves de preferencias (p. ej. gasolineras:theme), municipios ni v2.
 */
function purgeContaminatedLegacyCaches(): void {
  if (typeof window === 'undefined' || !window.localStorage) return
  try {
    const keysToRemove: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (!key) continue
      if (
        !key.startsWith(CACHE_PREFIX) &&
        LEGACY_CONTAMINATED_PREFIXES.some((prefix) => key.startsWith(prefix))
      ) {
        keysToRemove.push(key)
      }
    }
    for (const key of keysToRemove) {
      localStorage.removeItem(key)
    }
  } catch {
    // Entornos sin acceso a localStorage
  }
}

// Ejecutar purga al inicializar el módulo
purgeContaminatedLegacyCaches()

function isValidCacheData(data: unknown): data is Station[] {
  if (!Array.isArray(data)) return false
  if (data.length === 0) return true
  return data.every(
    (item) =>
      typeof item === 'object' &&
      item !== null &&
      typeof item.id === 'string' &&
      isValidStation(item as Station),
  )
}

function getStoredEntry(key: string): CacheEntry | null {
  if (typeof window === 'undefined' || !window.localStorage) return null
  try {
    const raw = localStorage.getItem(`${CACHE_PREFIX}${key}`)
    if (!raw) return null
    const entry = JSON.parse(raw) as CacheEntry
    if (
      entry &&
      entry.version === CACHE_VERSION &&
      typeof entry.timestamp === 'number' &&
      isValidCacheData(entry.data)
    ) {
      return entry
    }
    // Si los datos están corruptos o no son de la versión esperada, eliminar
    localStorage.removeItem(`${CACHE_PREFIX}${key}`)
  } catch {
    // Si parseo falla, ignorar
  }
  return null
}

function storeEntry(key: string, data: Station[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return
  try {
    const entry: CacheEntry = {
      timestamp: Date.now(),
      data,
      version: CACHE_VERSION,
    }
    localStorage.setItem(`${CACHE_PREFIX}${key}`, JSON.stringify(entry))
  } catch {
    // localStorage lleno o restringido
  }
}

/**
 * Obtiene síncronamente los datos de estaciones cacheados en memoria o localStorage.
 * Soporta consulta individual o agregación transfronteriza de varias provincias.
 */
export function getCachedStationsSync(
  provinceId: number | null,
  adjacentProvinceIds?: number[],
): {
  data: Station[]
  isFresh: boolean
  timestamp: number
} | null {
  if (provinceId === null) {
    if (nationwideCache && isValidCacheData(nationwideCache.data)) {
      return {
        data: nationwideCache.data,
        isFresh: Date.now() - nationwideCache.timestamp < CACHE_FRESH_MS,
        timestamp: nationwideCache.timestamp,
      }
    }
    const stored = getStoredEntry('nationwide')
    if (stored) {
      const adjusted = adjustCostcoStations(stored.data)
      nationwideCache = { timestamp: stored.timestamp, data: adjusted, version: CACHE_VERSION }
      return {
        data: adjusted,
        isFresh: Date.now() - stored.timestamp < CACHE_FRESH_MS,
        timestamp: stored.timestamp,
      }
    }
    return null
  }

  const targetProvinceIds = Array.from(
    new Set([provinceId, ...(adjacentProvinceIds ?? [])]),
  )

  if (targetProvinceIds.length === 1) {
    const id = targetProvinceIds[0]
    const mem = provinceCache.get(id)
    if (mem && isValidCacheData(mem.data)) {
      return {
        data: mem.data,
        isFresh: Date.now() - mem.timestamp < CACHE_FRESH_MS,
        timestamp: mem.timestamp,
      }
    }

    const stored = getStoredEntry(`prov_${id}`)
    if (stored) {
      const adjusted = adjustCostcoStations(stored.data)
      provinceCache.set(id, {
        timestamp: stored.timestamp,
        data: adjusted,
        version: CACHE_VERSION,
      })
      return {
        data: adjusted,
        isFresh: Date.now() - stored.timestamp < CACHE_FRESH_MS,
        timestamp: stored.timestamp,
      }
    }
    return null
  }

  // Agregación para múltiples provincias (transfronteriza)
  const combined: Station[] = []
  const seenIds = new Set<string>()
  let allFresh = true
  let oldestTimestamp = Infinity

  for (const id of targetProvinceIds) {
    let entry = provinceCache.get(id)
    if (!entry) {
      const stored = getStoredEntry(`prov_${id}`)
      if (stored) {
        entry = {
          timestamp: stored.timestamp,
          data: adjustCostcoStations(stored.data),
          version: CACHE_VERSION,
        }
        provinceCache.set(id, entry)
      }
    }

    if (!entry) {
      if (id === provinceId) {
        // Falta la provincia principal en caché
        return null
      }
      // Falta una provincia adyacente: devolvemos las cacheadas disponibles como stale
      allFresh = false
      continue
    }

    if (Date.now() - entry.timestamp >= CACHE_FRESH_MS) {
      allFresh = false
    }
    if (entry.timestamp < oldestTimestamp) {
      oldestTimestamp = entry.timestamp
    }

    for (const s of entry.data) {
      if (!seenIds.has(s.id)) {
        seenIds.add(s.id)
        combined.push(s)
      }
    }
  }

  return {
    data: combined,
    isFresh: allFresh,
    timestamp: Number.isFinite(oldestTimestamp) ? oldestTimestamp : Date.now(),
  }
}

export interface FetchStationsOptions {
  forceRefresh?: boolean
  signal?: AbortSignal
}

/**
 * Descarga las estaciones de una provincia específica con deduplicación de solicitudes
 * en vuelo y revalidación en segundo plano.
 */
export async function fetchStationsByProvince(
  provinceId: number,
  onBackgroundUpdate?: (stations: Station[]) => void,
  options?: FetchStationsOptions,
): Promise<Station[]> {
  const requestKey = `prov_${provinceId}`
  const forceRefresh = Boolean(options?.forceRefresh)
  const signal = options?.signal

  // Deduplicación de solicitud en vuelo (respetando forceRefresh cuando el usuario reintenta)
  const inFlight = !forceRefresh ? inFlightRequests.get(requestKey) : undefined
  if (inFlight) {
    return inFlight
  }

  const cached = getCachedStationsSync(provinceId)

  // Si la caché está fresca (<15 min) y no se fuerza refresco, devolvemos inmediatamente
  if (cached?.isFresh && !forceRefresh) {
    return cached.data
  }

  let fetchPromise: Promise<Station[]> | undefined
  fetchPromise = (async () => {
    try {
      const res = await fetchJsonWithRetry<MitecoResponse>(
        `/EstacionesTerrestres/FiltroProvincia/${provinceId}`,
        { signal },
      )
      validateMitecoResponse(res)

      const rawStations = transformStations(res.ListaEESSPrecio)
      const stations = adjustCostcoStations(rawStations)
      const entry: CacheEntry = {
        timestamp: Date.now(),
        data: stations,
        version: CACHE_VERSION,
      }

      provinceCache.set(provinceId, entry)
      storeEntry(`prov_${provinceId}`, stations)

      if (onBackgroundUpdate) {
        onBackgroundUpdate(stations)
      }

      return stations
    } finally {
      if (inFlightRequests.get(requestKey) === fetchPromise) {
        inFlightRequests.delete(requestKey)
      }
    }
  })()

  if (!signal) {
    inFlightRequests.set(requestKey, fetchPromise)
  }

  if (cached && !cached.isFresh && !forceRefresh) {
    if (onBackgroundUpdate) {
      // Stale-While-Revalidate con callback: devolvemos stale y evitamos UnhandledPromiseRejection
      fetchPromise.catch(() => {})
      return cached.data
    }
    // Sin callback, el consumidor espera los datos frescos y gestiona errores directamente
    return fetchPromise
  }

  return fetchPromise
}

/**
 * Consulta y agrega estaciones de múltiples provincias contiguas (zonas transfronterizas),
 * deduplicando estaciones por id sin recurrir al endpoint nacional.
 */
export async function fetchStationsForProvinces(
  provinceIds: number[],
  onBackgroundUpdate?: (stations: Station[]) => void,
  options?: FetchStationsOptions,
): Promise<Station[]> {
  const uniqueIds = Array.from(new Set(provinceIds.filter((id) => id > 0)))
  if (uniqueIds.length === 0) return []
  if (uniqueIds.length === 1) {
    return fetchStationsByProvince(uniqueIds[0], onBackgroundUpdate, options)
  }

  // Concurrencia acotada con pool <= 3
  const resultsByProvince = await mapWithConcurrency(
    uniqueIds,
    3,
    async (id) => fetchStationsByProvince(id, undefined, options),
    options?.signal,
  )

  const mergedStations: Station[] = []
  const seenIds = new Set<string>()

  for (const list of resultsByProvince) {
    for (const station of list) {
      if (!seenIds.has(station.id)) {
        seenIds.add(station.id)
        mergedStations.push(station)
      }
    }
  }

  if (onBackgroundUpdate) {
    onBackgroundUpdate(mergedStations)
  }

  return mergedStations
}

/**
 * Consulta de estaciones por municipio específico.
 */
export async function fetchStationsByMunicipality(
  municipalityId: number,
): Promise<Station[]> {
  const requestKey = `mun_${municipalityId}`
  const inFlight = inFlightRequests.get(requestKey)
  if (inFlight) return inFlight

  const stored = getStoredEntry(`mun_${municipalityId}`)
  if (stored && Date.now() - stored.timestamp < CACHE_FRESH_MS) {
    return adjustCostcoStations(stored.data)
  }

  const fetchPromise = (async () => {
    try {
      const res = await fetchJsonWithRetry<MitecoResponse>(
        `/EstacionesTerrestres/FiltroMunicipio/${municipalityId}`,
      )
      validateMitecoResponse(res)

      const stations = adjustCostcoStations(transformStations(res.ListaEESSPrecio))
      storeEntry(`mun_${municipalityId}`, stations)
      return stations
    } finally {
      inFlightRequests.delete(requestKey)
    }
  })()

  inFlightRequests.set(requestKey, fetchPromise)
  return fetchPromise
}

/**
 * Estrategia nacional acotada por provincias (sin descargar el endpoint nacional completo
 * de >5MB no comprimido, prohibido por AGENTS.md).
 * Procesa las provincias en lotes controlados (pool de 3) con deduplicación y almacenamiento.
 */
export async function fetchStationsNationwide(
  options?: FetchStationsOptions,
): Promise<Station[]> {
  const requestKey = 'nationwide'
  const forceRefresh = Boolean(options?.forceRefresh)
  const signal = options?.signal
  const inFlight = !forceRefresh ? inFlightRequests.get(requestKey) : undefined
  if (inFlight) return inFlight

  const cached = getCachedStationsSync(null)
  if (cached?.isFresh && !forceRefresh) return cached.data

  let fetchPromise: Promise<Station[]> | undefined
  fetchPromise = (async () => {
    try {
      const provinceIds = OFFICIAL_PROVINCES.map((p) => p.id)
      // Pool de concurrencia <= 3 para no saturar la API ministerial
      const provinceResults = await mapWithConcurrency(
        provinceIds,
        3,
        async (id) => fetchStationsByProvince(id, undefined, options),
        signal,
      )

      const mergedMap = new Map<string, Station>()
      for (const list of provinceResults) {
        for (const s of list) {
          mergedMap.set(s.id, s)
        }
      }

      const stations = Array.from(mergedMap.values())
      const entry: CacheEntry = {
        timestamp: Date.now(),
        data: stations,
        version: CACHE_VERSION,
      }
      nationwideCache = entry
      storeEntry('nationwide', stations)
      return stations
    } finally {
      if (inFlightRequests.get(requestKey) === fetchPromise) {
        inFlightRequests.delete(requestKey)
      }
    }
  })()

  if (!signal) {
    inFlightRequests.set(requestKey, fetchPromise)
  }
  return fetchPromise
}
