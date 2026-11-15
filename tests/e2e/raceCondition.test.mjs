import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from '../../.opencode/skills/playwright-skill/node_modules/playwright/index.mjs'
import { setupDeterministicApiMock } from '../helpers/mockApi.mjs'

test('Condición de carrera: Barcelona 8 lenta / Sevilla 41 rápida preserva municipios correctos de Sevilla', async () => {
  const browser = await chromium.launch({ headless: true })
  const context = await browser.newContext()
  const page = await context.newPage()

  try {
    // Barcelona tarda 500ms, Sevilla tarda 50ms
    await setupDeterministicApiMock(page, {
      barcelonaDelayMs: 500,
      sevillaDelayMs: 50,
    })

    await page.goto('http://localhost:5173', { waitUntil: 'domcontentloaded' })

    // Localizar el selector de provincia
    const provinceSelect = page.locator('select').first()
    await provinceSelect.waitFor({ state: 'visible', timeout: 5000 })

    // Seleccionar Barcelona (id 8 o '8' o '08')
    await provinceSelect.selectOption({ label: 'BARCELONA' })

    // Inmediatamente cambiar a Sevilla (id 41)
    await page.waitForTimeout(40)
    await provinceSelect.selectOption({ label: 'SEVILLA' })

    // Esperar a que la respuesta lenta de Barcelona se haya completado
    await page.waitForTimeout(700)

    // El segundo select (municipios) debe tener opciones de Sevilla y NINGUNA de Barcelona
    const municipalitySelect = page.locator('select').nth(1)
    const optionsText = await municipalitySelect.innerText()

    assert.ok(
      /SEVILLA|DOS HERMANAS|ALCALA DE GUADAIRA/i.test(optionsText),
      'El selector de municipios debe contener municipios de Sevilla',
    )
    assert.ok(
      !/BADALONA|SABADELL/i.test(optionsText),
      'El selector de municipios NO debe contener municipios de Barcelona por respuesta tardía',
    )
  } finally {
    await browser.close()
  }
})
