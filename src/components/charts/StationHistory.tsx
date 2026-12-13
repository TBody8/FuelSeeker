import type { Station } from '../../types'
import { useHistoricalPrices } from '../../hooks/useHistoricalPrices'
import { HistoricalChart } from '../charts/HistoricalChart'
import { withCurrentStationPrice } from '../../services/stationHistoryService'
import type { CostcoFeed } from '../../../server/costco-feed.js'
import { costcoDailyHistory } from '../../services/costcoService'
import { isCostcoStation } from '../../utils/costcoPricing'

interface StationHistoryProps {
  station: Station
  isDark: boolean
  costcoFeed?: CostcoFeed | null
  costcoLoading?: boolean
  costcoError?: string | null
  onRetryCostco?: () => void
}

// Componente autocontenido: gestiona su propio ciclo de carga del histórico.
export function StationHistory({ station, isDark, costcoFeed = null, costcoLoading = false,
  costcoError = null, onRetryCostco }: StationHistoryProps) {
  const isCostco = isCostcoStation(station.brand, station.address, station.id)
  const { data, loading, progress, error, warning, load } = useHistoricalPrices(station, !isCostco)
  const feedWarning = costcoError && costcoFeed
    ? 'No se pudo releer el archivo. Se muestran las publicaciones cargadas anteriormente.'
    : costcoFeed?.lastError
    ? 'La última consulta a Telegram falló. Se muestran las publicaciones guardadas.'
    : costcoFeed && !costcoFeed.historyComplete
      ? 'La importación del histórico público está incompleta.'
      : costcoFeed?.rejected.length
        ? 'Algunas publicaciones no se pudieron interpretar y se han excluido del histórico.'
      : null

  return (
    <HistoricalChart
      station={station}
      data={isCostco ? costcoDailyHistory(costcoFeed, station.id) : error || loading ? data : withCurrentStationPrice(data, station)}
      loading={isCostco ? costcoLoading : loading}
      progress={progress}
      warning={isCostco ? feedWarning : warning}
      error={isCostco ? costcoFeed ? null : costcoError : error}
      onRetry={isCostco ? onRetryCostco : () => void load(station)}
      isDark={isDark}
    />
  )
}
