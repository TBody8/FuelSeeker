import {
  OFFICIAL_PROVINCES_LIST,
  BARCELONA_MUNICIPALITIES,
  SEVILLA_MUNICIPALITIES,
  MOCK_STATIONS_MADRID,
} from './fixtures.mjs'

export async function setupDeterministicApiMock(page, options = {}) {
  const {
    barcelonaDelayMs = 0,
    sevillaDelayMs = 0,
    province28Stations = MOCK_STATIONS_MADRID,
    historicalStatus = 200,
    nationalStatus = 200,
  } = options

  await page.route('**/api/**', async (route) => {
    const url = route.request().url()

    // 0. Endpoints precalculados y caché compartida del servidor
    if (url.includes('/api/national-averages')) {
      if (nationalStatus !== 200) {
        return route.fulfill({
          status: nationalStatus,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'Service Unavailable' }),
        })
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          schemaVersion: 1,
          source: 'MITECO',
          updatedAt: new Date().toISOString(),
          lastAttemptAt: new Date().toISOString(),
          lastScheduledDate: '2026-01-01',
          lastError: null,
          missingDates: [],
          periods: {
            '1y': [
              { date: '01-01-2026', avgGasoline95: 1.512, avgDieselA: 1.438, stationCount: 10000 },
              { date: '01-12-2025', avgGasoline95: 1.525, avgDieselA: 1.445, stationCount: 10000 },
            ],
            '5y': [
              { date: '01-01-2026', avgGasoline95: 1.512, avgDieselA: 1.438, stationCount: 10000 },
              { date: '01-01-2022', avgGasoline95: 1.49, avgDieselA: 1.39, stationCount: 10000 },
            ],
          },
        }),
      })
    }

    if (url.includes('/api/costco-prices')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          schemaVersion: 1,
          channel: 'costco_gasolineras',
          checkedAt: new Date().toISOString(),
          lastAttemptAt: new Date().toISOString(),
          lastScheduledDate: '2026-01-01',
          lastError: null,
          historyComplete: true,
          records: [],
          rejected: [],
        }),
      })
    }

    if (url.includes('/api/station-history')) {
      if (historicalStatus !== 200) {
        return route.fulfill({
          status: historicalStatus,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'Service Unavailable' }),
        })
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: [
            { date: '01-01-2026', priceGasoline95: 1.48, priceDieselA: 1.41 },
            { date: '15-12-2025', priceGasoline95: 1.5, priceDieselA: 1.43 },
          ],
          done: 26,
          total: 26,
          missingDates: [],
        }),
      })
    }

    // 1. Listado Provincias
    if (url.includes('/Listados/Provincias')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(OFFICIAL_PROVINCES_LIST),
      })
    }

    // 2. Municipios por Provincia
    if (url.includes('/Listados/MunicipiosPorProvincia/08') || url.includes('/Listados/MunicipiosPorProvincia/8')) {
      if (barcelonaDelayMs > 0) {
        await new Promise((r) => setTimeout(r, barcelonaDelayMs))
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(BARCELONA_MUNICIPALITIES),
      })
    }

    if (url.includes('/Listados/MunicipiosPorProvincia/41')) {
      if (sevillaDelayMs > 0) {
        await new Promise((r) => setTimeout(r, sevillaDelayMs))
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(SEVILLA_MUNICIPALITIES),
      })
    }

    // 3. Estaciones por Provincia
    if (url.includes('/EstacionesTerrestres/FiltroProvincia/28')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          Fecha: '01/01/2026 12:00:00',
          ListaEESSPrecio: province28Stations,
          Nota: 'OK',
          ResultadoConsulta: 'OK',
        }),
      })
    }

    // 4. Histórico por Provincia (para estación)
    if (url.includes('/EstacionesTerrestresHist/FiltroProvincia')) {
      if (historicalStatus !== 200) {
        return route.fulfill({
          status: historicalStatus,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'Service Unavailable' }),
        })
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          Fecha: '01/01/2026 12:00:00',
          ListaEESSPrecio: province28Stations,
          Nota: 'OK',
          ResultadoConsulta: 'OK',
        }),
      })
    }

    // 5. Histórico por Producto (para media nacional)
    if (url.includes('/EstacionesTerrestresHist/FiltroProducto') || url.includes('/EstacionesTerrestres/')) {
      if (nationalStatus !== 200) {
        return route.fulfill({
          status: nationalStatus,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'Service Unavailable' }),
        })
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          Fecha: '01/01/2026 12:00:00',
          ListaEESSPrecio: [
            {
              IDEESS: '999',
              'C.P.': '28001',
              Dirección: 'TEST',
              Horario: '24H',
              Latitud: '40,0',
              'Longitud (WGS84)': '-3,0',
              Municipio: 'TEST',
              IDMunicipio: '1',
              Provincia: 'MADRID',
              IDProvincia: '28',
              Rótulo: 'TEST',
              PrecioProducto: '1,500',
            },
          ],
          Nota: 'OK',
          ResultadoConsulta: 'OK',
        }),
      })
    }

    // Fallback default mock
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        Fecha: '01/01/2026 12:00:00',
        ListaEESSPrecio: [],
        Nota: 'OK',
        ResultadoConsulta: 'OK',
      }),
    })
  })
}
