import { useCallback, useEffect, useRef, useState } from 'react'
import type { CostcoFeed } from '../../server/costco-feed.js'
import { validateCostcoFeed } from '../services/costcoService'

const madridClockFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Madrid',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

export function useCostcoPrices() {
  const [data, setData] = useState<CostcoFeed | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const controllerRef = useRef<AbortController | null>(null)
  const load = useCallback(async () => {
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setLoading(true)
    try {
      const response = await fetch('/api/costco-prices', {
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
        cache: 'no-store',
      })
      if (!response.ok) throw new Error('No se pudo leer el archivo de precios de socios.')
      const feed: unknown = await response.json()
      validateCostcoFeed(feed)
      if (controller.signal.aborted) return
      setData(feed)
      setError(null)
    } catch (err) {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : 'No se pudieron cargar los precios de socios.')
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }, [])
  useEffect(() => {
    void load()
    let refreshSlot = ''
    const timer = window.setInterval(() => {
      const parts = Object.fromEntries(
        madridClockFormatter.formatToParts().map((p) => [p.type, p.value]),
      )
      const slot = `${parts.year}-${parts.month}-${parts.day}`
      const hour = Number(parts.hour)
      const minute = Number(parts.minute)
      if ((hour > 23 || (hour === 23 && minute >= 2)) && refreshSlot !== slot) {
        refreshSlot = slot
        void load()
      }
    }, 60000)
    return () => {
      window.clearInterval(timer)
      controllerRef.current?.abort()
    }
  }, [load])
  return { data, loading, error, load }
}
