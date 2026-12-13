import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { Activity, AlertCircle, ChevronRight, Fuel, List } from 'lucide-react'
import { Header } from './components/layout/Header'
import { MobileDrawer } from './components/layout/MobileDrawer'
import { Sidebar } from './components/layout/Sidebar'
import { RadiusSlider } from './components/controls/RadiusSlider'
import { NationalPriceWidget } from './components/charts/NationalPriceWidget'
import { NationalMobileModal } from './components/charts/NationalMobileModal'
import { useTheme } from './hooks/useTheme'
import { useGeolocation } from './hooks/useGeolocation'
import { useLocations } from './hooks/useLocations'
import { useStations } from './hooks/useStations'
import { useNearbyStations, type StationSortMode } from './hooks/useNearbyStations'
import { useNationalAverage } from './hooks/useNationalAverage'
import { useCostcoPrices } from './hooks/useCostcoPrices'
import { applyCostcoFeed } from './services/costcoService'
import { getCachedStationsSync } from './services/stationsService'
import type { FuelType, Station } from './types'
import { clampRadius, DEFAULT_RADIUS_KM, PROVINCE_CENTERS } from './utils/constants'
import { formatPriceCompact } from './utils/format'
import {
  calculateStationsCentroid,
  getAdjacentProvincesForSearch,
  nearestProvinceName,
} from './utils/geo'

const MapView = lazy(() =>
  import('./components/map/MapView').then((m) => ({ default: m.MapView })),
)

// Histórico por estación: se carga solo al expandir una tarjeta (Chart.js).
const StationHistory = lazy(() =>
  import('./components/charts/StationHistory').then((m) => ({
    default: m.StationHistory,
  })),
)

function MapFallback() {
  return <div aria-hidden="true" className="h-full w-full animate-pulse bg-slate-100 dark:bg-slate-900" />
}

