import { useRef } from 'react'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import type { FuelType } from '../../types'

gsap.registerPlugin(useGSAP)

interface FuelTypeSelectorProps {
  value: FuelType
  onChange: (value: FuelType) => void
}

const options: { value: FuelType; label: string }[] = [
  { value: 'gasoline95', label: 'Gasolina 95' },
  { value: 'dieselA', label: 'Gasóleo A' },
]

export function FuelTypeSelector({ value, onChange }: FuelTypeSelectorProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const pillRef = useRef<HTMLDivElement>(null)
  const buttonRefs = useRef<(HTMLButtonElement | null)[]>([])

  useGSAP(
    () => {
      if (!pillRef.current) return
      const isGasoline = value === 'gasoline95'
      const prefersReduced =
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches

      gsap.to(pillRef.current, {
        xPercent: isGasoline ? 0 : 100,
        duration: prefersReduced ? 0 : 0.24,
        ease: 'power2.out',
      })
    },
    { dependencies: [value], scope: containerRef },
  )

  const handleKeyDown = (e: React.KeyboardEvent, index: number) => {
    let nextIndex = index
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault()
      nextIndex = (index + 1) % options.length
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault()
      nextIndex = (index - 1 + options.length) % options.length
    } else if (e.key === 'Home') {
      e.preventDefault()
      nextIndex = 0
    } else if (e.key === 'End') {
      e.preventDefault()
      nextIndex = options.length - 1
    } else {
      return
    }

    const nextOption = options[nextIndex]
    onChange(nextOption.value)
    buttonRefs.current[nextIndex]?.focus()
  }

  return (
    <div
      ref={containerRef}
      role="radiogroup"
      aria-label="Tipo de carburante"
      className="relative grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800"
    >
      {/* Indicador deslizante animado con GSAP */}
      <div
        ref={pillRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-1 left-1 w-[calc(50%-4px)] rounded-lg bg-white shadow-sm ring-1 ring-black/5 dark:bg-slate-700 dark:ring-white/10"
      />

      {options.map((opt, index) => {
        const active = value === opt.value
        return (
          <button
            key={opt.value}
            ref={(el) => {
              buttonRefs.current[index] = el
            }}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(opt.value)}
            onKeyDown={(e) => handleKeyDown(e, index)}
            className={`relative z-10 flex min-h-[44px] items-center justify-center rounded-lg px-3 py-2 text-xs font-bold transition-colors duration-150 ${
              active
                ? 'text-ink dark:text-white'
                : 'text-ink-soft hover:text-ink dark:text-slate-300 dark:hover:text-white'
            }`}
          >
            {opt.label}
          </button>
        )
      })}
    </div>
  )
}
