import { useCallback, useEffect, useRef, useState } from 'react'
import type { NationalFeed } from '../../server/national-feed.js'
import { readNationalCache, saveNationalCache, validateNationalFeed } from '../services/nationalService'

declare global {
  interface Window {
    __nationalFeedPromise?: Promise<unknown>
    __nationalFeedStartedAt?: number
  }
}

const madridClockFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Madrid',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

export function useNationalAverage(enabled: boolean, period: '1y' | '5y' = '1y') {
  const [feed, setFeed] = useState<NationalFeed | null>(readNationalCache)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [refreshError, setRefreshError] = useState<string | null>(null)
  const controllerRef = useRef<AbortController | null>(null)

  const load = useCallback(async (useBootstrap = false) => {
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setLoading(true)
    try {
      let result: unknown = null
      if (useBootstrap && Date.now() - (window.__nationalFeedStartedAt ?? 0) < 60000) {
        result = await window.__nationalFeedPromise
        if (controller.signal.aborted) return
      }
      if (!result) {
        const response = await fetch('/api/national-averages', {
          cache: 'no-store',
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
        })
        if (!response.ok) throw new Error('No se pudo leer la serie nacional del servidor.')
        result = await response.json()
      }
      validateNationalFeed(result)
      if (controller.signal.aborted) return
      saveNationalCache(result)
      setFeed(result)
      setError(null)
      setRefreshError(null)
    } catch (err) {
      if (controller.signal.aborted) return
      const message = err instanceof Error ? err.message : 'No se pudo cargar la media nacional.'
      setError(message)
      setRefreshError('No se pudo actualizar la serie. Se muestran los últimos datos guardados.')
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!enabled) return
    void load(true)
    let refreshedDay = ''
    const timer = window.setInterval(() => {
      const parts = Object.fromEntries(
        madridClockFormatter.formatToParts().map((part) => [part.type, part.value]),
      )
      const day = `${parts.year}-${parts.month}-${parts.day}`
      const hour = Number(parts.hour)
      const minute = Number(parts.minute)
      if ((hour > 6 || (hour === 6 && minute >= 2)) && refreshedDay !== day) {
        refreshedDay = day
        void load()
      }
    }, 60000)
    return () => {
      window.clearInterval(timer)
      controllerRef.current?.abort()
    }
  }, [enabled, load])

  const reload = useCallback(() => load(false), [load])
  const stale = feed?.updatedAt && Date.now() - Date.parse(feed.updatedAt) > 36 * 3600000
  return {
    data: feed?.periods[period] ?? [],
    loading: !feed && loading,
    progress: feed ? 1 : 0,
    error: feed ? null : error,
    warning: feed
      ? refreshError || (feed.lastError ? 'La última sincronización con MITECO no se completó. Se muestran las fechas disponibles.' : null) ||
        (stale ? 'La serie lleva más de 36 horas sin sincronizarse. Consulta la fecha de los datos.' : null)
      : null,
    load: reload,
  }
}
