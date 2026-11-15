import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from '../../.opencode/skills/playwright-skill/node_modules/playwright/index.mjs'
import { setupDeterministicApiMock } from '../helpers/mockApi.mjs'
import {
  MOCK_CACHED_STATION_STALE,
  MOCK_STATIONS_MADRID,
  OFFICIAL_PROVINCES_LIST,
} from '../helpers/fixtures.mjs'

async function attachErrorTracking(page) {
  const pageErrors = []
  page.on('pageerror', (err) => pageErrors.push(err.message))
  await page.addInitScript(() => {
    window.__unhandledRejections = []
    window.addEventListener('unhandledrejection', (e) => {
      window.__unhandledRejections.push(String(e.reason))
    })
  })
  return {
    async assertNoErrors() {
      const rejections = await page.evaluate(() => window.__unhandledRejections || [])
      assert.deepStrictEqual(pageErrors, [], `Se detectaron pageerror: ${pageErrors.join('; ')}`)
      assert.deepStrictEqual(rejections, [], `Se detectaron UnhandledPromiseRejection: ${rejections.join('; ')}`)
    },
  }
}

test('Resiliencia 1: Alternar tema no recrea .leaflet-container y persiste .dark tras reload; carga inicial sin peticiones nacionales', async () => {
  const browser = await chromium.launch({ headless: true })
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const page = await context.newPage()
  const tracker = await attachErrorTracking(page)

  const forbiddenUrls = []

  try {
    await page.addInitScript(() => {
      if (!sessionStorage.getItem('__init_theme_test')) {
        sessionStorage.setItem('__init_theme_test', '1')
        localStorage.setItem('gasolineras_user_province', '28')
        localStorage.setItem('gasolineras:theme', 'light')
      }
    })

    await setupDeterministicApiMock(page)

    page.on('request', (req) => {
      const url = req.url()
      if (
        url.includes('/EstacionesTerrestresHist/FiltroProducto/') ||
        /\/EstacionesTerrestres\/?(\?|$)/.test(url)
      ) {
        forbiddenUrls.push(url)
      }
    })

    await page.goto('http://localhost:5173', { waitUntil: 'domcontentloaded' })

    const leafletContainer = page.locator('.leaflet-container').first()
    await leafletContainer.waitFor({ state: 'visible', timeout: 8000 })

    // Esperar un breve instante tras carga inicial para confirmar 0 peticiones nacionales
    await page.waitForTimeout(300)
    assert.deepStrictEqual(
      forbiddenUrls,
      [],
      `Carga inicial sin interacción NO debe disparar peticiones nacionales o FiltroProducto: ${forbiddenUrls.join(', ')}`,
    )

    // Marcar instancia del mapa
    await leafletContainer.evaluate((el) => {
      el.dataset.mapInstance = '1'
    })

    // Alternar tema a oscuro
    const toggleBtn = page.getByRole('button', { name: /Cambiar a modo oscuro/i })
    await toggleBtn.click()

    await page.waitForFunction(() => document.documentElement.classList.contains('dark'), { timeout: 3000 })

    const instanceAfterToggle = await leafletContainer.evaluate((el) => el.dataset.mapInstance)
    assert.strictEqual(
      instanceAfterToggle,
      '1',
      'Alternar tema NO debe recrear .leaflet-container',
    )

    // Recargar y verificar persistencia de .dark
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.locator('.leaflet-container').first().waitFor({ state: 'visible', timeout: 8000 })

    const hasDarkAfterReload = await page.evaluate(() => document.documentElement.classList.contains('dark'))
    assert.strictEqual(hasDarkAfterReload, true, 'La clase .dark debe persistir tras page.reload()')

    await tracker.assertNoErrors()
  } finally {
    await browser.close()
  }
})

