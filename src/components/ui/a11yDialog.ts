/**
 * Helpers compartidos de accesibilidad para diálogos, drawers y modales.
 * Cumplen WCAG 2.1 AA/AAA: Focus trap, foco inicial/restaurado y gestión segura de `inert`
 * sin marcar contenedores hermanos que contengan otros modales.
 */

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ')

/**
 * Devuelve todos los elementos interactivos visibles y enfocables dentro de un contenedor.
 */
export function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const elements = Array.from(
    container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
  )
  return elements.filter((el) => {
    return (
      !el.hasAttribute('disabled') &&
      el.getAttribute('aria-hidden') !== 'true' &&
      el.offsetParent !== null
    )
  })
}

/**
 * Mantiene el foco ciclando dentro del contenedor durante la navegación con Tab / Shift+Tab.
 */
export function trapFocus(container: HTMLElement, e: KeyboardEvent): void {
  if (e.key !== 'Tab') return

  const focusables = getFocusableElements(container)
  if (focusables.length === 0) {
    e.preventDefault()
    return
  }

  const first = focusables[0]
  const last = focusables[focusables.length - 1]

  if (e.shiftKey) {
    if (document.activeElement === first || !container.contains(document.activeElement)) {
      e.preventDefault()
      last.focus()
    }
  } else {
    if (document.activeElement === last || !container.contains(document.activeElement)) {
      e.preventDefault()
      first.focus()
    }
  }
}

/**
 * Aplica inert de forma segura al contenido de fondo (landmarks principales),
 * omitiendo deliberadamente cualquier nodo que sea o contenga un diálogo o modal.
 * Devuelve una función de limpieza para restaurar el estado original exacto.
 */
export function applySafeInert(dialogElement: HTMLElement): () => void {
  const elementsToRestore: Array<{ el: HTMLElement; hadInert: boolean }> = []

  // Buscamos los contenedores principales de la aplicación (header, main, aside exterior)
  const candidates = document.querySelectorAll<HTMLElement>('header, main, aside, [data-inert-target]')

  candidates.forEach((el) => {
    // Si el diálogo está dentro del elemento, o el elemento contiene el diálogo, no lo marcamos
    if (el.contains(dialogElement) || dialogElement.contains(el)) return

    // Si el elemento contiene otro diálogo abierto, nunca lo marcamos como inert
    const hasOtherDialog = el.querySelector('[role="dialog"], [aria-modal="true"]')
    if (hasOtherDialog) return

    const hadInert = el.hasAttribute('inert')
    if (!hadInert) {
      el.setAttribute('inert', '')
      elementsToRestore.push({ el, hadInert })
    }
  })

  return () => {
    elementsToRestore.forEach(({ el, hadInert }) => {
      if (!hadInert) {
        el.removeAttribute('inert')
      }
    })
  }
}
