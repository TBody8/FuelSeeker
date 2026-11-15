import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from '../../.opencode/skills/playwright-skill/node_modules/playwright/index.mjs'
import { setupDeterministicApiMock } from '../helpers/mockApi.mjs'

test('Accesibilidad Drawer móvil y NationalMobileModal: inert, focus trap, labels, no robo de foco y restore en Escape', async () => {
  const browser = await chromium.launch({ headless: true })
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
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

    const triggerBtn = page.getByRole('button', { name: /Ver \d+ gasolineras/i })
    await triggerBtn.waitFor({ state: 'visible', timeout: 8000 })

    // Marcar el botón disparador para comprobar identidad exacta tras Escape
    await triggerBtn.evaluate((el) => {
      el.dataset.testTrigger = 'mobile-drawer-trigger'
    })

    // a) Con drawer cerrado, inert está presente y pulsar Tab desde el botón inferior jamás enfoca nada dentro del drawer cerrado
    const drawerDialog = page.locator('[role="dialog"][aria-label="Panel de búsqueda de gasolineras"]')
    const hasInert = await drawerDialog.evaluate((el) => el.hasAttribute('inert'))
    assert.strictEqual(hasInert, true, 'El drawer cerrado debe tener el atributo inert')

    await triggerBtn.focus()
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('Tab')
      const insideClosedDrawer = await page.evaluate(() => {
        const drawer = document.querySelector('[role="dialog"][aria-label="Panel de búsqueda de gasolineras"]')
        return Boolean(drawer && drawer.contains(document.activeElement))
      })
      assert.strictEqual(insideClosedDrawer, false, 'Tab con drawer cerrado jamás debe enfocar dentro del drawer')
    }

    // b) Abrir el drawer desde el botón disparador
    await triggerBtn.focus()
    await triggerBtn.click()
    await drawerDialog.waitFor({ state: 'visible', timeout: 4000 })

    // Esperar a que el foco inicial entre al diálogo (timer de 50ms en MobileDrawer)
    await page.waitForFunction(() => {
      const drawer = document.querySelector('[role="dialog"][aria-label="Panel de búsqueda de gasolineras"]')
      return Boolean(drawer && drawer.contains(document.activeElement))
    }, { timeout: 3000 })

    // Cada <label> dentro del diálogo tiene label.control visible y dentro del diálogo
    const labelCheck = await page.evaluate(() => {
      const drawer = document.querySelector('[role="dialog"][aria-label="Panel de búsqueda de gasolineras"]')
      if (!drawer) return { ok: false, reason: 'Drawer no encontrado' }
      const labels = Array.from(drawer.querySelectorAll('label'))
      if (labels.length === 0) return { ok: false, reason: 'No hay <label> dentro del drawer' }
      for (const label of labels) {
        const ctrl = label.control
        if (!ctrl) return { ok: false, reason: `Label "${label.textContent?.trim()}" no tiene .control asociado` }
        if (!drawer.contains(ctrl)) return { ok: false, reason: `Control de "${label.textContent?.trim()}" no está dentro del diálogo` }
        const rect = ctrl.getBoundingClientRect()
        const style = window.getComputedStyle(ctrl)
        if (rect.width === 0 || rect.height === 0 || style.visibility === 'hidden' || style.display === 'none') {
          return { ok: false, reason: `Control de "${label.textContent?.trim()}" no es visible` }
        }
      }
      return { ok: true, count: labels.length }
    })
    assert.ok(labelCheck.ok, labelCheck.reason || 'Todos los labels deben tener control visible dentro del diálogo')

    // Tab y Shift+Tab ciclan sin salir del diálogo
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press('Tab')
      const inDialog = await page.evaluate(() => {
        const drawer = document.querySelector('[role="dialog"][aria-label="Panel de búsqueda de gasolineras"]')
        return Boolean(drawer && drawer.contains(document.activeElement))
      })
      assert.strictEqual(inDialog, true, `Tab #${i + 1} salió del diálogo`)
    }
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press('Shift+Tab')
      const inDialog = await page.evaluate(() => {
        const drawer = document.querySelector('[role="dialog"][aria-label="Panel de búsqueda de gasolineras"]')
        return Boolean(drawer && drawer.contains(document.activeElement))
      })
      assert.strictEqual(inDialog, true, `Shift+Tab #${i + 1} salió del diálogo`)
    }

    // Cambiar combustible (Gasóleo A) dentro del drawer NO roba el foco de vuelta al botón cerrar
    const dieselRadio = drawerDialog.getByRole('radio', { name: 'Gasóleo A' })
    await dieselRadio.click()
    await page.waitForTimeout(100)
    const focusAfterFuelChange = await page.evaluate(() => {
      const active = document.activeElement
      return {
        ariaLabel: active?.getAttribute('aria-label') || '',
        role: active?.getAttribute('role') || '',
        text: active?.textContent?.trim() || '',
      }
    })
    assert.notStrictEqual(
      focusAfterFuelChange.ariaLabel,
      'Cerrar panel de gasolineras',
      'Cambiar combustible dentro del drawer NO debe robar el foco de vuelta al botón cerrar',
    )

    // Pulsar Escape cierra y restaura document.activeElement exactamente al botón disparador
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => {
      const drawer = document.querySelector('[role="dialog"][aria-label="Panel de búsqueda de gasolineras"]')
      return Boolean(drawer && drawer.hasAttribute('inert'))
    }, { timeout: 3000 })

    const restoredToTrigger = await page.evaluate(
      () => document.activeElement?.getAttribute('data-test-trigger') === 'mobile-drawer-trigger',
    )
    assert.strictEqual(restoredToTrigger, true, 'Escape debe restaurar document.activeElement exactamente al botón disparador')

    // c) Verificar NationalMobileModal
    const nationalBtn = page.getByRole('button', { name: /Medias España/i })
    await nationalBtn.waitFor({ state: 'visible', timeout: 4000 })
    await nationalBtn.evaluate((el) => {
      el.dataset.testNationalTrigger = 'national-modal-trigger'
    })

    await nationalBtn.focus()
    await nationalBtn.click()

    const nationalDialog = page.getByRole('dialog', { name: 'Medias Nacionales y Evolución' })
    await nationalDialog.waitFor({ state: 'visible', timeout: 4000 })

    const focusInNationalModal = await page.evaluate(() => {
      const modal = document.querySelector('[role="dialog"][aria-label="Medias Nacionales y Evolución"]')
      return Boolean(modal && modal.contains(document.activeElement))
    })
    assert.strictEqual(focusInNationalModal, true, 'El foco inicial debe entrar dentro de NationalMobileModal')

    await page.keyboard.press('Escape')
    await nationalDialog.waitFor({ state: 'hidden', timeout: 4000 })

    const restoredToNationalBtn = await page.evaluate(
      () => document.activeElement?.getAttribute('data-test-national-trigger') === 'national-modal-trigger',
    )
    assert.strictEqual(
      restoredToNationalBtn,
      true,
      'Escape en NationalMobileModal debe restaurar el foco exactamente al botón "Medias España"',
    )

    assert.deepStrictEqual(pageErrors, [], `No debe haber pageerror: ${pageErrors.join('; ')}`)
  } finally {
    await browser.close()
  }
})
