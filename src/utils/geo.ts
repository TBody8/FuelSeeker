import type { Coordinates, Station } from '../types/index.ts'
import {
  type ProvinceBoundingBox,
  PROVINCE_ADJACENCIES,
  PROVINCE_BBOXES,
} from './provincesData.ts'

const EARTH_RADIUS_KM = 6371

export function haversineKm(a: Coordinates, b: Coordinates): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180
  const dLat = toRad(b.lat - a.lat)
  const dLng = toRad(b.lng - a.lng)
  const lat1 = toRad(a.lat)
  const lat2 = toRad(b.lat)

  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2

  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h))
}

export function isWithinRadius(
  point: Coordinates,
  center: Coordinates,
  radiusKm: number,
): boolean {
  return haversineKm(point, center) <= radiusKm
}

export function formatDistance(km: number): string {
  if (km < 1) return `${Math.round(km * 1000)} m`
  if (km < 10) return `${km.toFixed(1).replace('.', ',')} km`
  return `${Math.round(km)} km`
}

/**
 * Calcula la distancia más corta desde un punto hasta un cuadro delimitador (bounding box).
 * Devuelve 0 si el punto está dentro del cuadro.
 */
export function distanceToBoundingBox(
  point: Coordinates,
  bbox: ProvinceBoundingBox,
): number {
  if (
    point.lat >= bbox.minLat &&
    point.lat <= bbox.maxLat &&
    point.lng >= bbox.minLng &&
    point.lng <= bbox.maxLng
  ) {
    return 0
  }

  const clampedLat = Math.max(bbox.minLat, Math.min(point.lat, bbox.maxLat))
  const clampedLng = Math.max(bbox.minLng, Math.min(point.lng, bbox.maxLng))

  return haversineKm(point, { lat: clampedLat, lng: clampedLng })
}

/**
 * Devuelve el nombre de la provincia (clave de PROVINCE_CENTERS) más cercana a un punto.
 */
export function nearestProvinceName(
  point: Coordinates,
  centers: Record<string, Coordinates>,
): string | null {
  let best: string | null = null
  let bestDist = Infinity
  for (const [name, center] of Object.entries(centers)) {
    const d = haversineKm(point, center)
    if (d < bestDist) {
      bestDist = d
      best = name
    }
  }
  return best
}

/**
 * Identifica las provincias limítrofes cuyo territorio solapa o está alcanzable
 * dentro del radio de búsqueda actual (evitando omitir gasolineras transfronterizas).
 */
export function getAdjacentProvincesForSearch(
  provinceId: number | null,
  center: Coordinates,
  radiusKm: number,
): number[] {
  if (provinceId === null) return []

  const adjacentIds = PROVINCE_ADJACENCIES[provinceId]
  if (!adjacentIds || adjacentIds.length === 0) return []

  const overlappingAdjacent: number[] = []
  // Margen de 1.5 km para tolerar diferencias de aproximación en la frontera
  const searchThresholdKm = radiusKm + 1.5

  for (const adjId of adjacentIds) {
    const bbox = PROVINCE_BBOXES[adjId]
    if (!bbox) continue

    const distToBorder = distanceToBoundingBox(center, bbox)
    if (distToBorder <= searchThresholdKm) {
      overlappingAdjacent.push(adjId)
    }
  }

  return overlappingAdjacent
}

/**
 * Calcula el centro geométrico (centroide) de un conjunto de estaciones
 * (ej. todas las gasolineras pertenecientes a un municipio).
 */
export function calculateStationsCentroid(stations: Station[]): Coordinates | null {
  if (stations.length === 0) return null

  const sum = stations.reduce(
    (acc, s) => {
      acc.lat += s.lat
      acc.lng += s.lng
      return acc
    },
    { lat: 0, lng: 0 },
  )

  return {
    lat: sum.lat / stations.length,
    lng: sum.lng / stations.length,
  }
}
