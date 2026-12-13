import { useEffect, useMemo, useRef } from 'react'
import { MapContainer, Marker, Popup, TileLayer, useMap } from 'react-leaflet'
import L from 'leaflet'
import type { Coordinates, FuelType, Station } from '../../types'
import { clampRadius } from '../../utils/constants'
import { RadiusCircle } from './RadiusCircle'
import { StationCluster } from './StationCluster'
import { FlyToCenter } from './FlyToCenter'
import { LocateButton } from '../controls/LocateButton'

const userLocationIcon = L.divIcon({
  className: '',
  html: '<div class="user-location-marker"></div>',
  iconSize: [18, 18],
  iconAnchor: [9, 9],
})

function LocateControl({
  userCoords,
  loading,
  permissionDenied,
  onLocate,
  onRetry,
}: {
  userCoords: Coordinates | null
  loading: boolean
  permissionDenied: boolean
  onLocate?: () => void
  onRetry?: () => void
}) {
  const map = useMap()
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    L.DomEvent.disableClickPropagation(el)
    L.DomEvent.disableScrollPropagation(el)
  }, [])

  const handleLocate = () => {
    if (!userCoords) return
    if (onLocate) {
      onLocate()
      return
    }
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches

    if (prefersReducedMotion) {
      map.setView([userCoords.lat, userCoords.lng], 14, { animate: false })
    } else {
      map.flyTo([userCoords.lat, userCoords.lng], 14, { duration: 0.8 })
    }
  }

  return (
    <div ref={containerRef} className="leaflet-top leaflet-left" style={{ left: '46px', top: '10px' }}>
      <div className="leaflet-control m-0">
        <LocateButton
          userCoords={userCoords}
          loading={loading}
          permissionDenied={permissionDenied}
          onLocate={handleLocate}
          onRetry={onRetry}
        />
      </div>
    </div>
  )
}

function FlyToStation({
  station,
  selectionTick,
}: {
  station: Station | null
  selectionTick: number
}) {
  const map = useMap()
  const prevKeyRef = useRef<string | null>(null)

  useEffect(() => {
    if (!station) {
      prevKeyRef.current = null
      return
    }
    const key = `${station.id}:${selectionTick}`
    if (key !== prevKeyRef.current) {
      prevKeyRef.current = key
      const currentZoom = map.getZoom()
      const targetZoom = currentZoom < 14 ? 14 : currentZoom
      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches

      if (prefersReducedMotion) {
        map.setView([station.lat, station.lng], targetZoom, { animate: false })
      } else {
        map.flyTo([station.lat, station.lng], targetZoom, {
          duration: 0.8,
          easeLinearity: 0.25,
        })
      }
    }
  }, [station, selectionTick, map])

  return null
}

interface MapViewProps {
  center: Coordinates
  stations: Station[]
  radiusKm: number
  fuelType: FuelType
  selectedStationId: string | null
  selectionTick?: number
  theme: 'light' | 'dark'
  flyCounter: number
  targetZoom?: number
  showRadius?: boolean
  userCoords?: Coordinates | null
  isExactLocation?: boolean
  loadingLocation?: boolean
  permissionDenied?: boolean
  onRetryLocation?: () => void
  onLocateMe?: () => void
  onSelectStation: (station: Station) => void
}

export function MapView({
  center,
  stations,
  radiusKm,
  fuelType,
  selectedStationId,
  selectionTick = 0,
  flyCounter,
  targetZoom,
  showRadius = true,
  userCoords,
  isExactLocation = true,
  loadingLocation = false,
  permissionDenied = false,
  onRetryLocation,
  onLocateMe,
  onSelectStation,
}: MapViewProps) {
  const validatedRadiusKm = clampRadius(radiusKm)

  // Rango de precios del mercado actual (contexto para colorear marcadores).
  const marketRange = useMemo(() => {
    const prices = stations
      .map((s) => (fuelType === 'gasoline95' ? s.priceGasoline95 : s.priceDieselA))
      .filter((p): p is number => p !== null)
    if (prices.length === 0) return null
    return {
      min: Math.min(...prices),
      max: Math.max(...prices),
    }
  }, [stations, fuelType])

  const selectedStation = useMemo(
    () => stations.find((s) => s.id === selectedStationId) ?? null,
    [stations, selectedStationId],
  )

  const tileUrl = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
  const tileAttribution =
    '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> colaboradores'

  return (
    <MapContainer
      center={[center.lat, center.lng]}
      zoom={targetZoom ?? 6}
      minZoom={4}
      maxZoom={19}
      zoomControl={true}
      className="h-full w-full"
    >
      <TileLayer url={tileUrl} attribution={tileAttribution} maxZoom={19} />

      <LocateControl
        userCoords={userCoords ?? null}
        loading={loadingLocation}
        permissionDenied={permissionDenied}
        onLocate={onLocateMe}
        onRetry={onRetryLocation}
      />

      {flyCounter > 0 ? (
        <FlyToCenter center={center} counter={flyCounter} zoom={targetZoom} />
      ) : null}

      <FlyToStation station={selectedStation} selectionTick={selectionTick} />

      {showRadius && validatedRadiusKm > 0 ? (
        <RadiusCircle center={[center.lat, center.lng]} radiusKm={validatedRadiusKm} />
      ) : null}

      {userCoords ? (
        <Marker
          position={[userCoords.lat, userCoords.lng]}
          icon={userLocationIcon}
          zIndexOffset={1000}
        >
          <Popup>
            <div className="text-xs font-bold text-ink dark:text-white">
              {isExactLocation ? 'Tu ubicación actual' : 'Ubicación aproximada (red)'}
            </div>
          </Popup>
        </Marker>
      ) : null}

      <StationCluster
        stations={stations}
        selectedId={selectedStationId}
        fuelType={fuelType}
        marketRange={marketRange}
        onSelect={onSelectStation}
      />
    </MapContainer>
  )
}
