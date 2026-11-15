import { useEffect, useRef } from 'react'
import { X } from 'lucide-react'
import type { ReactNode } from 'react'
import { applySafeInert, getFocusableElements, trapFocus } from '../ui/a11yDialog'

interface MobileDrawerProps {
  open: boolean
  onClose: () => void
  children: ReactNode
}

export function MobileDrawer({ open, onClose, children }: MobileDrawerProps) {
  const drawerRef = useRef<HTMLDivElement>(null)
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const previousActiveElementRef = useRef<HTMLElement | null>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    if (!open) return

    // Guardar el elemento activo previo para restaurar el foco al cerrar
    if (document.activeElement instanceof HTMLElement) {
      previousActiveElementRef.current = document.activeElement
    }

    // Foco inicial accesible en el botón de cerrar o primer elemento enfocable
    const timer = setTimeout(() => {
      if (closeButtonRef.current) {
        closeButtonRef.current.focus()
      } else if (drawerRef.current) {
        const [first] = getFocusableElements(drawerRef.current)
        first?.focus()
      }
    }, 50)

    // Aplicar inert seguro a landmarks de fondo sin alterar otros modales/diálogos
    const cleanupInert = drawerRef.current
      ? applySafeInert(drawerRef.current)
      : () => {}

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onCloseRef.current()
      } else if (e.key === 'Tab' && drawerRef.current) {
        trapFocus(drawerRef.current, e)
      }
    }

    window.addEventListener('keydown', handleKeyDown)

    return () => {
      clearTimeout(timer)
      window.removeEventListener('keydown', handleKeyDown)
      cleanupInert()

      // Restaurar foco al elemento que abrió el panel
      if (
        previousActiveElementRef.current &&
        document.contains(previousActiveElementRef.current)
      ) {
        previousActiveElementRef.current.focus()
      }
    }
  }, [open])

  return (
    <>
      {/* Backdrop */}
      <div
        aria-hidden="true"
        onClick={onClose}
        className={`fixed inset-0 z-[1100] bg-slate-950/50 backdrop-blur-sm transition-opacity duration-300 md:hidden ${
          open ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
      />

      {/* Drawer panel */}
      <div
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-label="Panel de búsqueda de gasolineras"
        aria-hidden={!open}
        inert={!open ? true : undefined}
        className={`fixed bottom-0 left-0 top-0 z-[1200] flex w-[min(92vw,400px)] flex-col bg-white shadow-2xl transition-transform duration-300 ease-out md:hidden dark:bg-slate-900 ${
          open ? 'translate-x-0' : '-translate-x-full pointer-events-none'
        }`}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200/70 px-4 py-2.5 dark:border-slate-800">
          <p className="text-sm font-bold text-ink dark:text-white">Gasolineras & Precios</p>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Cerrar panel de gasolineras"
            className="inline-flex h-11 w-11 min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-ink-soft transition-colors duration-150 hover:bg-slate-100 hover:text-ink dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        <div className="min-h-0 flex-1">{children}</div>
      </div>
    </>
  )
}
