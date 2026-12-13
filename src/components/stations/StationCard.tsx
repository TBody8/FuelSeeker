import { useEffect, useId, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, Clock, CreditCard, ExternalLink, Navigation } from 'lucide-react'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import type { FuelType, Station } from '../../types'
import { formatDistance } from '../../utils/geo'
import { formatPrice, stationMapsUrl } from '../../utils/format'
import { getStationAffiliation } from '../../utils/stationAffiliations'
import { Badge } from '../ui/Badge'

gsap.registerPlugin(useGSAP)

interface StationCardProps {
  station: Station
  fuelType: FuelType
  distanceKm: number
  marketRange: { min: number; max: number } | null
  cheapest: boolean
  selected: boolean
  onSelect: (station: Station) => void
  children?: React.ReactNode
}

export function StationCard({
  station,
  fuelType,
  distanceKm,
  marketRange,
  cheapest,
  selected,
  onSelect,
  children,
}: StationCardProps) {
  const [expanded, setExpanded] = useState(false)
  const historyPanelId = useId()
  const cardRef = useRef<HTMLElement>(null)
  const historyRef = useRef<HTMLDivElement>(null)

  const affiliation = getStationAffiliation(station.brand, station.address, station.id, station.priceSource)

  // Auto-scroll al seleccionar desde el mapa o lista
  useEffect(() => {
    if (selected && cardRef.current) {
      const prefersReduced =
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
      cardRef.current.scrollIntoView({
        behavior: prefersReduced ? 'auto' : 'smooth',
        block: 'nearest',
      })
    }
  }, [selected])

  // Micro-feedback táctil GSAP al seleccionar (respetando prefers-reduced-motion)
  useGSAP(
    () => {
      if (!selected || !cardRef.current) return
      const prefersReduced =
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
      if (prefersReduced) return

      gsap.fromTo(
        cardRef.current,
        { scale: 0.985 },
        { scale: 1, duration: 0.22, ease: 'back.out(1.5)' },
      )
    },
    { dependencies: [selected], scope: cardRef },
  )

  // Animación de despliegue suave del histórico
  useGSAP(
    () => {
      if (!expanded || !historyRef.current) return
      const prefersReduced =
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
      if (prefersReduced) return

      gsap.fromTo(
        historyRef.current,
        { autoAlpha: 0, y: 8 },
        { autoAlpha: 1, y: 0, duration: 0.22, ease: 'power2.out' },
      )
    },
    { dependencies: [expanded], scope: historyRef },
  )

  const price =
    fuelType === 'gasoline95' ? station.priceGasoline95 : station.priceDieselA

  const priceTier =
    price !== null && marketRange
      ? (() => {
          const span = marketRange.max - marketRange.min
          if (span < 0.05) return { cls: 'text-ink dark:text-slate-100', label: 'Precio similar en la zona' }
          const ratio = (price - marketRange.min) / span
          return ratio <= 0.33
            ? { cls: 'text-emerald-700 dark:text-emerald-400', label: 'Precio económico en la zona' }
            : ratio >= 0.66
              ? { cls: 'text-red-700 dark:text-red-400', label: 'Precio alto en la zona' }
              : { cls: 'text-amber-700 dark:text-amber-400', label: 'Precio medio en la zona' }
        })()
      : { cls: 'text-ink dark:text-slate-100', label: '' }

  const handleExpand = () => {
    setExpanded((prev) => !prev)
  }

  return (
    <article
      ref={cardRef}
      className={`group rounded-xl border p-2.5 transition-colors duration-200 ${
        selected
          ? 'border-accent ring-2 ring-accent/30 bg-emerald-500/10 shadow-sm dark:border-emerald-500/60 dark:bg-emerald-500/15'
          : 'border-slate-200/80 bg-white/90 hover:border-slate-300 hover:shadow-tight dark:border-slate-800 dark:bg-slate-900/60 dark:hover:border-slate-700'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        {/* Botón nativo para selección de estación accesible por teclado sin anidamiento inválido */}
        <button
          type="button"
          onClick={() => onSelect(station)}
          aria-pressed={selected}
          aria-label={`Seleccionar estación ${station.brand}, ${station.address}. Precio: ${formatPrice(price)}`}
          className="flex min-w-0 flex-1 items-start text-left rounded-lg p-1 -m-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <div className="min-w-0 flex-1">
            <div className="mb-1 flex flex-wrap items-center gap-1">
              {cheapest && (
                <Badge tone="accent" className="text-[10px] px-1.5 py-0">
                  Más barata
                </Badge>
              )}
              {affiliation && (
                <span
                  className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-bold ${affiliation.badgeClass}`}
                >
                  <CreditCard size={10} aria-hidden="true" />
                  {affiliation.badgeText}
                </span>
              )}
            </div>
            <h3 className="truncate text-xs font-bold text-ink dark:text-slate-100 sm:text-sm">
              {station.brand}
            </h3>
            <p className="mt-0.5 line-clamp-1 text-xs leading-tight text-ink-soft dark:text-slate-400">
              {station.address}
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs font-medium text-ink-faint dark:text-slate-400">
              <span className="inline-flex items-center gap-0.5">
                <Navigation size={11} aria-hidden="true" />
                {formatDistance(distanceKm)}
              </span>
              <span className="truncate">{station.municipality}</span>
            </div>
            {station.schedule && (
              <p className="mt-1 flex items-center gap-1 text-[11px] text-ink-faint dark:text-slate-400">
                <Clock size={11} className="shrink-0" aria-hidden="true" />
                <span className="truncate">{station.schedule}</span>
              </p>
            )}
          </div>
        </button>

        {/* Acciones y precio (separados del botón principal) */}
        <div className="flex shrink-0 flex-col items-end gap-0.5">
          <span
            title={priceTier.label || undefined}
            className={`price-nums text-base font-extrabold leading-none sm:text-lg ${priceTier.cls}`}
          >
            {formatPrice(price)}
            {priceTier.label && <span className="sr-only"> ({priceTier.label})</span>}
          </span>
          {affiliation?.type === 'costco' && (
            <span className="text-[11px] font-bold tracking-tight text-emerald-800 dark:text-emerald-300">
              {station.priceSource ? 'Precio socio' : 'Socio estimado'}
            </span>
          )}
          <a
            href={stationMapsUrl(station.lat, station.lng)}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Abrir ruta en Google Maps a ${station.brand}, ${station.address}`}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-end gap-1 text-xs font-semibold text-accent transition-colors duration-150 hover:text-accent-strong dark:text-emerald-400 dark:hover:text-emerald-300"
          >
            <ExternalLink size={12} aria-hidden="true" />
            <span>Maps</span>
          </a>
        </div>
      </div>

      {affiliation && (
        <div className={`mt-1.5 text-[11px] leading-snug ${affiliation.textClass}`}>
          <span>{affiliation.note}</span>
          {station.priceSource && (
            <a
              href={station.priceSource.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="ml-1.5 inline-flex items-center py-1 font-semibold underline"
            >
              Ver publicación
            </a>
          )}
        </div>
      )}

      {/* Control de histórico con touch area >= 44px */}
      <div className="mt-1 flex items-center justify-between border-t border-slate-100 pt-0.5 dark:border-slate-800/80">
        <button
          type="button"
          onClick={handleExpand}
          aria-expanded={expanded}
          aria-controls={historyPanelId}
          aria-label={expanded ? `Ocultar evolución anual de ${station.brand}` : `Ver evolución anual de precios de ${station.brand}`}
          className="inline-flex min-h-[44px] items-center gap-1 text-xs font-semibold text-ink-soft transition-colors duration-150 hover:text-accent dark:text-slate-300 dark:hover:text-emerald-400"
        >
          {expanded ? (
            <>
              <span>Ocultar histórico</span>
              <ChevronUp size={14} aria-hidden="true" />
            </>
          ) : (
            <>
              <span>{affiliation?.type === 'costco' ? 'Histórico de socios' : 'Evolución anual'}</span>
              <ChevronDown size={14} aria-hidden="true" />
            </>
          )}
        </button>
      </div>

      {expanded ? (
        <div
          id={historyPanelId}
          ref={historyRef}
          className="mt-2"
        >
          {children}
        </div>
      ) : null}
    </article>
  )
}
