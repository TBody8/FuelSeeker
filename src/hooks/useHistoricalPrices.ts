import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchSharedStationHistory } from '../services/stationHistoryService'
import type { HistoricalStationPoint, Station } from '../types'

interface HistoricalState {
  data: HistoricalStationPoint[]
  loading: boolean
  progress: number
  error: string | null
  warning: string | null
}

export function useHistoricalPrices(station: Station | null, enabled = true) {
  const [state, setState] = useState<HistoricalState>({
    data: [],
    loading: false,
    progress: 0,
    error: null,
    warning: null,
  })
  const requestId = useRef(0)
  const controllerRef = useRef<AbortController | null>(null)
  const stationRef = useRef<Station | null>(station)
  stationRef.current = station
  const stationId = station?.id ?? null
  const provinceId = station?.provinceId ?? null

  const load = useCallback(async (target: Station) => {
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller

    const id = ++requestId.current

    setState({ data: [], loading: true, progress: 0, error: null, warning: null })

    try {
      const result = await fetchSharedStationHistory(target, controller.signal, (done, total) => {
        if (requestId.current === id && !controller.signal.aborted) {
          setState((prev) => ({ ...prev, progress: total > 0 ? done / total : 1 }))
        }
      })
      if (requestId.current !== id || controller.signal.aborted) return
      setState({
        data: result.data, loading: false, progress: 1, error: null,
        warning: result.missingDates.length
          ? `No se pudieron cargar ${result.missingDates.length} fechas. Se muestran las disponibles.`
          : null,
      })
    } catch (err: unknown) {
      if (controller.signal.aborted || requestId.current !== id) {
        return
      }
      setState({
        data: [],
        loading: false,
        progress: 0,
        error:
          err instanceof Error && err.message
            ? err.message
            : 'No se pudo cargar el historial de precios.',
        warning: null,
      })
    }
  }, [])

  useEffect(() => {
    const current = stationRef.current
    if (!current || !stationId || !enabled) {
      requestId.current += 1
      controllerRef.current?.abort()
      controllerRef.current = null
      setState({ data: [], loading: false, progress: 0, error: null, warning: null })
      return
    }
    void load(current)
    return () => {
      requestId.current += 1
      controllerRef.current?.abort()
      controllerRef.current = null
    }
  }, [stationId, provinceId, enabled, load])

  return { ...state, load }
}
