import type { CostcoFeed } from '../../server/costco-feed.js'
import type { HistoricalStationPoint, Station } from '../types'

export function validateCostcoFeed(value: unknown): asserts value is CostcoFeed {
  const feed = value as Partial<CostcoFeed> | null
  if (!feed || feed.schemaVersion !== 1 || feed.channel !== 'costco_gasolineras' ||
      !Array.isArray(feed.records) || !feed.records.every((record) =>
        typeof record.stationId === 'string' && Number.isInteger(record.messageId) &&
        Number.isFinite(Date.parse(record.publishedAt)) &&
        record.priceGasoline95 >= 0.5 && record.priceGasoline95 <= 5 &&
        record.priceDieselA >= 0.5 && record.priceDieselA <= 5 &&
        record.sourceUrl === `https://t.me/costco_gasolineras/${record.messageId}`)) {
    throw new Error('El archivo de precios de socios no es válido.')
  }
}

const madridDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Madrid',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

function isNewerRecord(
  candidate: CostcoFeed['records'][number],
  previous: CostcoFeed['records'][number] | undefined,
): boolean {
  if (!previous) return true
  const candidateTs = Date.parse(candidate.publishedAt)
  const previousTs = Date.parse(previous.publishedAt)
  if (candidateTs !== previousTs) return candidateTs > previousTs
  return candidate.messageId > previous.messageId
}

export function applyCostcoFeed(stations: Station[], feed: CostcoFeed | null): Station[] {
  if (!feed) return stations
  const latest = new Map<string, CostcoFeed['records'][number]>()
  for (const record of feed.records) {
    const previous = latest.get(record.stationId)
    if (isNewerRecord(record, previous)) {
      latest.set(record.stationId, record)
    }
  }
  return stations.map((station) => {
    const record = latest.get(station.id)
    if (!record) return station
    return {
      ...station, priceGasoline95: record.priceGasoline95, priceDieselA: record.priceDieselA,
      priceBasis: 'costco-telegram',
      priceSource: { publishedAt: record.publishedAt, sourceUrl: record.sourceUrl, checkedAt: feed.checkedAt },
    }
  })
}

export function costcoDailyHistory(feed: CostcoFeed | null, stationId: string): HistoricalStationPoint[] {
  const daily = new Map<string, CostcoFeed['records'][number]>()
  for (const record of feed?.records ?? []) {
    if (record.stationId !== stationId) continue
    const date = madridDateFormatter.format(new Date(record.publishedAt))
    const previous = daily.get(date)
    if (isNewerRecord(record, previous)) {
      daily.set(date, record)
    }
  }
  return [...daily.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, record]) => ({
    date: date.split('-').reverse().join('-'),
    priceGasoline95: record.priceGasoline95, priceDieselA: record.priceDieselA,
  }))
}
