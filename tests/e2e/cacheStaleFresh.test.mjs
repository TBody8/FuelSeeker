import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from '../../.opencode/skills/playwright-skill/node_modules/playwright/index.mjs'
import {
  MOCK_CACHED_STATION_STALE,
  MOCK_STATION_RAW_FRESH,
  OFFICIAL_PROVINCES_LIST,
} from '../helpers/fixtures.mjs'

test('Cache Stale-While-Revalidate: muestra stale 1,111, actualiza a 1,999 y gasolineras:theme="dark" sobrevive tras recargar', async () => {
  const browser = await chromium.launch({ headless: true })
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  })
  const page = await context.newPage()

  const pageErrors = []
  page.on('pageerror', (err) => pageErrors.push(err.message))

  try {
    const staleTimestamp = Date.now() - 30 * 60 * 1000 // 30 minutos (> CACHE_FRESH_MS)
    const stalePayload = {
      version: 'member-v3',
      timestamp: staleTimestamp,
      data: [MOCK_CACHED_STATION_STALE],
    }
    const staleEmptyAdjacent = {
      version: 'member-v3',
      timestamp: staleTimestamp,
      data: [],
    }

    // Sembrar localStorage solo en la carga inicial (no re-sembrar tras reload)
    await page.addInitScript(
      ({ payload, emptyAdj }) => {
        if (!sessionStorage.getItem('__seeded_once')) {
          sessionStorage.setItem('__seeded_once', '1')
          localStorage.setItem('gasolineras_user_province', '28')
          localStorage.setItem('gasolineras:member-v3:prov_28', JSON.stringify(payload))
          localStorage.setItem('gasolineras:member-v3:prov_45', JSON.stringify(emptyAdj))
          localStorage.setItem('gasolineras:theme', 'dark')
        }
      },
      { payload: stalePayload, emptyAdj: staleEmptyAdjacent },
    )

    let releaseFreshResponse
    const freshGate = new Promise((resolve) => {
      releaseFreshResponse = resolve
    })
    let provRequestCount = 0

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
        provRequestCount += 1
        if (provRequestCount === 1) {
          await freshGate
        }
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            Fecha: '01/01/2026 12:00:00',
            ListaEESSPrecio: [MOCK_STATION_RAW_FRESH],
            Nota: 'OK',
            ResultadoConsulta: 'OK',
          }),
        })
      }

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

    await page.goto('http://localhost:5173', { waitUntil: 'domcontentloaded' })

    // 1. Primero debe mostrarse el precio stale 1,111 de la caché antes de que llegue la respuesta fresca
    const stalePriceLocator = page.locator('text=/1,111|1\\.111/').first()
    await stalePriceLocator.waitFor({ state: 'visible', timeout: 5000 })

    // 2. Liberar la respuesta fresca y comprobar que la UI se actualiza a 1,999
    releaseFreshResponse()

    const freshPriceLocator = page.locator('text=/1,999|1\\.999/').first()
    await freshPriceLocator.waitFor({ state: 'visible', timeout: 5000 })

    // 3. Recargar y verificar que gasolineras:theme === 'dark' sobrevive intacto a la purga/revalidación
    await page.reload({ waitUntil: 'domcontentloaded' })
    await freshPriceLocator.waitFor({ state: 'visible', timeout: 5000 })

    const themeValue = await page.evaluate(() => localStorage.getItem('gasolineras:theme'))
    assert.strictEqual(
      themeValue,
      'dark',
      `localStorage.getItem('gasolineras:theme') debe sobrevivir intacto como 'dark', pero fue: ${themeValue}`,
    )
    const hasDarkClass = await page.evaluate(() => document.documentElement.classList.contains('dark'))
    assert.strictEqual(hasDarkClass, true, 'document.documentElement debe mantener la clase .dark tras recargar')

    assert.deepStrictEqual(pageErrors, [], `No debe haber pageerror: ${pageErrors.join('; ')}`)
  } finally {
    await browser.close()
  }
})
