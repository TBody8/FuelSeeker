import { useRef, useState } from 'react'
import { Activity, ChevronDown, ChevronUp, Fuel, TrendingUp } from 'lucide-react'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import type { NationalAverage } from '../../types'
import { formatPriceCompact } from '../../utils/format'
import { NationalLineChart } from './NationalLineChart'

gsap.registerPlugin(useGSAP)

interface NationalPriceWidgetProps {
  data: NationalAverage[]
  loading: boolean
  progress: number
  isDark: boolean
  error?: string | null
  warning?: string | null
  onRetry?: () => void
  defaultExpanded?: boolean
  period?: '1y' | '5y'
  onPeriodChange?: (period: '1y' | '5y') => void
  expanded?: boolean
  onToggleExpanded?: () => void
  className?: string
}

export function NationalPriceWidget({
  data,
  loading,
  progress,
  isDark,
  error = null,
  warning = null,
  onRetry,
  defaultExpanded = false,
  period = '1y',
  onPeriodChange,
  expanded: controlledExpanded,
  onToggleExpanded,
  className = '',
}: NationalPriceWidgetProps) {
  const [internalExpanded, setInternalExpanded] = useState(defaultExpanded)
  const isExpanded = controlledExpanded !== undefined ? controlledExpanded : internalExpanded
  const handleToggle = onToggleExpanded ?? (() => setInternalExpanded((prev) => !prev))
  const chartContainerRef = useRef<HTMLDivElement>(null)

  useGSAP(
    () => {
      if (!isExpanded || !chartContainerRef.current) return
      const prefersReduced =
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
      if (prefersReduced) return

      gsap.fromTo(
        chartContainerRef.current,
        { autoAlpha: 0, y: -6, scale: 0.98 },
        { autoAlpha: 1, y: 0, scale: 1, duration: 0.24, ease: 'power2.out' },
      )
    },
    { dependencies: [isExpanded], scope: chartContainerRef },
  )

  const latest = data.length > 0 ? data[0] : null
  const previous = data.length > 1 ? data[1] : null

  const diffGasoline =
    latest && previous ? latest.avgGasoline95 - previous.avgGasoline95 : 0
  const diffDiesel =
    latest && previous ? latest.avgDieselA - previous.avgDieselA : 0

  return (
    <div
      className={`glass pointer-events-auto w-full max-w-sm rounded-2xl p-3 shadow-lift transition-colors duration-200 sm:max-w-md${
        className ? ` ${className}` : ''
      }`}
    >
      {/* Cabecera / Barra siempre visible */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-400">
            <Activity size={15} aria-hidden="true" />
          </span>
          <div>
            <h3 className="text-xs font-bold text-ink dark:text-white">
              Media Nacional (España)
            </h3>
            <p className="text-[10px] text-ink-faint dark:text-slate-400">
              {latest ? `Datos oficiales MITECO · ${latest.date}` : 'Datos oficiales MITECO'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleToggle}
          aria-expanded={isExpanded}
          aria-label={isExpanded ? 'Ocultar gráfico nacional' : 'Ver gráfico nacional'}
          className="flex min-h-[44px] items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold text-ink-soft transition-colors duration-150 hover:bg-slate-100 hover:text-ink dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <span>{isExpanded ? 'Minimizar' : 'Ver gráfico'}</span>
          {isExpanded ? (
            <ChevronDown size={14} aria-hidden="true" />
          ) : (
            <ChevronUp size={14} aria-hidden="true" />
          )}
        </button>
      </div>

      {/* Tarjetas de medias actuales siempre visibles */}
      <div className="mt-2.5 grid grid-cols-2 gap-2">
        <div className="rounded-xl border border-emerald-500/20 bg-emerald-50/50 p-2 dark:border-emerald-500/20 dark:bg-emerald-950/20">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-semibold text-emerald-800 dark:text-emerald-300">
              Gasolina 95
            </span>
            <Fuel size={12} className="text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
          </div>
          <div className="mt-1 flex items-baseline justify-between">
            <span className="price-nums text-base font-extrabold text-emerald-700 dark:text-emerald-400">
              {latest ? `${formatPriceCompact(latest.avgGasoline95)} €` : '—'}
            </span>
            {diffGasoline !== 0 && (
              <span
                className={`price-nums flex items-center text-[10px] font-bold ${
                  diffGasoline < 0
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {diffGasoline < 0 ? '↓' : '↑'}{' '}
                {Math.abs(diffGasoline).toFixed(3).replace('.', ',')}
              </span>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-blue-500/20 bg-blue-50/50 p-2 dark:border-blue-500/20 dark:bg-blue-950/20">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-semibold text-blue-800 dark:text-blue-300">
              Gasóleo A
            </span>
            <TrendingUp size={12} className="text-blue-600 dark:text-blue-400" aria-hidden="true" />
          </div>
          <div className="mt-1 flex items-baseline justify-between">
            <span className="price-nums text-base font-extrabold text-blue-700 dark:text-blue-400">
              {latest ? `${formatPriceCompact(latest.avgDieselA)} €` : '—'}
            </span>
            {diffDiesel !== 0 && (
              <span
                className={`price-nums flex items-center text-[10px] font-bold ${
                  diffDiesel < 0
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {diffDiesel < 0 ? '↓' : '↑'}{' '}
                {Math.abs(diffDiesel).toFixed(3).replace('.', ',')}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Gráfico expandible */}
      {isExpanded && (
        <div
          ref={chartContainerRef}
          className="mt-3 border-t border-slate-200/60 pt-3 dark:border-slate-800"
        >
          {/* Selector elegante de periodo temporal */}
          <div className="mb-2.5 flex items-center justify-between">
            <span className="text-[11px] font-bold text-ink dark:text-slate-200">
              Evolución de precios
            </span>
            <div className="flex rounded-lg bg-slate-100 p-0.5 text-[10.5px] dark:bg-slate-800">
              <button
                type="button"
                onClick={() => onPeriodChange?.('1y')}
                className={`min-h-[44px] rounded-md px-3 py-1 font-bold transition-colors duration-150 ${
                  period === '1y'
                    ? 'bg-white text-emerald-700 shadow-xs dark:bg-slate-700 dark:text-emerald-400'
                    : 'text-ink-soft hover:text-ink dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                1 Año
              </button>
              <button
                type="button"
                onClick={() => onPeriodChange?.('5y')}
                className={`min-h-[44px] rounded-md px-3 py-1 font-bold transition-colors duration-150 ${
                  period === '5y'
                    ? 'bg-white text-emerald-700 shadow-xs dark:bg-slate-700 dark:text-emerald-400'
                    : 'text-ink-soft hover:text-ink dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                5 Años
              </button>
            </div>
          </div>

          {warning && !loading && (
            <div role="status" className="mb-2 text-xs text-amber-800 dark:text-amber-200">
              {warning}
              <button type="button" onClick={onRetry} className="ml-2 min-h-[44px] underline">
                Reintentar fechas pendientes
              </button>
            </div>
          )}
          {loading ? (
            <div className="flex h-44 flex-col items-center justify-center gap-2" role="status">
              <div className="h-2 w-3/4 max-w-xs overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                <div
                  className="h-full bg-accent transition-[width] duration-200"
                  style={{ width: `${Math.round(progress * 100)}%` }}
                />
              </div>
              <p className="text-[11px] text-ink-faint dark:text-slate-400">
                Cargando histórico nacional ({Math.round(progress * 100)}%)…
              </p>
            </div>
          ) : error ? (
            <div
              role="alert"
              className="flex h-36 flex-col items-center justify-center gap-2.5 rounded-xl border border-rose-200/70 bg-rose-50/60 p-3 text-center dark:border-rose-900/50 dark:bg-rose-950/30"
            >
              <p className="text-xs font-medium text-rose-700 dark:text-rose-300">
                {error}
              </p>
              {onRetry && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-rose-700 dark:bg-rose-500 dark:hover:bg-rose-600"
                >
                  Reintentar
                </button>
              )}
            </div>
          ) : data.length > 0 ? (
            <div>
              <div className="h-44">
                <NationalLineChart data={data} isDark={isDark} period={period} />
              </div>
              <p className="mt-1.5 text-[10px] text-ink-faint dark:text-slate-400">
                {period === '5y'
                  ? 'Evolución de los últimos 5 años (muestreo trimestral MITECO).'
                  : 'Evolución del último año (muestreo mensual MITECO).'}
              </p>
            </div>
          ) : (
            <div className="flex h-32 items-center justify-center text-xs text-ink-faint dark:text-slate-400">
              Sin datos disponibles
            </div>
          )}
        </div>
      )}
    </div>
  )
}
