import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from '../../.opencode/skills/playwright-skill/node_modules/playwright/index.mjs'
import { setupDeterministicApiMock } from '../helpers/mockApi.mjs'

test('Control de radio y selector de combustible: interactividad exacta con flechas de teclado en escritorio', async () => {
  const browser = await chromium.launch({ headless: true })
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  })
  const page = await context.newPage()

  const pageErrors = []
  page.on('pageerror', (err) => pageErrors.push(err.message))

  try {
    await page.addInitScript(() => {
      localStorage.setItem('gasolineras_user_province', '28')
    })

    await setupDeterministicApiMock(page)
    await page.goto('http://localhost:5173', { waitUntil: 'domcontentloaded' })

    // 1. RadiusSlider: exactamente +1 con ArrowRight y -1 con ArrowLeft
    const slider = page.getByRole('slider', { name: 'Radio de búsqueda en kilómetros' }).first()
    await slider.waitFor({ state: 'visible', timeout: 6000 })

    const initialVal = Number(await slider.inputValue())
    assert.ok(Number.isFinite(initialVal), `El valor inicial del slider debe ser numérico: ${initialVal}`)

    await slider.focus()

    await page.keyboard.press('ArrowRight')
    const valAfterRight = Number(await slider.inputValue())
    assert.strictEqual(
      valAfterRight,
      initialVal + 1,
      `ArrowRight debe incrementar exactamente +1 (inicial: ${initialVal}, tras ArrowRight: ${valAfterRight})`,
    )

    await page.keyboard.press('ArrowLeft')
    const valAfterLeft = Number(await slider.inputValue())
    assert.strictEqual(
      valAfterLeft,
      initialVal,
      `ArrowLeft debe decrementar exactamente -1 (tras ArrowRight: ${valAfterRight}, tras ArrowLeft: ${valAfterLeft})`,
    )

    // 2. FuelTypeSelector (role="radio"): cambia entre Gasolina 95 y Gasóleo A con ArrowRight/ArrowLeft
    const radioGasolina = page.getByRole('radio', { name: 'Gasolina 95' })
    const radioDiesel = page.getByRole('radio', { name: 'Gasóleo A' })

    await radioGasolina.waitFor({ state: 'visible', timeout: 4000 })
    assert.strictEqual(await radioGasolina.getAttribute('aria-checked'), 'true', 'Gasolina 95 debe estar activa inicialmente')
    assert.strictEqual(await radioDiesel.getAttribute('aria-checked'), 'false')

    await radioGasolina.focus()
    await page.keyboard.press('ArrowRight')

    assert.strictEqual(
      await radioDiesel.getAttribute('aria-checked'),
      'true',
      'ArrowRight en FuelTypeSelector debe seleccionar Gasóleo A',
    )
    assert.strictEqual(await radioGasolina.getAttribute('aria-checked'), 'false')

    await page.keyboard.press('ArrowLeft')

    assert.strictEqual(
      await radioGasolina.getAttribute('aria-checked'),
      'true',
      'ArrowLeft en FuelTypeSelector debe volver a seleccionar Gasolina 95',
    )
    assert.strictEqual(await radioDiesel.getAttribute('aria-checked'), 'false')

    assert.deepStrictEqual(pageErrors, [], `No debe haber pageerror: ${pageErrors.join('; ')}`)
  } finally {
    await browser.close()
  }
})
