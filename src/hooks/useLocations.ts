import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { fetchMunicipalitiesByProvince } from '../services/listingsService'
import type { Municipality, Province } from '../types'
import { OFFICIAL_PROVINCES } from '../utils/provincesData'

interface LocationsState {
  provinces: Province[]
  municipalities: Municipality[]
  loadingProvinces: boolean
  loadingMunicipalities: boolean
  error: string | null
}

const STORAGE_KEY_PROVINCE = 'gasolineras_user_province'
const STORAGE_KEY_MUNICIPALITY = 'gasolineras_user_municipality'

function getValidInitialProvince(): number | null {
  try {
    const saved = localStorage.getItem(STORAGE_KEY_PROVINCE)
    if (!saved || saved === 'null') return null
    const id = Number(saved)
    if (Number.isInteger(id) && OFFICIAL_PROVINCES.some((p) => p.id === id)) {
      return id
    }
    localStorage.removeItem(STORAGE_KEY_PROVINCE)
  } catch {
    // Storage inaccesible
  }
  return null
}

function getValidInitialMunicipality(initialProvince: number | null): number | null {
  if (initialProvince === null) return null
  try {
    const saved = localStorage.getItem(STORAGE_KEY_MUNICIPALITY)
    if (!saved || saved === 'null') return null
    const id = Number(saved)
    return Number.isInteger(id) && id > 0 ? id : null
  } catch {
    // Storage inaccesible
  }
  return null
}

export function useLocations() {
  const [state, setState] = useState<LocationsState>({
    provinces: OFFICIAL_PROVINCES,
    municipalities: [],
    loadingProvinces: false,
    loadingMunicipalities: false,
    error: null,
  })

  const [selectedProvince, setSelectedProvinceState] = useState<number | null>(getValidInitialProvince)
  const [selectedMunicipality, setSelectedMunicipalityState] = useState<number | null>(() =>
    getValidInitialMunicipality(getValidInitialProvince()),
  )

  const requestIdRef = useRef(0)
  const abortRef = useRef<AbortController | null>(null)
  const lastFetchedProvinceRef = useRef<number | null>(null)

  const setSelectedMunicipality = useCallback((municipalityId: number | null) => {
    setSelectedMunicipalityState(municipalityId)
    try {
      if (municipalityId === null) {
        localStorage.removeItem(STORAGE_KEY_MUNICIPALITY)
      } else {
        localStorage.setItem(STORAGE_KEY_MUNICIPALITY, String(municipalityId))
      }
    } catch {
      // ignore
    }
  }, [])

  const loadMunicipalitiesForProvince = useCallback(async (provinceId: number) => {
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    const reqId = ++requestIdRef.current
    setState((prev) => ({
      ...prev,
      loadingMunicipalities: true,
      error: null,
    }))

    try {
      const municipalities = await fetchMunicipalitiesByProvince(provinceId, controller.signal)
      // Descartar si hubo otra solicitud más reciente (evita race condition A -> B -> A)
      if (requestIdRef.current !== reqId || controller.signal.aborted) return

      lastFetchedProvinceRef.current = provinceId
      setState((prev) => ({
        ...prev,
        municipalities,
        loadingMunicipalities: false,
        error: null,
      }))

      // Validación persistida: verificar que el municipio seleccionado guardado pertenezca a esta provincia
      setSelectedMunicipalityState((currentMunId) => {
        if (currentMunId === null) return null
        const exists = municipalities.some((m) => m.id === currentMunId)
        if (!exists) {
          try {
            localStorage.removeItem(STORAGE_KEY_MUNICIPALITY)
          } catch {
            // ignore
          }
          return null
        }
        return currentMunId
      })
    } catch (err: unknown) {
      if (requestIdRef.current !== reqId || controller.signal.aborted) return
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'No se pudieron cargar los municipios.'
      setState((prev) => ({
        ...prev,
        loadingMunicipalities: false,
        error: message,
      }))
    }
  }, [])

  const selectProvince = useCallback(
    (provinceId: number | null) => {
      setSelectedProvinceState(provinceId)
      setSelectedMunicipality(null)

      try {
        if (provinceId === null) {
          localStorage.setItem(STORAGE_KEY_PROVINCE, 'null')
          localStorage.removeItem(STORAGE_KEY_MUNICIPALITY)
        } else {
          localStorage.setItem(STORAGE_KEY_PROVINCE, String(provinceId))
          localStorage.removeItem(STORAGE_KEY_MUNICIPALITY)
        }
      } catch {
        // ignore
      }

      if (provinceId === null) {
        abortRef.current?.abort()
        abortRef.current = null
        requestIdRef.current += 1
        lastFetchedProvinceRef.current = null
        setState((prev) => ({
          ...prev,
          municipalities: [],
          loadingMunicipalities: false,
          error: null,
        }))
      }
      // La carga de municipios para provinceId !== null se dispara en el useEffect de selectedProvince,
      // evitando una doble petición y aborto inmediato en el primer render.
    },
    [setSelectedMunicipality],
  )

  const retry = useCallback(() => {
    if (selectedProvince !== null) {
      lastFetchedProvinceRef.current = null
      void loadMunicipalitiesForProvince(selectedProvince)
    }
  }, [selectedProvince, loadMunicipalitiesForProvince])

  // Carga inicial sincronizada si había una provincia guardada al arrancar
  useEffect(() => {
    if (selectedProvince !== null && lastFetchedProvinceRef.current !== selectedProvince) {
      void loadMunicipalitiesForProvince(selectedProvince)
    }
    return () => {
      abortRef.current?.abort()
    }
  }, [selectedProvince, loadMunicipalitiesForProvince])

  return useMemo(
    () => ({
      provinces: state.provinces,
      municipalities: state.municipalities,
      loadingProvinces: state.loadingProvinces,
      loadingMunicipalities: state.loadingMunicipalities,
      error: state.error,
      selectedProvince,
      selectedMunicipality,
      selectProvince,
      setSelectedMunicipality,
      retry,
    }),
    [
      state.provinces,
      state.municipalities,
      state.loadingProvinces,
      state.loadingMunicipalities,
      state.error,
      selectedProvince,
      selectedMunicipality,
      selectProvince,
      setSelectedMunicipality,
      retry,
    ],
  )
}
