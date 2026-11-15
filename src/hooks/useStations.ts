import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  fetchStationsByProvince,
  fetchStationsForProvinces,
  fetchStationsNationwide,
  getCachedStationsSync,
} from '../services/stationsService'
import type { Station } from '../types'

export interface UseStationsResult {
  stations: Station[]
  loading: boolean
  error: string | null
  retry: () => void
  updatedAt: number | null
  isRevalidating: boolean
}

const STALE_CHECK_INTERVAL_MS = 5 * 60 * 1000 // 5 minutos de intervalo para comprobación periódica

/**
 * Hook para la carga y gestión reactiva de estaciones de servicio.
 *
 * Contrato de integración:
 * - provinceId: ID oficial de la provincia o null para ámbito nacional.
 * - enabled: permite diferir o pausar la carga inicial (ej. coordinado con App).
 * - adjacentProvinceIds: IDs de provincias limítrofes para búsquedas transfronterizas.
 */
export function useStations(
  provinceId: number | null,
  enabled: boolean = true,
  adjacentProvinceIds?: number[],
): UseStationsResult {
  const adjacentKey = adjacentProvinceIds ? [...adjacentProvinceIds].sort().join(',') : ''

  const initialCached = useMemo(() => {
    if (!enabled) return null
    const adjacentIds = adjacentKey ? adjacentKey.split(',').map(Number) : undefined
    return getCachedStationsSync(provinceId, adjacentIds)
  }, [provinceId, adjacentKey, enabled])

  const [stations, setStations] = useState<Station[]>(() => initialCached?.data ?? [])
  const [loading, setLoading] = useState<boolean>(() => {
    if (!enabled) return false
    return initialCached ? !initialCached.isFresh : true
  })
  const [isRevalidating, setIsRevalidating] = useState<boolean>(() => {
    if (!enabled) return false
    return initialCached ? !initialCached.isFresh : false
  })
  const [error, setError] = useState<string | null>(null)
  const [updatedAt, setUpdatedAt] = useState<number | null>(
    () => initialCached?.timestamp ?? null,
  )
  const [reloadTrigger, setReloadTrigger] = useState(0)
  const forceRefreshRef = useRef(false)

  // Carga de datos principal con Stale-While-Revalidate
  useEffect(() => {
    if (!enabled) {
      setLoading(false)
      setIsRevalidating(false)
      return
    }

    let cancelled = false
    const adjacentIds = adjacentKey ? adjacentKey.split(',').map(Number) : []
    const forceRefresh = forceRefreshRef.current
    forceRefreshRef.current = false
    const cached = getCachedStationsSync(provinceId, adjacentIds)

    if (cached) {
      setStations(cached.data)
      setUpdatedAt(cached.timestamp)
      if (cached.isFresh && !forceRefresh) {
        setLoading(false)
        setIsRevalidating(false)
        setError(null)
        return
      }
      // Datos stale: mostramos lo que tenemos pero revalidamos en fondo
      setLoading(false)
      setIsRevalidating(true)
    } else {
      // Sin caché: estado de carga inicial completo
      setStations([])
      setLoading(true)
      setIsRevalidating(false)
      setError(null)
    }

    const loadPromise = async () => {
      if (provinceId === null) {
        return fetchStationsNationwide({ forceRefresh })
      }
      if (adjacentIds.length > 0) {
        const provinceList = Array.from(new Set([provinceId, ...adjacentIds]))
        return fetchStationsForProvinces(provinceList, undefined, { forceRefresh })
      }
      return fetchStationsByProvince(provinceId, undefined, { forceRefresh })
    }

    loadPromise()
      .then((freshStations) => {
        if (cancelled) return
        setStations(freshStations)
        setLoading(false)
        setIsRevalidating(false)
        setError(null)
        setUpdatedAt(Date.now())
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setLoading(false)
        setIsRevalidating(false)
        // Errores no disfrazados: se exponen de forma transparente
        const message =
          err instanceof Error && err.message
            ? err.message
            : 'No se pudieron actualizar los precios oficiales de las estaciones.'
        setError(message)
      })

    return () => {
      cancelled = true
    }
  }, [provinceId, adjacentKey, enabled, reloadTrigger])

  // Refresco periódico y revalidación al recuperar el foco de ventana o visibilidad
  useEffect(() => {
    if (!enabled) return

    const adjacentIds = adjacentKey ? adjacentKey.split(',').map(Number) : []

    const checkAndRefresh = () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
        return
      }
      const cached = getCachedStationsSync(provinceId, adjacentIds)
      if (!cached || !cached.isFresh) {
        setReloadTrigger((prev) => prev + 1)
      }
    }

    const onFocus = () => {
      checkAndRefresh()
    }

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        checkAndRefresh()
      }
    }

    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onVisibilityChange)
    const intervalTimer = setInterval(checkAndRefresh, STALE_CHECK_INTERVAL_MS)

    return () => {
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      clearInterval(intervalTimer)
    }
  }, [provinceId, adjacentKey, enabled])

  const retry = useCallback(() => {
    setError(null)
    forceRefreshRef.current = true
    setReloadTrigger((prev) => prev + 1)
  }, [])

  return {
    stations,
    loading,
    error,
    retry,
    updatedAt,
    isRevalidating,
  }
}
