import { useCallback, useEffect, useRef, useState } from 'react'
import type { Coordinates, GeolocationAccuracy, GeolocationState } from '../types'
import { FALLBACK_CENTER } from '../utils/constants'

export interface UseGeolocationResult extends GeolocationState {
  coords: Coordinates | null
  accuracy: GeolocationAccuracy
  isExact: boolean
  isApprox: boolean
  effectiveCenter: Coordinates
  retry: () => void
}

function isValidCoordinates(lat: unknown, lng: unknown): boolean {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    !Number.isNaN(lat) &&
    !Number.isNaN(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  )
}

async function fetchIpLocation(signal?: AbortSignal): Promise<Coordinates | null> {
  if (signal?.aborted) return null
  const timeoutController = new AbortController()
  const onExternalAbort = () => timeoutController.abort()
  signal?.addEventListener('abort', onExternalAbort, { once: true })
  const timer = setTimeout(() => timeoutController.abort(), 3000)

  try {
    const res = await fetch('https://ipapi.co/json/', { signal: timeoutController.signal })
    if (res.ok) {
      const data = (await res.json()) as { latitude?: number; longitude?: number }
      if (isValidCoordinates(data.latitude, data.longitude)) {
        return { lat: data.latitude as number, lng: data.longitude as number }
      }
    }
  } catch {
    // Fallback silencioso
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onExternalAbort)
  }
  return null
}

export function useGeolocation(): UseGeolocationResult {
  const [state, setState] = useState<{
    coords: Coordinates | null
    loading: boolean
    error: string | null
    permissionDenied: boolean
    accuracy: GeolocationAccuracy
  }>({
    coords: null,
    loading: true,
    error: null,
    permissionDenied: false,
    accuracy: 'none',
  })
  const requestIdRef = useRef(0)
  const ipAbortRef = useRef<AbortController | null>(null)

  const requestPosition = useCallback((isRetry = false) => {
    const reqId = ++requestIdRef.current
    ipAbortRef.current?.abort()
    const ipController = new AbortController()
    ipAbortRef.current = ipController

    setState((prev) => ({
      ...prev,
      loading: true,
      error: null,
    }))

    const tryIpFallback = async (denied: boolean, msg: string) => {
      const ipCoords = await fetchIpLocation(ipController.signal)
      if (requestIdRef.current !== reqId) return
      if (ipCoords) {
        setState({
          coords: ipCoords,
          loading: false,
          error: denied ? 'Ubicación aproximada por red (permiso GPS denegado).' : null,
          permissionDenied: denied,
          accuracy: 'approx',
        })
      } else {
        setState({
          coords: null,
          loading: false,
          error: msg,
          permissionDenied: denied,
          accuracy: 'none',
        })
      }
    }

    if (typeof window === 'undefined' || !('geolocation' in navigator)) {
      void tryIpFallback(false, 'Tu navegador no soporta geolocalización GPS.')
      return
    }

    const onExactSuccess = (pos: GeolocationPosition) => {
      if (requestIdRef.current !== reqId) return
      setState({
        coords: { lat: pos.coords.latitude, lng: pos.coords.longitude },
        loading: false,
        error: null,
        permissionDenied: false,
        accuracy: 'exact',
      })
    }

    const onLowAccuracyError = (err: GeolocationPositionError) => {
      if (requestIdRef.current !== reqId) return
      const denied = err.code === err.PERMISSION_DENIED
      void tryIpFallback(
        denied,
        denied
          ? 'Permiso de ubicación denegado.'
          : 'No se pudo obtener la señal GPS.',
      )
    }

    const onHighAccuracyError = (err: GeolocationPositionError) => {
      if (requestIdRef.current !== reqId) return
      if (err.code === err.PERMISSION_DENIED) {
        void tryIpFallback(true, 'Permiso de ubicación denegado.')
        return
      }
      // Intento secundario con menor precisión (triangulación WiFi/móvil)
      navigator.geolocation.getCurrentPosition(
        onExactSuccess,
        onLowAccuracyError,
        {
          enableHighAccuracy: false,
          timeout: 7000,
          maximumAge: isRetry ? 0 : 60000,
        },
      )
    }

    navigator.geolocation.getCurrentPosition(
      onExactSuccess,
      onHighAccuracyError,
      {
        enableHighAccuracy: true,
        timeout: 5000,
        maximumAge: isRetry ? 0 : 30000,
      },
    )
  }, [])

  useEffect(() => {
    requestPosition(false)
    return () => {
      requestIdRef.current += 1
      ipAbortRef.current?.abort()
      ipAbortRef.current = null
    }
  }, [requestPosition])

  const retry = useCallback(() => {
    requestPosition(true)
  }, [requestPosition])

  return {
    coords: state.coords,
    loading: state.loading,
    error: state.error,
    permissionDenied: state.permissionDenied,
    accuracy: state.accuracy,
    isExact: state.accuracy === 'exact',
    isApprox: state.accuracy === 'approx',
    effectiveCenter: state.coords ?? FALLBACK_CENTER,
    retry,
  }
}
