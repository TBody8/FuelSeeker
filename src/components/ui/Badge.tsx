import type { ReactNode } from 'react'

type BadgeTone = 'accent' | 'danger' | 'warning' | 'neutral'

interface BadgeProps {
  tone?: BadgeTone
  children: ReactNode
  className?: string
}

const toneClasses: Record<BadgeTone, string> = {
  accent: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/70 dark:text-emerald-200',
  danger: 'bg-red-100 text-red-800 dark:bg-red-950/70 dark:text-red-200',
  warning: 'bg-amber-100 text-amber-900 dark:bg-amber-950/70 dark:text-amber-200',
  neutral: 'bg-slate-100 text-ink-soft dark:bg-slate-800 dark:text-slate-300',
}

export function Badge({ tone = 'neutral', children, className = '' }: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${toneClasses[tone]} ${className}`}
    >
      {children}
    </span>
  )
}