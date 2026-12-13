import type { HistoricalStationPoint, Station } from '../types'

interface HistoryResponse {
  data: HistoricalStationPoint[]
  done: number
  total: number
  missingDates: string[]
}

function wait(signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer)
      reject(signal?.reason ?? new DOMException('Consulta cancelada.', 'AbortError'))
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', abort)
      resolve()
    }, 1000)
    if (signal?.aborted) abort()
    else signal?.addEventListener('abort', abort, { once: true })
  })
}

export async function fetchSharedStationHistory(
  station: Station,
  signal?: AbortSignal,
  onProgress?: (done: number, total: number) => void,
): Promise<HistoryResponse> {
  const started = Date.now()
  while (Date.now() - started < 10 * 60000) {
    signal?.throwIfAborted()
    const response = await fetch(`/api/station-history?province=${station.provinceId}&station=${encodeURIComponent(station.id)}`, {
      cache: 'no-store',
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000),
    })
    if (!response.ok) throw new Error(response.status === 429
      ? 'El servidor está preparando otras provincias. Reinténtalo en unos instantes.'
      : 'No se pudo preparar el histórico compartido. Inténtalo de nuevo.')
    const result = await response.json() as HistoryResponse
    if (!Array.isArray(result.data) || !Array.isArray(result.missingDates) ||
        !Number.isInteger(result.total) || result.total < 1 ||
        !Number.isInteger(result.done) || result.done < 0 || result.done > result.total ||
        !result.data.every((point) => /^\d{2}-\d{2}-\d{4}$/.test(point.date) &&
          [point.priceGasoline95, point.priceDieselA].every((value) => value === null || (Number.isFinite(value) && value > 0)))) {
      throw new Error('Respuesta histórica del servidor inválida.')
    }
    onProgress?.(result.done, result.total)
    if (response.status !== 202) return result
    await wait(signal)
  }
  throw new Error('La preparación del histórico está tardando demasiado. Puedes volver a intentarlo.')
}

const madridDateFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Madrid',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
})

function todayMadridApiDate(): string {
  const parts = Object.fromEntries(
    madridDateFormatter.formatToParts(new Date()).map((p) => [p.type, p.value]),
  )
  return `${parts.day}-${parts.month}-${parts.year}`
}

export function withCurrentStationPrice(
  points: HistoricalStationPoint[],
  station: Station,
): HistoricalStationPoint[] {
  const todayStr = todayMadridApiDate()
  const filtered = points.filter((p) => p.date !== todayStr)
  return [
    ...filtered,
    {
      date: todayStr,
      priceGasoline95: station.priceGasoline95,
      priceDieselA: station.priceDieselA,
    },
  ]
}
