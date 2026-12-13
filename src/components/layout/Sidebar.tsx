import { AlertCircle, ArrowDownNarrowWide, Navigation, RotateCcw, Sparkles, TrendingDown, Trophy } from 'lucide-react'
import type { FuelType, Municipality, Province, Station } from '../../types'
import type { StationSortMode } from '../../hooks/useNearbyStations'
import { FuelTypeSelector } from '../controls/FuelTypeSelector'
import { LocationSelector } from '../controls/LocationSelector'
import { StationList } from '../stations/StationList'

interface SidebarProps {
  provinces: Province[]
  municipalities: Municipality[]
  loadingProvinces: boolean
  loadingMunicipalities: boolean
  selectedProvince: number | null
  selectedMunicipality: number | null
  userHomeProvinceId?: number | null
  isUserNearby?: boolean
  onProvinceChange: (provinceId: number | null) => void
  onMunicipalityChange: (municipalityId: number | null) => void
  fuelType: FuelType
  onFuelTypeChange: (fuelType: FuelType) => void
  sortBy?: StationSortMode
  onSortByChange?: (mode: StationSortMode) => void
  stationsLoading: boolean
  stationsError: string | null
  sortedNearby: Station[]
  center: { lat: number; lng: number }
  marketRange: { min: number; max: number } | null
  selectedId: string | null
  onSelect: (station: Station) => void
  count: number
  renderHistory: (station: Station) => React.ReactNode
  locationsError?: string | null
  onRetryLocations?: () => void
  onRetryStations?: () => void
}

export function Sidebar({
  provinces,
  municipalities,
  loadingProvinces,
  loadingMunicipalities,
  selectedProvince,
  selectedMunicipality,
  userHomeProvinceId,
  isUserNearby = false,
  onProvinceChange,
  onMunicipalityChange,
  fuelType,
  onFuelTypeChange,
  sortBy = 'price',
  onSortByChange,
  stationsLoading,
  stationsError,
  sortedNearby,
  center,
  marketRange,
  selectedId,
  onSelect,
  count,
  renderHistory,
  locationsError,
  onRetryLocations,
  onRetryStations,
}: SidebarProps) {
  const isNationwide = selectedProvince === null
  const currentProvinceName = provinces.find((p) => p.id === selectedProvince)?.name

  return (
    <div className="flex h-full flex-col">
      <div className="shrink-0 space-y-2 border-b border-slate-200/60 p-2.5 dark:border-slate-800">
        <FuelTypeSelector value={fuelType} onChange={onFuelTypeChange} />
        <LocationSelector
          provinces={provinces}
          municipalities={municipalities}
          loadingProvinces={loadingProvinces}
          loadingMunicipalities={loadingMunicipalities}
          selectedProvince={selectedProvince}
          selectedMunicipality={selectedMunicipality}
          userHomeProvinceId={userHomeProvinceId}
          onProvinceChange={onProvinceChange}
          onMunicipalityChange={onMunicipalityChange}
        />

        {locationsError && (
          <div
            role="alert"
            className="flex items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 p-2 text-xs text-red-700 dark:border-red-900/40 dark:bg-red-950/40 dark:text-red-300"
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <AlertCircle size={14} className="shrink-0" aria-hidden="true" />
              <span className="truncate">{locationsError}</span>
            </div>
            {onRetryLocations && (
              <button
                type="button"
                onClick={onRetryLocations}
                className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded px-2 py-1 font-semibold text-red-700 underline hover:bg-red-100 dark:text-red-300 dark:hover:bg-red-900/50"
              >
                <RotateCcw size={12} aria-hidden="true" />
                Reintentar
              </button>
            )}
          </div>
        )}

        {isNationwide && (
          <div className="flex items-center gap-1.5 rounded-lg border border-amber-500/20 bg-amber-500/10 px-2.5 py-1 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
            <Sparkles size={13} className="shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
            <span>Top 5 gasolineras más baratas de España</span>
          </div>
        )}
      </div>

      <div className="shrink-0 flex items-center justify-between gap-2 border-b border-slate-200/60 px-3 py-1.5 dark:border-slate-800">
        <p className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-ink-soft dark:text-slate-300">
          {isNationwide ? (
            <>
              <Trophy size={13} className="shrink-0 text-amber-500" aria-hidden="true" />
              <span className="truncate">Top 5 más baratas ({fuelType === 'gasoline95' ? 'Gasolina 95' : 'Gasóleo A'})</span>
            </>
          ) : (
            <>
              <TrendingDown size={13} className="shrink-0 text-accent" aria-hidden="true" />
              {count > 0 ? (
                <span className="truncate">
                  {count} {count === 1 ? 'gasolinera' : 'gasolineras'} {isUserNearby ? 'cerca de ti' : currentProvinceName ? `en ${currentProvinceName}` : ''}
                </span>
              ) : (
                <span>Sin resultados en el radio seleccionado</span>
              )}
            </>
          )}
        </p>

        {!isNationwide && count > 1 && onSortByChange && (
          <div className="flex shrink-0 items-center rounded-lg bg-slate-100 p-0.5 text-xs dark:bg-slate-800" role="group" aria-label="Ordenar gasolineras">
            <button
              type="button"
              onClick={() => onSortByChange('price')}
              aria-pressed={sortBy === 'price'}
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition-colors ${
                sortBy === 'price'
                  ? 'bg-white text-emerald-700 shadow-xs dark:bg-slate-700 dark:text-emerald-300'
                  : 'text-ink-soft hover:text-ink dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <ArrowDownNarrowWide size={11} aria-hidden="true" />
              Precio
            </button>
            <button
              type="button"
              onClick={() => onSortByChange('distance')}
              aria-pressed={sortBy === 'distance'}
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition-colors ${
                sortBy === 'distance'
                  ? 'bg-white text-emerald-700 shadow-xs dark:bg-slate-700 dark:text-emerald-300'
                  : 'text-ink-soft hover:text-ink dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Navigation size={11} aria-hidden="true" />
              Cercanía
            </button>
          </div>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        <StationList
          stations={sortedNearby}
          loading={stationsLoading}
          error={stationsError}
          fuelType={fuelType}
          center={center}
          marketRange={marketRange}
          selectedId={selectedId}
          onSelect={onSelect}
          onRetry={onRetryStations}
          renderHistory={renderHistory}
        />
      </div>
    </div>
  )
}
