import type { Station } from '../types'

// La API del MITECO devuelve claves en castellano (codificadas en latin-1 en
// alguna cabecera antigua, pero el body llega como UTF-8/JSON válido).
// Con filtro por producto el precio viene en "PrecioProducto"; sin filtro,
// cada precio llega en su propia clave ("Precio Gasolina 95 E5", "Precio Gasoleo A"...).

interface RawStation {
  'C.P.': string
  'Dirección': string
  'Horario': string
  'Latitud': string
  'Longitud (WGS84)': string
  'Municipio': string
  'Localidad'?: string
  'Provincia': string
  'IDProvincia': string
  'IDMunicipio'?: string
  'Rótulo': string
  'IDEESS': string
  'PrecioProducto'?: string
  'Precio Gasolina 95 E5'?: string
  'Precio Gasoleo A'?: string
  'Precio Gasóleo A'?: string
  [key: string]: string | undefined
}

export type RawStationShape = RawStation

export interface MitecoResponse<T = RawStation> {
  Fecha: string
  ListaEESSPrecio: T[]
  Nota?: string
  ResultadoConsulta: string
}

/**
 * Valida la cabecera y estructura de respuesta del MITECO.
 * Lanza error si el resultado no es 'OK' o si la lista de estaciones no es un array.
 */
export function validateMitecoResponse(res: unknown): asserts res is MitecoResponse {
  if (!res || typeof res !== 'object') {
    throw new Error('Respuesta inválida o vacía de la API del Ministerio.')
  }
  const r = res as Partial<MitecoResponse>
  if (r.ResultadoConsulta && r.ResultadoConsulta.trim().toUpperCase() !== 'OK') {
    throw new Error(`Error en consulta del Ministerio: ${r.ResultadoConsulta}`)
  }
  if (!Array.isArray(r.ListaEESSPrecio)) {
    throw new Error('Respuesta del Ministerio no contiene la lista esperada de estaciones.')
  }
}

/**
 * Parsea coordenadas sin inventar 0 en caso de valor faltante o corrupto.
 * Para España, una latitud debe situarse razonablemente entre 25°N y 45°N
 * y una longitud entre -20° y +6°.
 */
function parseLat(value: string | undefined | null): number {
  if (value === undefined || value === null) return Number.NaN
  const trimmed = String(value).trim().replace(',', '.')
  if (trimmed === '') return Number.NaN
  const parsed = Number.parseFloat(trimmed)
  if (!Number.isFinite(parsed)) return Number.NaN
  // Rango de latitud para España (Canarias ~27.6° a Galicia/Cantábrico ~43.8°)
  if (parsed < 25 || parsed > 45) return Number.NaN
  return parsed
}

function parseLng(value: string | undefined | null): number {
  if (value === undefined || value === null) return Number.NaN
  const trimmed = String(value).trim().replace(',', '.')
  if (trimmed === '') return Number.NaN
  const parsed = Number.parseFloat(trimmed)
  if (!Number.isFinite(parsed)) return Number.NaN
  // Rango de longitud para España (El Hierro ~-18.2° a Menorca ~+4.3°)
  if (parsed < -20 || parsed > 6) return Number.NaN
  return parsed
}

/**
 * Parsea precios asegurando que no se invente cero ni se admitan precios no positivos.
 */
export function parsePrice(value: string | undefined | null): number | null {
  if (value === undefined || value === null) return null
  const trimmed = String(value).trim().replace(',', '.')
  if (trimmed === '') return null
  const parsed = Number.parseFloat(trimmed)
  // Precios <= 0 o no finitos son inválidos (no inventar cero)
  if (!Number.isFinite(parsed) || parsed <= 0) return null
  return parsed
}

export function isValidStation(station: Station): boolean {
  return (
    Boolean(station.id && station.id.trim() !== '') &&
    Number.isFinite(station.lat) &&
    station.lat >= 25 &&
    station.lat <= 45 &&
    Number.isFinite(station.lng) &&
    station.lng >= -20 &&
    station.lng <= 6
  )
}

export function transformStation(raw: RawStation): Station {
  const lat = parseLat(raw['Latitud'])
  const lng = parseLng(raw['Longitud (WGS84)'])

  return {
    id: raw['IDEESS'] ? String(raw['IDEESS']).trim() : '',
    postalCode: raw['C.P.'] ? String(raw['C.P.']).trim() : '',
    address: raw['Dirección'] ? String(raw['Dirección']).trim() : '',
    schedule: raw['Horario'] ? String(raw['Horario']).trim() : '',
    lat,
    lng,
    municipality: raw['Municipio'] ? String(raw['Municipio']).trim() : '',
    municipalityId: raw['IDMunicipio']
      ? Number.parseInt(raw['IDMunicipio'], 10) || null
      : null,
    province: raw['Provincia'] ? String(raw['Provincia']).trim() : '',
    provinceId: Number.parseInt(raw['IDProvincia'], 10) || 0,
    brand: (raw['Rótulo'] || '').trim().toUpperCase(),
    priceGasoline95: parsePrice(
      raw['PrecioProducto'] ?? raw['Precio Gasolina 95 E5'],
    ),
    priceDieselA: parsePrice(
      raw['PrecioProducto'] ?? raw['Precio Gasoleo A'] ?? raw['Precio Gasóleo A'],
    ),
  }
}

export function transformStations(rawList: RawStation[]): Station[] {
  if (!Array.isArray(rawList)) return []
  return rawList.map(transformStation).filter(isValidStation)
}

// Reasigna el precio según el producto consultado cuando la respuesta viene
// de un endpoint filtrado por producto ("PrecioProducto").
export function transformProductStation(
  raw: RawStation,
  product:
    | 'Gasolina 95 E5'
    | 'Gasoleo A',
): Station {
  const station = transformStation(raw)
  const price = parsePrice(raw['PrecioProducto'])
  if (product === 'Gasolina 95 E5') {
    station.priceGasoline95 = price
    station.priceDieselA = station.priceDieselA ?? price
  } else {
    station.priceDieselA = price
    station.priceGasoline95 = station.priceGasoline95 ?? price
  }
  return station
}

export function transformProductStations(
  rawList: RawStation[],
  product: 'Gasolina 95 E5' | 'Gasoleo A',
): Station[] {
  if (!Array.isArray(rawList)) return []
  return rawList
    .map((r) => transformProductStation(r, product))
    .filter(isValidStation)
}
