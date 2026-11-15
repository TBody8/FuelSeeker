import type { Station } from '../types'
import { haversineKm } from './geo'

/**
 * Identificadores conocidos de estaciones de servicio de Costco Wholesale en España.
 */
const KNOWN_COSTCO_IDS = new Set(['13253', '15062', '14117', '15158', '16078', '16542'])

/**
 * Determina si una estación pertenece a la red de Costco Wholesale.
 */
export function isCostcoStation(brand: string, address: string = '', id?: string): boolean {
  if (id && KNOWN_COSTCO_IDS.has(id)) {
    return true
  }
  const b = (brand || '').toUpperCase()
  const a = (address || '').toUpperCase()
  return b.includes('COSTCO') || a.includes('COSTCO')
}

export const COSTCO_COMPETITIVE_DELTA = 0.010
export const COSTCO_PRICING_VERSION = 'member-v3'

/**
 * Estimación definida por el proyecto, no una tarifa publicada por Costco.
 * Debe recibir el mercado de la misma provincia y fecha, antes de filtrar por radio.
 */
export function adjustCostcoStations(stations: Station[]): Station[] {
  const competitors = stations.filter((s) => !isCostcoStation(s.brand, s.address, s.id))
  return stations.map((station) => {
    if (!isCostcoStation(station.brand, station.address, station.id) ||
        station.priceBasis) return station

    const provinceCompetitors = competitors.filter((s) => s.provinceId === station.provinceId)
    const local = provinceCompetitors.filter((s) =>
      (s.municipality !== '' && s.municipality.toUpperCase() === station.municipality.toUpperCase()) ||
      haversineKm(station, s) <= 12,
    )
    const market = local.length > 0 ? local : provinceCompetitors
    const estimate = (key: 'priceGasoline95' | 'priceDieselA', fallback: number) => {
      const official = station[key]
      if (official === null) return null
      const prices = market.map((s) => s[key]).filter((p): p is number => p !== null && p > 0.5)
      const member = prices.length > 0
        ? Math.max(0.5, Math.min(...prices) - COSTCO_COMPETITIVE_DELTA)
        : official * fallback
      return Math.round(member * 1000) / 1000
    }
    return {
      ...station,
      priceBasis: 'costco-member-estimate',
      priceGasoline95: estimate('priceGasoline95', 0.895),
      priceDieselA: estimate('priceDieselA', 0.89),
    }
  })
}
