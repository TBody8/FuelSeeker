import { useEffect, useRef } from 'react'
import { useMap } from 'react-leaflet'
import type { Coordinates } from '../../types'

interface FlyToCenterProps {
  center: Coordinates
  counter: number
  zoom?: number
}

// Sincroniza la cámara al centro cuando cambia la localidad o se solicita re-centrar explícitamente.
export function FlyToCenter({ center, counter, zoom }: FlyToCenterProps) {
  const map = useMap()
  const prevCounterRef = useRef(counter)

  useEffect(() => {
    // Solo vuela si el contador cambió positivamente (evita vuelos espontáneos en re-renders)
    if (counter < 1 || counter === prevCounterRef.current) return
    prevCounterRef.current = counter

    const targetZoom = zoom ?? Math.max(map.getZoom(), 11)
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches

    if (prefersReducedMotion) {
      map.setView([center.lat, center.lng], targetZoom, { animate: false })
    } else {
      map.flyTo([center.lat, center.lng], targetZoom, {
        duration: 0.8,
        easeLinearity: 0.25,
      })
    }
  }, [counter, zoom, center.lat, center.lng, map])

  return null
}
