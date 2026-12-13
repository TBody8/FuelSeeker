import { useMemo } from 'react'
import type { Coordinates, FuelType, Station } from '../types'
import { haversineKm } from '../utils/geo'

export interface MarketRange {
  min: number
  max: number
}

export type StationSortMode = 'price' | 'distance'

export interface NearbyStationsResult {
  nearby: Station[]
  sorted: Station[]
  cheapest: Station | null
  mostExpensive: Station | null
  averagePrice: number | null
  marketRange: MarketRange | null
}

function stationPrice(station: Station, fuelType: FuelType): number | null {
  return fuelType === 'gasoline95' ? station.priceGasoline95 : station.priceDieselA
}

export function useNearbyStations(
  stations: Station[],
  center: Coordinates,
  radiusKm: number,
  fuelType: FuelType,
  isNationwide = false,
  sortBy: StationSortMode = 'price',
): NearbyStationsResult {
  return useMemo(() => {
    if (isNationwide) {
      const valid: { station: Station; price: number }[] = []
      for (const s of stations) {
        const p = stationPrice(s, fuelType)
        if (p !== null && p > 0) valid.push({ station: s, price: p })
      }

      valid.sort((a, b) => a.price - b.price)

      const top5 = valid.slice(0, 5)
      const prices = top5.map((item) => item.price)
      const cheapest = top5.length > 0 ? top5[0].station : null
      const mostExpensive = top5.length > 0 ? top5[top5.length - 1].station : null
      const averagePrice =
        prices.length > 0
          ? prices.reduce((sum, p) => sum + p, 0) / prices.length
          : null

      const marketRange: MarketRange | null =
        prices.length >= 2
          ? { min: prices[0], max: prices[prices.length - 1] }
          : prices.length === 1
            ? { min: prices[0], max: prices[0] }
            : null

      const list = top5.map((item) => item.station)
      return {
        nearby: list,
        sorted: list,
        cheapest,
        mostExpensive,
        averagePrice,
        marketRange,
      }
    }

    // Cálculo único de haversineKm: filtra por radio y guarda distancia y precio en una sola pasada.
    const withMetrics: { station: Station; distanceKm: number; price: number }[] = []
    for (const s of stations) {
      const price = stationPrice(s, fuelType)
      if (price === null || price <= 0) continue
      const distanceKm = haversineKm({ lat: s.lat, lng: s.lng }, center)
      if (distanceKm <= radiusKm) {
        withMetrics.push({ station: s, distanceKm, price })
      }
    }

    const byPrice = [...withMetrics].sort(
      (a, b) => a.price - b.price || a.distanceKm - b.distanceKm,
    )
    const sorted =
      sortBy === 'distance'
        ? [...withMetrics].sort((a, b) => a.distanceKm - b.distanceKm || a.price - b.price)
        : byPrice

    const prices = byPrice.map((item) => item.price)
    const cheapest = byPrice.length > 0 ? byPrice[0].station : null
    const mostExpensive =
      byPrice.length > 0 ? byPrice[byPrice.length - 1].station : null
    const averagePrice =
      prices.length > 0
        ? prices.reduce((sum, p) => sum + p, 0) / prices.length
        : null

    const marketRange: MarketRange | null =
      prices.length >= 2
        ? { min: prices[0], max: prices[prices.length - 1] }
        : prices.length === 1
          ? { min: prices[0], max: prices[0] }
          : null

    return {
      nearby: withMetrics.map((item) => item.station),
      sorted: sorted.map((item) => item.station),
      cheapest,
      mostExpensive,
      averagePrice,
      marketRange,
    }
  }, [stations, center, radiusKm, fuelType, isNationwide, sortBy])
}