test('Resiliencia 2: Error HTTP 503 en FiltroProducto muestra role="alert" con Reintentar y se recupera al pasar a 200', async () => {
  const browser = await chromium.launch({ headless: true })
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const page = await context.newPage()
  const tracker = await attachErrorTracking(page)

  let nationalStatus = 503

  try {
    await page.addInitScript(() => {
      localStorage.setItem('gasolineras_user_province', '28')
    })

    await page.route('**/api/**', async (route) => {
      const url = route.request().url()

      if (url.includes('/Listados/Provincias')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(OFFICIAL_PROVINCES_LIST),
        })
      }

      if (url.includes('/EstacionesTerrestres/FiltroProvincia/28')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            Fecha: '01/01/2026 12:00:00',
            ListaEESSPrecio: MOCK_STATIONS_MADRID,
            Nota: 'OK',
            ResultadoConsulta: 'OK',
          }),
        })
      }

      if (url.includes('/EstacionesTerrestresHist/FiltroProducto')) {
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

      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ Fecha: '01/01/2026 12:00:00', ListaEESSPrecio: [], Nota: 'OK', ResultadoConsulta: 'OK' }),
      })
    })

    await page.goto('http://localhost:5173', { waitUntil: 'domcontentloaded' })

    const expandBtn = page.getByRole('button', { name: 'Ver gráfico nacional' })
    await expandBtn.waitFor({ state: 'visible', timeout: 8000 })
    await expandBtn.click()

    const alertBox = page.locator('[role="alert"]').filter({ hasText: '503' })
    await alertBox.waitFor({ state: 'visible', timeout: 6000 })

    const retryBtn = alertBox.getByRole('button', { name: 'Reintentar' })
    await retryBtn.waitFor({ state: 'visible', timeout: 2000 })

    const loadingTextVisible = await page.getByText(/Cargando medias nacionales/i).isVisible().catch(() => false)
    assert.strictEqual(loadingTextVisible, false, 'Con error 503 NUNCA debe quedar mostrando "Cargando medias nacionales…"')

    // Cambiar mock a 200 y pulsar Reintentar
    nationalStatus = 200
    await retryBtn.click()

    await alertBox.waitFor({ state: 'hidden', timeout: 8000 })
    await page.locator('.glass').locator('text=/1,500/').first().waitFor({ state: 'visible', timeout: 8000 })

    await tracker.assertNoErrors()
  } finally {
    await browser.close()
  }
})

test('Resiliencia 3: Error HTTP 503 en FiltroProvincia histórico al abrir Evolución anual muestra role="alert" con Reintentar', async () => {
  const browser = await chromium.launch({ headless: true })
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const page = await context.newPage()
  const tracker = await attachErrorTracking(page)

  try {
    await page.addInitScript(() => {
      localStorage.setItem('gasolineras_user_province', '28')
    })

    await setupDeterministicApiMock(page, { historicalStatus: 503 })
    await page.goto('http://localhost:5173', { waitUntil: 'domcontentloaded' })

    const historyBtn = page.getByRole('button', { name: /Ver evolución anual de precios de/i }).first()
    await historyBtn.waitFor({ state: 'visible', timeout: 8000 })
    await historyBtn.click()

    const alertBox = page.locator('[role="alert"]').filter({ hasText: '503' })
    await alertBox.waitFor({ state: 'visible', timeout: 10000 })

    const retryBtn = alertBox.getByRole('button', { name: 'Reintentar' })
    await retryBtn.waitFor({ state: 'visible', timeout: 2000 })

    const emptyMsgVisible = await page.getByText(/No hay registros históricos disponibles/i).isVisible().catch(() => false)
    assert.strictEqual(emptyMsgVisible, false, 'Ante 503 NUNCA debe mostrar "No hay registros históricos disponibles"')

    await tracker.assertNoErrors()
  } finally {
    await browser.close()
  }
})

