// Fixtures deterministas del MITECO compatibles con contratos reales (ResultadoConsulta: 'OK')

export const OFFICIAL_PROVINCES_LIST = [
  { IDPovincia: '28', IDCCAA: '13', CCAA: 'Madrid', Provincia: 'MADRID' },
  { IDPovincia: '08', IDCCAA: '09', CCAA: 'Cataluña', Provincia: 'BARCELONA' },
  { IDPovincia: '41', IDCCAA: '01', CCAA: 'Andalucia', Provincia: 'SEVILLA' },
  { IDPovincia: '19', IDCCAA: '07', CCAA: 'Castilla la Mancha', Provincia: 'GUADALAJARA' },
]

export const BARCELONA_MUNICIPALITIES = [
  { IDMunicipio: '8001', Municipio: 'BARCELONA', IDProvincia: '08', Provincia: 'BARCELONA' },
  { IDMunicipio: '8002', Municipio: 'BADALONA', IDProvincia: '08', Provincia: 'BARCELONA' },
  { IDMunicipio: '8003', Municipio: 'SABADELL', IDProvincia: '08', Provincia: 'BARCELONA' },
]

export const SEVILLA_MUNICIPALITIES = [
  { IDMunicipio: '4101', Municipio: 'SEVILLA', IDProvincia: '41', Provincia: 'SEVILLA' },
  { IDMunicipio: '4102', Municipio: 'DOS HERMANAS', IDProvincia: '41', Provincia: 'SEVILLA' },
  { IDMunicipio: '4103', Municipio: 'ALCALA DE GUADAIRA', IDProvincia: '41', Provincia: 'SEVILLA' },
]

// Estación sin procesar con precio stale 1.111
export const MOCK_STATION_RAW_STALE = {
  IDEESS: '9901',
  'C.P.': '28001',
  Dirección: 'CALLE GRAN VIA 1',
  Horario: 'L-D: 24H',
  Latitud: '40,4168',
  'Longitud (WGS84)': '-3,7038',
  Municipio: 'MADRID',
  IDMunicipio: '28079',
  Provincia: 'MADRID',
  IDProvincia: '28',
  Rótulo: 'REPSOL',
  'Precio Gasolina 95 E5': '1,111',
  'Precio Gasoleo A': '1,111',
}

// Estación sin procesar con precio fresh 1.999
export const MOCK_STATION_RAW_FRESH = {
  IDEESS: '9901',
  'C.P.': '28001',
  Dirección: 'CALLE GRAN VIA 1',
  Horario: 'L-D: 24H',
  Latitud: '40,4168',
  'Longitud (WGS84)': '-3,7038',
  Municipio: 'MADRID',
  IDMunicipio: '28079',
  Provincia: 'MADRID',
  IDProvincia: '28',
  Rótulo: 'REPSOL',
  'Precio Gasolina 95 E5': '1,999',
  'Precio Gasoleo A': '1,888',
}

// Objeto Station ya transformado y válido para poblar la cache localStorage 'gasolineras:v2:prov_28'
export const MOCK_CACHED_STATION_STALE = {
  id: '9901',
  postalCode: '28001',
  address: 'CALLE GRAN VIA 1',
  schedule: 'L-D: 24H',
  lat: 40.4168,
  lng: -3.7038,
  municipality: 'MADRID',
  municipalityId: 28079,
  province: 'MADRID',
  provinceId: 28,
  brand: 'REPSOL',
  priceGasoline95: 1.111,
  priceDieselA: 1.111,
}

export const MOCK_STATIONS_MADRID = [
  {
    IDEESS: '1001',
    'C.P.': '28001',
    Dirección: 'CALLE ALCALA 1',
    Horario: 'L-D: 24H',
    Latitud: '40,4168',
    'Longitud (WGS84)': '-3,7038',
    Municipio: 'MADRID',
    IDMunicipio: '28079',
    Provincia: 'MADRID',
    IDProvincia: '28',
    Rótulo: 'CEPSA',
    'Precio Gasolina 95 E5': '1,559',
    'Precio Gasoleo A': '1,459',
  },
  {
    IDEESS: '1002',
    'C.P.': '28801',
    Dirección: 'VIA COMPLUTENSE 100',
    Horario: 'L-D: 06:00-22:00',
    Latitud: '40,4819',
    'Longitud (WGS84)': '-3,3644',
    Municipio: 'ALCALA DE HENARES',
    IDMunicipio: '28005',
    Provincia: 'MADRID',
    IDProvincia: '28',
    Rótulo: 'BALLENOIL',
    'Precio Gasolina 95 E5': '1,419',
    'Precio Gasoleo A': '1,319',
  },
]

// Estación Costco con Gasolina 95 nula oficial
export const MOCK_COSTCO_RAW = {
  IDEESS: '15062',
  'C.P.': '28232',
  Dirección: 'CALLE DE LONDRES 1',
  Horario: 'L-D: 24H',
  Latitud: '40,5234',
  'Longitud (WGS84)': '-3,8912',
  Municipio: 'LAS ROZAS DE MADRID',
  IDMunicipio: '28115',
  Provincia: 'MADRID',
  IDProvincia: '28',
  Rótulo: 'COSTCO',
  'Precio Gasolina 95 E5': '',
  'Precio Gasoleo A': '1,299',
}
