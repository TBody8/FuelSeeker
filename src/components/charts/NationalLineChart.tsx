import { useState } from 'react'
import type { NationalAverage } from '../../types'
import { formatPriceCompact, parseApiDate } from '../../utils/format'

const WIDTH = 360
const HEIGHT = 176
const LEFT = 38
const RIGHT = 10
const TOP = 8
const BOTTOM = 28

export function NationalLineChart({ data, period, isDark }: {
  data: NationalAverage[]
  period: '1y' | '5y'
  isDark: boolean
}) {
  const [showGasoline, setShowGasoline] = useState(true)
  const [showDiesel, setShowDiesel] = useState(true)
  const [active, setActive] = useState<number | null>(null)
  const sorted = [...data].sort((a, b) => parseApiDate(a.date).getTime() - parseApiDate(b.date).getTime())
  if (!sorted.length) return null
  const prices = sorted.flatMap((point) => [point.avgGasoline95, point.avgDieselA])
  const min = Math.floor((Math.min(...prices) - 0.02) * 10) / 10
  const max = Math.ceil((Math.max(...prices) + 0.02) * 10) / 10
  const first = parseApiDate(sorted[0].date).getTime()
  const last = parseApiDate(sorted.at(-1)!.date).getTime()
  const x = (point: NationalAverage) => LEFT + (parseApiDate(point.date).getTime() - first) / Math.max(1, last - first) * (WIDTH - LEFT - RIGHT)
  const y = (price: number) => TOP + (max - price) / (max - min) * (HEIGHT - TOP - BOTTOM)
  const line = (key: 'avgGasoline95' | 'avgDieselA') => sorted.map((point, i) => `${i ? 'L' : 'M'}${x(point).toFixed(2)},${y(point[key]).toFixed(2)}`).join(' ')
  const green = isDark ? '#34d399' : '#047857'
  const blue = isDark ? '#60a5fa' : '#1d4ed8'
  const tick = isDark ? '#cbd5e1' : '#475569'
  const indices = [...new Set(Array.from({ length: Math.min(6, sorted.length) }, (_, i) => Math.round(i * (sorted.length - 1) / Math.max(1, Math.min(6, sorted.length) - 1))))]
  const current = active === null ? null : sorted[Math.min(active, sorted.length - 1)]
  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 justify-end gap-2 text-[10px] font-semibold">
        <button type="button" aria-pressed={showGasoline} onClick={() => setShowGasoline((value) => !value)}
          className={`min-h-[44px] rounded px-1 focus-visible:outline-2 focus-visible:outline-offset-2 ${showGasoline ? 'text-emerald-800 dark:text-emerald-300' : 'text-ink-soft line-through'}`}>
          Gasolina 95
        </button>
        <button type="button" aria-pressed={showDiesel} onClick={() => setShowDiesel((value) => !value)}
          className={`min-h-[44px] rounded px-1 focus-visible:outline-2 focus-visible:outline-offset-2 ${showDiesel ? 'text-blue-800 dark:text-blue-300' : 'text-ink-soft line-through'}`}>
          Gasóleo A
        </button>
      </div>
      <div tabIndex={0} role="group" aria-label="Consultar fechas del gráfico con las flechas izquierda y derecha"
        className="relative min-h-0 flex-1 rounded focus-visible:outline-2 focus-visible:outline-accent"
        onKeyDown={(event) => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
          event.preventDefault()
          setActive((value) => Math.max(0, Math.min(sorted.length - 1, (value ?? sorted.length - 1) + (event.key === 'ArrowLeft' ? -1 : 1))))
        }}
        onPointerLeave={() => setActive(null)}
        onPointerMove={(event) => {
          const rect = event.currentTarget.getBoundingClientRect()
          const pointerX = (event.clientX - rect.left) / rect.width * WIDTH
          let closest = 0
          sorted.forEach((point, i) => { if (Math.abs(x(point) - pointerX) < Math.abs(x(sorted[closest]) - pointerX)) closest = i })
          setActive(closest)
        }}>
        <svg role="img" aria-label={`Evolución de la media nacional de Gasolina 95 y Gasóleo A, ${period === '5y' ? 'cinco años' : 'un año'}`}
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" className="block h-full w-full">
          <title>Media nacional MITECO</title>
          {Array.from({ length: 5 }, (_, i) => {
            const price = min + (max - min) * i / 4
            return <g key={i}>
              <line x1={LEFT} x2={WIDTH - RIGHT} y1={y(price)} y2={y(price)} stroke="rgba(148,163,184,0.25)" />
              <text x={LEFT - 5} y={y(price) + 4} textAnchor="end" fill={tick} fontSize="11">
                {price.toLocaleString('es-ES', { maximumFractionDigits: 2 })} €
              </text>
            </g>
          })}
          {indices.map((i) => <text key={i} x={x(sorted[i])} y={HEIGHT - 7}
            textAnchor={i === 0 ? 'start' : i === sorted.length - 1 ? 'end' : 'middle'}
            fill={tick} fontSize="11">
            {parseApiDate(sorted[i].date).toLocaleDateString('es-ES', period === '5y' ? { year: 'numeric' } : { month: 'short', year: '2-digit' })}
          </text>)}
          {showGasoline && <path d={`${line('avgGasoline95')} L${x(sorted.at(-1)!)},${HEIGHT - BOTTOM} L${LEFT},${HEIGHT - BOTTOM} Z`}
            fill={isDark ? 'rgba(52,211,153,0.10)' : 'rgba(4,120,87,0.10)'} />}
          {showGasoline && <path d={line('avgGasoline95')} stroke={green} strokeWidth="2" fill="none" vectorEffect="non-scaling-stroke" />}
          {showDiesel && <path d={line('avgDieselA')} stroke={blue} strokeWidth="2" fill="none" vectorEffect="non-scaling-stroke" />}
          {sorted.map((point) => <g key={point.date}>
            {showGasoline && <circle cx={x(point)} cy={y(point.avgGasoline95)} r="2" fill={green} />}
            {showDiesel && <circle cx={x(point)} cy={y(point.avgDieselA)} r="2" fill={blue} />}
          </g>)}
          {current && <line x1={x(current)} x2={x(current)} y1={TOP} y2={HEIGHT - BOTTOM} stroke={tick} strokeDasharray="3 3" />}
        </svg>
        {current && <div role="status" className="pointer-events-none absolute left-10 top-0 rounded border border-slate-200 bg-white p-2 text-[10px] text-slate-800 shadow-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
          <p className="font-bold">{current.date}</p>
          <p>Gasolina 95: {formatPriceCompact(current.avgGasoline95)} €/L</p>
          <p>Gasóleo A: {formatPriceCompact(current.avgDieselA)} €/L</p>
        </div>}
      </div>
      <table className="sr-only">
        <caption>Valores de la media nacional del gráfico</caption>
        <thead><tr><th>Fecha</th><th>Gasolina 95</th><th>Gasóleo A</th></tr></thead>
        <tbody>{sorted.map((point) => <tr key={point.date}>
          <td>{point.date}</td><td>{formatPriceCompact(point.avgGasoline95)} €/L</td><td>{formatPriceCompact(point.avgDieselA)} €/L</td>
        </tr>)}</tbody>
      </table>
    </div>
  )
}
