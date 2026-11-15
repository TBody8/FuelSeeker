import { useCallback, useEffect, useRef, useState } from 'react'
import {
  fetchMunicipalitiesByProvince,
  fetchProvinces,
} from '../services/listingsService'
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

function getValidInitialMunicipality(): number | null {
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
  const [selectedMunicipality, setSelectedMunicipalityState] = useState<number | null>(getValidInitialMunicipality)

  const activeProvinceRequestRef = useRef<number | null>(null)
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
    activeProvinceRequestRef.current = provinceId
    setState((prev) => ({
      ...prev,
      loadingMunicipalities: true,
      error: null,
    }))

    try {
      const municipalities = await fetchMunicipalitiesByProvince(provinceId)
      // Descartar si el usuario cambió de provincia mientras respondía la API
      if (activeProvinceRequestRef.current !== provinceId) return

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
    } catch {
      if (activeProvinceRequestRef.current !== provinceId) return
      setState((prev) => ({
        ...prev,
        loadingMunicipalities: false,
        error: 'No se pudieron cargar los municipios.',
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
        activeProvinceRequestRef.current = null
        lastFetchedProvinceRef.current = null
        setState((prev) => ({
          ...prev,
          municipalities: [],
          loadingMunicipalities: false,
          error: null,
        }))
        return
      }

      void loadMunicipalitiesForProvince(provinceId)
    },
    [loadMunicipalitiesForProvince, setSelectedMunicipality],
  )

  const retry = useCallback(() => {
    if (selectedProvince !== null) {
      void loadMunicipalitiesForProvince(selectedProvince)
    }
  }, [selectedProvince, loadMunicipalitiesForProvince])

  // Carga inicial sincronizada si había una provincia guardada al arrancar
  useEffect(() => {
    if (
      selectedProvince !== null &&
      lastFetchedProvinceRef.current !== selectedProvince &&
      activeProvinceRequestRef.current !== selectedProvince
    ) {
      void loadMunicipalitiesForProvince(selectedProvince)
    }
  }, [selectedProvince, loadMunicipalitiesForProvince])

  // Carga catálogo de provincias (rápido en memoria)
  useEffect(() => {
    let cancelled = false
    void fetchProvinces().then((provinces) => {
      if (!cancelled) {
        setState((prev) => ({ ...prev, provinces, loadingProvinces: false }))
      }
    })
    return () => {
      cancelled = true
    }
  }, [])

  return {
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
  }
}
