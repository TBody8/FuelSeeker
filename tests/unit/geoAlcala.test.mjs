import test from 'node:test'
import assert from 'node:assert/strict'
import {
  haversineKm,
  nearestProvinceName,
  getAdjacentProvincesForSearch,
} from '../../src/utils/geo.ts'
import { PROVINCE_CENTERS } from '../../src/utils/constants.ts'

test('Geolocalización en zona fronteriza (Alcalá de Henares): limitación documentada de centroides simples y cobertura transfronteriza', () => {
  const alcalaCoords = { lat: 40.4819, lng: -3.3644 }

  const distGuadalajara = haversineKm(alcalaCoords, PROVINCE_CENTERS.GUADALAJARA)
  const distMadrid = haversineKm(alcalaCoords, PROVINCE_CENTERS.MADRID)
  assert.ok(distGuadalajara < distMadrid, 'Centroide de Guadalajara es geométricamente más cercano a Alcalá')

  const detectedByCentroid = nearestProvinceName(alcalaCoords, PROVINCE_CENTERS)
  assert.strictEqual(detectedByCentroid, 'GUADALAJARA')
})

test('getAdjacentProvincesForSearch desde Guadalajara (19) en Alcalá de Henares con radio 10 km incluye Madrid (28)', () => {
  const alcalaCoords = { lat: 40.4819, lng: -3.3644 }
  const adjacent = getAdjacentProvincesForSearch(19, alcalaCoords, 10)

  assert.ok(
    Array.isArray(adjacent) && adjacent.includes(28),
    `Se esperaba que las provincias adyacentes incluyeran Madrid (28), pero devolvió: ${JSON.stringify(adjacent)}`,
  )
})

test('getAdjacentProvincesForSearch con provinceId null devuelve array vacío', () => {
  const adjacent = getAdjacentProvincesForSearch(null, { lat: 40.4819, lng: -3.3644 }, 10)
  assert.deepStrictEqual(adjacent, [])
})
