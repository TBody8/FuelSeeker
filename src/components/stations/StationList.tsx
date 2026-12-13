import { useEffect, useRef, useState } from 'react'
import { AlertCircle, ChevronDown, PackageSearch, RotateCcw } from 'lucide-react'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import type { FuelType, Station } from '../../types'
import { haversineKm } from '../../utils/geo'
import { StationCard } from './StationCard'
import { StationCardSkeleton } from './StationCardSkeleton'

gsap.registerPlugin(useGSAP)

interface StationListProps {
  stations: Station[]
  loading: boolean
  error: string | null
  fuelType: FuelType
  center: { lat: number; lng: number }
  marketRange: { min: number; max: number } | null
  selectedId: string | null
  onSelect: (station: Station) => void
  onRetry?: () => void
  renderHistory: (station: Station) => React.ReactNode
}

const PAGE_SIZE = 30

export function StationList({
  stations,
  loading,
  error,
  fuelType,
  center,
  marketRange,
  selectedId,
  onSelect,
  onRetry,
  renderHistory,
}: StationListProps) {
  const listRef = useRef<HTMLUListElement>(null)
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)

  // Reiniciar paginación al cambiar el conjunto principal o combustible
  useEffect(() => {
    setVisibleCount(PAGE_SIZE)
  }, [stations, fuelType])

  // Si se selecciona una estación desde el mapa que está más allá del corte actual, expandir hasta incluirla
  useEffect(() => {
    if (!selectedId) return
    const idx = stations.findIndex((s) => s.id === selectedId)
    if (idx >= visibleCount) {
      setVisibleCount(idx + PAGE_SIZE)
    }
  }, [selectedId, stations, visibleCount])

  const visibleStations = stations.slice(0, visibleCount)
  const remaining = stations.length - visibleStations.length

  useGSAP(
    () => {
      if (loading || stations.length === 0 || !listRef.current) return

      // Evitar trabajo innecesario si la lista está oculta en el DOM (ej. aside en móvil o drawer cerrado)
      if (listRef.current.offsetParent === null) return

      const prefersReduced =
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches

      if (prefersReduced) return

      const items = listRef.current.querySelectorAll('.station-item')
      if (items.length === 0) return

      // Animamos con stagger solo los primeros 8 elementos visibles para óptimo rendimiento
      const itemsToAnimate = Array.from(items).slice(0, 8)

      gsap.fromTo(
        itemsToAnimate,
        { autoAlpha: 0, y: 12 },
        {
          autoAlpha: 1,
          y: 0,
          duration: 0.24,
          stagger: 0.05,
          ease: 'power2.out',
          clearProps: 'all',
        },
      )
    },
    { dependencies: [stations, loading, fuelType], scope: listRef },
  )

  if (loading) {
    return (
      <div className="space-y-2.5" role="status" aria-label="Cargando estaciones">
        {Array.from({ length: 6 }).map((_, i) => (
          <StationCardSkeleton key={i} />
        ))}
      </div>
    )
  }

  if (error && stations.length === 0) {
    return (
      <div
        role="alert"
        className="flex flex-col items-center gap-3 py-10 text-center"
      >
        <AlertCircle className="h-8 w-8 text-red-600 dark:text-red-400" aria-hidden="true" />
        <p className="text-sm text-ink-soft dark:text-slate-300">{error}</p>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-ink shadow-tight transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
          >
            <RotateCcw size={13} aria-hidden="true" />
            <span>Reintentar</span>
          </button>
        )}
      </div>
    )
  }

  if (stations.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 py-10 text-center">
        <PackageSearch className="h-8 w-8 text-ink-faint" aria-hidden="true" />
        <p className="text-sm font-semibold text-ink-soft dark:text-slate-300">
          No hay estaciones con precios en este radio.
        </p>
        <p className="text-xs text-ink-faint dark:text-slate-400">
          Prueba a ampliar el radio de búsqueda o seleccionar otra localidad.
        </p>
      </div>
    )
  }

  return (
    <>
      {error && (
        <div
          role="alert"
          className="mb-2.5 flex items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 p-2 text-xs text-red-800 dark:border-red-900/40 dark:bg-red-950/40 dark:text-red-200"
        >
          <div className="flex min-w-0 items-center gap-1.5">
            <AlertCircle size={14} className="shrink-0" aria-hidden="true" />
            <span className="truncate">{error}</span>
          </div>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded px-2.5 py-1 font-semibold text-red-800 underline hover:bg-red-100 dark:text-red-200 dark:hover:bg-red-900/50"
            >
              <RotateCcw size={12} aria-hidden="true" />
              <span>Reintentar</span>
            </button>
          )}
        </div>
      )}
      <ul ref={listRef} className="space-y-2.5" aria-label="Lista de gasolineras">
        {visibleStations.map((station, index) => (
          <li key={station.id} className="station-item">
            <StationCard
              station={station}
              fuelType={fuelType}
              distanceKm={haversineKm(
                { lat: station.lat, lng: station.lng },
                center,
              )}
              marketRange={marketRange}
              cheapest={index === 0}
              selected={station.id === selectedId}
              onSelect={onSelect}
            >
              {renderHistory(station)}
            </StationCard>
          </li>
        ))}
      </ul>
      {remaining > 0 && (
        <div className="mt-3 flex justify-center">
          <button
            type="button"
            onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-ink-soft shadow-tight transition-colors hover:border-accent hover:text-accent dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-emerald-500 dark:hover:text-emerald-300"
          >
            <ChevronDown size={14} aria-hidden="true" />
            <span>Mostrar {Math.min(remaining, PAGE_SIZE)} más ({remaining} restantes)</span>
          </button>
        </div>
      )}
    </>
  )
}
