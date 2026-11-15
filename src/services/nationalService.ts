import type { NationalFeed } from '../../server/national-feed.js'

export function validateNationalFeed(value: unknown): asserts value is NationalFeed {
  const feed = value as Partial<NationalFeed> | null
  if (!feed || feed.schemaVersion !== 1 || feed.source !== 'MITECO' ||
      !feed.updatedAt || !Number.isFinite(Date.parse(feed.updatedAt)) ||
      !feed.periods || !Array.isArray(feed.missingDates) ||
      !(['1y', '5y'] as const).every((period) =>
        Array.isArray(feed.periods?.[period]) && feed.periods[period].length > 0 &&
        feed.periods[period].every((point) =>
          /^\d{2}-\d{2}-\d{4}$/.test(point.date) &&
          Number.isFinite(point.avgGasoline95) && point.avgGasoline95 > 0 &&
          Number.isFinite(point.avgDieselA) && point.avgDieselA > 0 &&
          Number.isInteger(point.stationCount) && point.stationCount > 0))) {
    throw new Error('La serie nacional precalculada no está disponible. Es necesario sincronizar los datos en el servidor.')
  }
}

const CACHE_KEY = 'gasolineras:precomputed:national:v1'

export function readNationalCache(): NationalFeed | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY)
    if (!raw) return null
    const feed: unknown = JSON.parse(raw)
    validateNationalFeed(feed)
    return feed
  } catch { return null }
}

export function saveNationalCache(feed: NationalFeed): void {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(feed)) } catch {
    // La lectura de red sigue funcionando sin almacenamiento del navegador.
  }
}
