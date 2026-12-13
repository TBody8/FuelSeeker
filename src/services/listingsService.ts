import { fetchJsonWithRetry } from './api'
import { getCachedStationsSync } from './stationsService'
import type { Municipality, Province } from '../types'
import { OFFICIAL_PROVINCES } from '../utils/provincesData'

interface MunicipalityRaw {
  IDMunicipio: string
  IDProvincia: string
  Municipio: string
  Provincia: string
}

const municipalitiesByProvince = new Map<number, Municipality[]>()
const inFlightMunicipalities = new Map<number, Promise<Municipality[]>>()

export async function fetchProvinces(): Promise<Province[]> {
  // Catálogo estático oficial: 0ms de red, respuesta instantánea
  return OFFICIAL_PROVINCES
}

function deriveMunicipalitiesFromCachedStations(provinceId: number): Municipality[] {
  const cached = getCachedStationsSync(provinceId)
  if (!cached || cached.data.length === 0) return []
  const byId = new Map<number, Municipality>()
  for (const st of cached.data) {
    if (st.provinceId === provinceId && st.municipalityId && st.municipality) {
      if (!byId.has(st.municipalityId)) {
        byId.set(st.municipalityId, {
          id: st.municipalityId,
          name: st.municipality,
          provinceId,
          provinceName: st.province,
        })
      }
    }
  }
  return Array.from(byId.values()).sort((a, b) => a.name.localeCompare(b.name, 'es'))
}

export async function fetchMunicipalitiesByProvince(
  provinceId: number,
  signal?: AbortSignal,
): Promise<Municipality[]> {
  const mem = municipalitiesByProvince.get(provinceId)
  if (mem) return mem

  try {
    const rawCache = localStorage.getItem(`gasolineras:mun_${provinceId}`)
    if (rawCache) {
      const parsed: unknown = JSON.parse(rawCache)
      if (Array.isArray(parsed) && parsed.length > 0) {
        municipalitiesByProvince.set(provinceId, parsed as Municipality[])
        return parsed as Municipality[]
      }
    }
  } catch {
    // Fallback silencioso si falla storage o JSON corrupto
  }

  // Deduplicación de peticiones en vuelo concurrentes
  const existingPromise = !signal ? inFlightMunicipalities.get(provinceId) : undefined
  if (existingPromise) return existingPromise

  let fetchPromise: Promise<Municipality[]> | undefined
  fetchPromise = (async () => {
    try {
      const raw = await fetchJsonWithRetry<MunicipalityRaw[]>(
        `/Listados/MunicipiosPorProvincia/${provinceId}`,
        { retries: 1, delayMs: 1200, signal },
      )
      if (!Array.isArray(raw)) {
        throw new Error('La API de municipios no devolvió una lista válida.')
      }
      const municipalities = raw.map((r) => ({
        id: Number.parseInt(r['IDMunicipio'], 10) || 0,
        name: r['Municipio'],
        provinceId: Number.parseInt(r['IDProvincia'], 10) || 0,
        provinceName: r['Provincia'],
      }))

      municipalitiesByProvince.set(provinceId, municipalities)
      try {
        localStorage.setItem(
          `gasolineras:mun_${provinceId}`,
          JSON.stringify(municipalities),
        )
      } catch {
        // ignore
      }

      return municipalities
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') throw err
      // Si el MITECO falla (ej. 503) pero tenemos estaciones cacheadas de esa provincia,
      // derivamos la lista de municipios para no bloquear el selector de localidad.
      const fallback = deriveMunicipalitiesFromCachedStations(provinceId)
      if (fallback.length > 0) {
        return fallback
      }
      throw err
    } finally {
      if (inFlightMunicipalities.get(provinceId) === fetchPromise) {
        inFlightMunicipalities.delete(provinceId)
      }
    }
  })()

  if (!signal) {
    inFlightMunicipalities.set(provinceId, fetchPromise)
  }
  return fetchPromise
}