export default function App() {
  const { theme, toggleTheme } = useTheme()
  const isDark = theme === 'dark'
  const geo = useGeolocation()
  const locations = useLocations()

  const [fuelType, setFuelTypeState] = useState<FuelType>(() => {
    try {
      const saved = localStorage.getItem('gasolineras_user_fuel')
      return saved === 'dieselA' || saved === 'gasoline95' ? saved : 'gasoline95'
    } catch {
      return 'gasoline95'
    }
  })

  const setFuelType = useCallback((type: FuelType) => {
    setFuelTypeState(type)
    try {
      localStorage.setItem('gasolineras_user_fuel', type)
    } catch {
      // ignore
    }
  }, [])

  const [radiusKm, setRadiusKmState] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('gasolineras_user_radius')
      return saved ? clampRadius(Number(saved)) : DEFAULT_RADIUS_KM
    } catch {
      return DEFAULT_RADIUS_KM
    }
  })

  const setRadiusKm = useCallback((radius: number) => {
    const valid = clampRadius(radius)
    setRadiusKmState(valid)
    try {
      localStorage.setItem('gasolineras_user_radius', String(valid))
    } catch {
      // ignore
    }
  }, [])

  const [selectedStationId, setSelectedStationId] = useState<string | null>(null)
  const [selectionTick, setSelectionTick] = useState(0)
  const [sortBy, setSortBy] = useState<StationSortMode>('price')
  const [mobileOpen, setMobileOpen] = useState(false)
  const [mobileNationalOpen, setMobileNationalOpen] = useState(false)
  const [flyCounter, setFlyCounter] = useState(0)
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 768px)').matches : true,
  )

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)')
    setIsDesktop(mq.matches)
    const onChange = (e: MediaQueryListEvent) => {
      setIsDesktop(e.matches)
      if (e.matches) {
        setMobileOpen(false)
        setMobileNationalOpen(false)
      }
    }
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  const isNationwide = locations.selectedProvince === null
  const hasUserLocation = !geo.loading && geo.coords !== null

  // Provincia detectada como natal / más cercana a través del GPS
  const userHomeProvince = useMemo(() => {
    if (!geo.coords || locations.provinces.length === 0) return null
    const name = nearestProvinceName(geo.coords, PROVINCE_CENTERS)
    if (!name) return null
    return locations.provinces.find((p) => p.name === name) ?? null
  }, [geo.coords, locations.provinces])

  // Auto-selección inicial por ubicación: detecta la provincia del usuario por GPS y la selecciona
  useEffect(() => {
    let hasSavedPreference = false
    try {
      hasSavedPreference = localStorage.getItem('gasolineras_user_province') !== null
    } catch {
      // ignore
    }
    if (hasSavedPreference) return
    if (locations.selectedProvince !== null) return
    if (geo.loading || !geo.coords) return
    if (locations.provinces.length === 0) return

    const name = nearestProvinceName(geo.coords, PROVINCE_CENTERS)
    if (!name) return
    const province = locations.provinces.find((p) => p.name === name)
    if (!province) return

    locations.selectProvince(province.id)
    setFlyCounter((n) => n + 1)
  }, [geo.loading, geo.permissionDenied, geo.coords, locations.selectedProvince, locations.provinces, locations])

  // Determina si el usuario está explorando "Cerca de mí" o una provincia/municipio concreto
  const isUserNearby = useMemo(() => {
    return (
      hasUserLocation &&
      userHomeProvince !== null &&
      locations.selectedProvince === userHomeProvince.id &&
      locations.selectedMunicipality === null
    )
  }, [hasUserLocation, userHomeProvince, locations.selectedProvince, locations.selectedMunicipality])

  // Centro de búsqueda provisional o base (para calcular provincias limítrofes)
  const baseCenter = useMemo(() => {
    if (isNationwide) {
      return { lat: 40.4168, lng: -3.7038 }
    }
    if (isUserNearby && geo.coords) {
      return geo.coords
    }
    const provinceName = locations.provinces.find(
      (p) => p.id === locations.selectedProvince,
    )?.name
    if (provinceName && PROVINCE_CENTERS[provinceName]) {
      return PROVINCE_CENTERS[provinceName]
    }
    return geo.coords ?? { lat: 40.4168, lng: -3.7038 }
  }, [isNationwide, isUserNearby, geo.coords, locations.provinces, locations.selectedProvince])

  // Provincias limítrofes pertinentes para la búsqueda transfronteriza (usa centroide del municipio si está en caché)
  const adjacentProvinceIds = useMemo(() => {
    if (locations.selectedProvince === null) return undefined
    let centerForAdjacency = baseCenter
    if (locations.selectedMunicipality !== null) {
      const cachedPrimary = getCachedStationsSync(locations.selectedProvince)
      if (cachedPrimary) {
        const munStations = cachedPrimary.data.filter(
          (st) => st.municipalityId === locations.selectedMunicipality,
        )
        const centroid = calculateStationsCentroid(munStations)
        if (centroid) centerForAdjacency = centroid
      }
    }
    const adjacent = getAdjacentProvincesForSearch(
      locations.selectedProvince,
      centerForAdjacency,
      radiusKm,
    )
    return adjacent.length > 0 ? adjacent : undefined
  }, [locations.selectedProvince, locations.selectedMunicipality, baseCenter, radiusKm])

  // Evitar carga nacional inicial mientras se resuelve la geolocalización
  const hasSavedProvincePref = useMemo(() => {
    try {
      return localStorage.getItem('gasolineras_user_province') !== null
    } catch {
      return false
    }
  }, [])

  const stationsEnabled = !geo.loading || hasSavedProvincePref || locations.selectedProvince !== null

  const { stations: baseStations, loading, error, retry } = useStations(
    locations.selectedProvince,
    stationsEnabled,
    adjacentProvinceIds,
  )
  const costco = useCostcoPrices()
  const stations = useMemo(() => applyCostcoFeed(baseStations, costco.data), [baseStations, costco.data])

  // Estaciones del municipio seleccionado (si aplica)
  const municipalityStations = useMemo(() => {
    if (locations.selectedMunicipality === null) return []
    return stations.filter((st) => st.municipalityId === locations.selectedMunicipality)
  }, [stations, locations.selectedMunicipality])

  // Aviso explícito cuando un municipio seleccionado no tiene gasolineras registradas
  const isMunicipalityEmpty = useMemo(() => {
    return (
      locations.selectedMunicipality !== null &&
      !loading &&
      stations.length > 0 &&
      municipalityStations.length === 0
    )
  }, [locations.selectedMunicipality, loading, stations.length, municipalityStations.length])

  const selectedMunicipalityName = useMemo(() => {
    if (locations.selectedMunicipality === null) return null
    return (
      locations.municipalities.find((m) => m.id === locations.selectedMunicipality)?.name ??
      'seleccionado'
    )
  }, [locations.selectedMunicipality, locations.municipalities])

  // Centro de búsqueda y zoom según la intención del usuario
  const { searchCenter, targetZoom } = useMemo(() => {
    if (isNationwide) {
      return {
        searchCenter: { lat: 40.4168, lng: -3.7038 },
        targetZoom: 6,
      }
    }

    // 1. Municipio seleccionado: calcular centroide de sus estaciones
    if (locations.selectedMunicipality !== null) {
      const centroid = calculateStationsCentroid(municipalityStations)
      if (centroid) {
        return {
          searchCenter: centroid,
          targetZoom: 13,
        }
      }
    }

    // 2. Modo "Cerca de mí": anclado al GPS del usuario
    if (isUserNearby && geo.coords) {
      return {
        searchCenter: geo.coords,
        targetZoom: 12,
      }
    }

    // 3. Modo "Explorar Provincia": centrado en el centroide de la provincia
    const provinceName = locations.provinces.find(
      (p) => p.id === locations.selectedProvince,
    )?.name

    if (provinceName && PROVINCE_CENTERS[provinceName]) {
      return {
        searchCenter: PROVINCE_CENTERS[provinceName],
        targetZoom: 10,
      }
    }

    if (hasUserLocation && geo.coords) {
      return {
        searchCenter: geo.coords,
        targetZoom: 11,
      }
    }

    return {
      searchCenter: { lat: 40.4168, lng: -3.7038 },
      targetZoom: 6,
    }
  }, [
    isNationwide,
    locations.selectedMunicipality,
    municipalityStations,
    isUserNearby,
    geo.coords,
    locations.provinces,
    locations.selectedProvince,
    hasUserLocation,
  ])

  const handleProvinceChange = useCallback(
    (provinceId: number | null) => {
      locations.selectProvince(provinceId)
      setSelectedStationId(null)
      setFlyCounter((n) => n + 1)
    },
    [locations],
  )

  const handleMunicipalityChange = useCallback(
    (municipalityId: number | null) => {
      locations.setSelectedMunicipality(municipalityId)
      setSelectedStationId(null)
      setFlyCounter((n) => n + 1)
    },
    [locations],
  )

  const handleSelectStation = useCallback(
    (station: Station) => {
      setSelectedStationId(station.id)
      setSelectionTick((n) => n + 1)
      setMobileOpen(false)
    },
    [],
  )

  const handleLocateMe = useCallback(() => {
    if (!geo.coords) return
    if (userHomeProvince) {
      locations.selectProvince(userHomeProvince.id)
      locations.setSelectedMunicipality(null)
    }
    setFlyCounter((n) => n + 1)
  }, [geo.coords, userHomeProvince, locations])

  const handleCloseMobile = useCallback(() => setMobileOpen(false), [])
  const handleCloseNational = useCallback(() => setMobileNationalOpen(false), [])

  const nearby = useNearbyStations(
    stations,
    searchCenter,
    radiusKm,
    fuelType,
    isNationwide,
    sortBy,
  )

  const [nationalPeriod, setNationalPeriod] = useState<'1y' | '5y'>('1y')
  const [desktopNationalExpanded, setDesktopNationalExpanded] = useState(false)

  // El JSON precalculado se precarga al entrar; abrir el gráfico no descarga históricos.
  const national = useNationalAverage(true, nationalPeriod)

  const renderHistory = useCallback(
    (s: Station) => (
      <Suspense
        fallback={
          <div className="flex h-40 items-center justify-center">
            <div className="skeleton h-4 w-1/2" aria-hidden="true" />
          </div>
        }
      >
        <StationHistory station={s} isDark={isDark} costcoFeed={costco.data}
          costcoLoading={costco.loading} costcoError={costco.error} onRetryCostco={costco.load} />
      </Suspense>
    ),
    [isDark, costco.data, costco.loading, costco.error, costco.load],
  )

  const sidebarContent = (
    <Sidebar
      provinces={locations.provinces}
      municipalities={locations.municipalities}
      loadingProvinces={locations.loadingProvinces}
      loadingMunicipalities={locations.loadingMunicipalities}
      locationsError={locations.error}
      onRetryLocations={locations.retry}
      onRetryStations={retry}
      selectedProvince={locations.selectedProvince}
      selectedMunicipality={locations.selectedMunicipality}
      userHomeProvinceId={userHomeProvince?.id}
      isUserNearby={isUserNearby}
      onProvinceChange={handleProvinceChange}
      onMunicipalityChange={handleMunicipalityChange}
      fuelType={fuelType}
      onFuelTypeChange={setFuelType}
      sortBy={sortBy}
      onSortByChange={setSortBy}
      stationsLoading={loading}
      stationsError={error}
      sortedNearby={nearby.sorted}
      center={searchCenter}
      marketRange={nearby.marketRange}
      selectedId={selectedStationId}
      onSelect={handleSelectStation}
      count={nearby.sorted.length}
      renderHistory={renderHistory}
    />
  )

  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <Header
        theme={theme}
        onToggleTheme={toggleTheme}
        onOpenDrawer={() => setMobileOpen(true)}
      />

      {/* Barra superior minimalista para móvil: icono de Medias Nacionales y resumen sin puntos suspensivos eternos */}
      <div
        data-inert-target
        className="shrink-0 border-b border-slate-200/80 bg-slate-100/95 shadow-sm backdrop-blur-md md:hidden dark:border-slate-800 dark:bg-slate-800/90"
      >
        <button
          type="button"
          onClick={() => setMobileNationalOpen(true)}
          aria-label="Abrir gráfico de medias nacionales de España"
          className="flex min-h-[44px] w-full items-center justify-between gap-2 px-2.5 py-0.5 text-left"
        >
          <span className="flex shrink-0 items-center gap-1.5 text-xs font-bold text-ink dark:text-white">
            <span className="flex h-5 w-5 items-center justify-center rounded-md bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
              <Activity size={13} aria-hidden="true" />
            </span>
            <span>Medias España</span>
            <ChevronRight size={12} className="text-ink-faint" aria-hidden="true" />
          </span>

          <span className="flex shrink-0 items-center gap-1.5 text-[11px] font-extrabold whitespace-nowrap price-nums">
            <span className="rounded bg-emerald-500/10 px-1.5 py-0.5 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
              95: {national.data[0] ? `${formatPriceCompact(national.data[0].avgGasoline95)}€` : national.loading ? '…' : national.error ? '—' : 'Ver'}
            </span>
            <span className="rounded bg-blue-500/10 px-1.5 py-0.5 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300">
              Diésel: {national.data[0] ? `${formatPriceCompact(national.data[0].avgDieselA)}€` : national.loading ? '…' : national.error ? '—' : 'Ver'}
            </span>
          </span>
        </button>
      </div>

      <div className="relative flex min-h-0 flex-1">
        <aside className="hidden w-[380px] shrink-0 border-r border-slate-200/70 bg-white/80 backdrop-blur-xl md:block dark:border-slate-800 dark:bg-slate-900/70">
          {isDesktop ? sidebarContent : null}
        </aside>

        <main className="relative min-h-0 flex-1">
          {/* Aviso explícito de municipio sin estaciones registradas */}
          {isMunicipalityEmpty && (
            <div
              role="status"
              className="pointer-events-none absolute top-16 inset-x-3 z-[1030] flex justify-center md:top-24"
            >
              <div className="pointer-events-auto flex items-center gap-2 rounded-lg border border-amber-300/80 bg-amber-50/95 px-3 py-2 text-xs font-medium text-amber-900 shadow-md backdrop-blur-md dark:border-amber-700/60 dark:bg-amber-950/90 dark:text-amber-200">
                <AlertCircle size={15} className="shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                <span>
                  No hay gasolineras registradas en <strong>{selectedMunicipalityName}</strong>. Mostrando estaciones en el radio provincial.
                </span>
              </div>
            </div>
          )}

          <Suspense fallback={<MapFallback />}>
            <MapView
              center={searchCenter}
              stations={nearby.nearby}
              radiusKm={radiusKm}
              fuelType={fuelType}
              selectedStationId={selectedStationId}
              selectionTick={selectionTick}
              theme={theme}
              flyCounter={flyCounter}
              targetZoom={targetZoom}
              showRadius={!isNationwide}
              userCoords={hasUserLocation ? geo.coords : null}
              isExactLocation={geo.isExact}
              loadingLocation={geo.loading}
              permissionDenied={geo.permissionDenied}
              onRetryLocation={geo.retry}
              onLocateMe={handleLocateMe}
              onSelectStation={handleSelectStation}
            />
          </Suspense>

          {/* Widget de medios nacionales e histórico (escritorio, inferior derecho sobre controles Leaflet) */}
          <div className="pointer-events-none absolute bottom-6 right-3 z-[1020] hidden max-w-[calc(100%-1.5rem)] rounded-2xl md:block">
            <NationalPriceWidget
              data={national.data}
              loading={national.loading}
              error={national.error}
              warning={national.warning}
              onRetry={national.load}
              progress={national.progress}
              isDark={isDark}
              period={nationalPeriod}
              onPeriodChange={setNationalPeriod}
              expanded={desktopNationalExpanded}
              onToggleExpanded={() => setDesktopNationalExpanded((prev) => !prev)}
              className={
                !isNationwide
                  ? 'max-h-[calc(100dvh-13rem)] overflow-y-auto'
                  : 'max-h-[calc(100dvh-5rem)] overflow-y-auto'
              }
            />
          </div>

          {/* Control flotante de radio en escritorio (sobre controles Leaflet, desplazado a la derecha del zoom) */}
          {!isNationwide && (
            <div className="pointer-events-none absolute top-2.5 left-[100px] z-[1020] hidden md:block">
              <RadiusSlider value={radiusKm} onChange={setRadiusKm} />
            </div>
          )}

          {/* Controles inferiores en móvil: Barra deslizante de radio + Botón para abrir gasolineras */}
          <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[1050] flex flex-col items-center gap-2 px-3 md:hidden">
            {!isNationwide && (
              <div className="pointer-events-auto w-full max-w-[290px]">
                <RadiusSlider value={radiusKm} onChange={setRadiusKm} />
              </div>
            )}
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="pointer-events-auto flex min-h-[44px] items-center gap-2 rounded-full bg-accent px-6 py-2.5 text-sm font-bold text-white shadow-lift transition-transform duration-150 active:scale-95"
            >
              {isNationwide ? <Fuel size={17} /> : <List size={17} />}
              <span>
                {isNationwide
                  ? 'Ver Top 5 más baratas'
                  : `Ver ${nearby.sorted.length} ${nearby.sorted.length === 1 ? 'gasolinera' : 'gasolineras'}`}
              </span>
            </button>
          </div>
        </main>
      </div>

      {/* Modal / Bottom Drawer animado para Medias Nacionales en Móvil */}
      <NationalMobileModal
        open={mobileNationalOpen}
        onClose={handleCloseNational}
        data={national.data}
        loading={national.loading}
        error={national.error}
        warning={national.warning}
        onRetry={national.load}
        progress={national.progress}
        isDark={isDark}
        period={nationalPeriod}
        onPeriodChange={setNationalPeriod}
      />

      <MobileDrawer open={mobileOpen} onClose={handleCloseMobile}>
        {!isDesktop ? sidebarContent : null}
      </MobileDrawer>
    </div>
  )
}
