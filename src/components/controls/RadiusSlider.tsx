import { Radar } from 'lucide-react'
import { RADIUS_MAX_KM, RADIUS_MIN_KM } from '../../utils/constants'

interface RadiusSliderProps {
  value: number
  onChange: (value: number) => void
}

export function RadiusSlider({ value, onChange }: RadiusSliderProps) {
  const min = RADIUS_MIN_KM
  const max = RADIUS_MAX_KM

  const sliderPercent = ((value - min) / (max - min)) * 100

  return (
    <div className="glass pointer-events-auto w-full max-w-[260px] rounded-2xl px-3 py-2 shadow-lift">
      <div className="mb-0.5 flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <Radar size={15} className="text-accent" aria-hidden="true" />
          <span className="text-xs font-semibold text-ink-soft dark:text-slate-300">
            Radio de búsqueda
          </span>
        </div>
        <span className="price-nums rounded-md bg-accent-soft px-2 py-0.5 text-xs font-bold text-accent-strong dark:text-emerald-300">
          {value} km
        </span>
      </div>

      <div className="flex min-h-[44px] items-center">
        <input
          type="range"
          min={min}
          max={max}
          step={1}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          aria-label="Radio de búsqueda en kilómetros"
          className="h-2 w-full cursor-pointer appearance-none rounded-full bg-slate-200 accent-emerald-600 dark:bg-slate-700"
          style={{
            background: `linear-gradient(to right, var(--color-accent) 0%, var(--color-accent) ${sliderPercent}%, var(--color-line) ${sliderPercent}%, var(--color-line) 100%)`,
          }}
        />
      </div>

      <div className="mt-0.5 flex justify-between text-xs font-medium text-ink-faint dark:text-slate-400">
        <span>{min} km</span>
        <span>{max} km</span>
      </div>
    </div>
  )
}