test('Resiliencia 4: Error HTTP 503 en refresco de provincia con caché stale mantiene tarjetas visibles Y muestra role="alert" con Reintentar', async () => {
  const browser = await chromium.launch({ headless: true })
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const page = await context.newPage()
  const tracker = await attachErrorTracking(page)

  try {
    const staleTimestamp = Date.now() - 30 * 60 * 1000
    const stalePayload = {
      version: 'v2',
      timestamp: staleTimestamp,
      data: [MOCK_CACHED_STATION_STALE],
    }
    const staleEmptyAdjacent = {
      version: 'v2',
      timestamp: staleTimestamp,
      data: [],
    }

    await page.addInitScript(
      ({ payload, emptyAdj }) => {
        localStorage.setItem('gasolineras_user_province', '28')
        localStorage.setItem('gasolineras:v2:prov_28', JSON.stringify(payload))
        localStorage.setItem('gasolineras:v2:prov_45', JSON.stringify(emptyAdj))
      },
      { payload: stalePayload, emptyAdj: staleEmptyAdjacent },
    )

    await page.route('**/api/**', async (route) => {
      const url = route.request().url()

      if (url.includes('/Listados/Provincias')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(OFFICIAL_PROVINCES_LIST),
        })
      }

      if (url.includes('/EstacionesTerrestres/FiltroProvincia/28')) {
        return route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'Service Unavailable' }),
        })
      }

      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ Fecha: '01/01/2026 12:00:00', ListaEESSPrecio: [], Nota: 'OK', ResultadoConsulta: 'OK' }),
      })
    })

    await page.goto('http://localhost:5173', { waitUntil: 'domcontentloaded' })

    // Las tarjetas stale deben seguir visibles
    const stationList = page.getByRole('list', { name: 'Lista de gasolineras ordenadas por precio' })
    await stationList.waitFor({ state: 'visible', timeout: 6000 })
    const stalePrice = stationList.locator('text=/1,111/').first()
    await stalePrice.waitFor({ state: 'visible', timeout: 4000 })

    // Y debe mostrarse role="alert" con botón Reintentar
    const alertBox = page.locator('[role="alert"]').filter({ hasText: '503' })
    await alertBox.waitFor({ state: 'visible', timeout: 6000 })
    const retryBtn = alertBox.getByRole('button', { name: 'Reintentar' })
    await retryBtn.waitFor({ state: 'visible', timeout: 2000 })

    await tracker.assertNoErrors()
  } finally {
    await browser.close()
  }
})

test('Layout 768x400: NationalPriceWidget expandido y RadiusSlider tienen intersección geométrica 0 px', async () => {
  const browser = await chromium.launch({ headless: true })
  const context = await browser.newContext({ viewport: { width: 768, height: 400 } })
  const page = await context.newPage()
  const tracker = await attachErrorTracking(page)

  try {
    await page.addInitScript(() => {
      localStorage.setItem('gasolineras_user_province', '28')
    })

    await setupDeterministicApiMock(page)
    await page.goto('http://localhost:5173', { waitUntil: 'domcontentloaded' })

    const slider = page.getByRole('slider', { name: 'Radio de búsqueda en kilómetros' }).first()
    await slider.waitFor({ state: 'visible', timeout: 8000 })

    const expandBtn = page.getByRole('button', { name: 'Ver gráfico nacional' })
    await expandBtn.waitFor({ state: 'visible', timeout: 6000 })
    await expandBtn.click()

    // Esperar a que termine la expansión y aparezca el canvas del gráfico
    await page.locator('canvas').first().waitFor({ state: 'visible', timeout: 6000 })
    await page.waitForTimeout(300)

    const rects = await page.evaluate(() => {
      const sliderInput = document.querySelector('input[type="range"][aria-label="Radio de búsqueda en kilómetros"]')
      const sliderCard = sliderInput?.closest('.glass')
      const nationalBtn = document.querySelector('button[aria-label="Ocultar gráfico nacional"]')
      const nationalCard = nationalBtn?.closest('.glass')

      if (!sliderCard || !nationalCard) return null
      const r1 = sliderCard.getBoundingClientRect()
      const r2 = nationalCard.getBoundingClientRect()

      const overlapX = Math.max(0, Math.min(r1.right, r2.right) - Math.max(r1.left, r2.left))
      const overlapY = Math.max(0, Math.min(r1.bottom, r2.bottom) - Math.max(r1.top, r2.top))

      return {
        sliderRect: { left: r1.left, top: r1.top, right: r1.right, bottom: r1.bottom },
        nationalRect: { left: r2.left, top: r2.top, right: r2.right, bottom: r2.bottom },
        overlapArea: overlapX * overlapY,
      }
    })

    assert.ok(rects, 'Ambos widgets (RadiusSlider y NationalPriceWidget) deben existir y ser visibles en 768x400')
    assert.strictEqual(
      rects.overlapArea,
      0,
      `RadiusSlider y NationalPriceWidget expandido se solapan (${rects.overlapArea} px²): slider=${JSON.stringify(rects.sliderRect)}, national=${JSON.stringify(rects.nationalRect)}`,
    )

    await tracker.assertNoErrors()
  } finally {
    await browser.close()
  }
})
