import type { NationalAverage } from '../src/types/index.js'
export interface NationalFeed {
  schemaVersion: number
  source: string
  updatedAt: string | null
  lastAttemptAt: string | null
  lastScheduledDate: string | null
  lastError: string | null
  missingDates: string[]
  periods: Record<'1y' | '5y', NationalAverage[]>
}
export function nationalDates(now?: Date): Record<'1y' | '5y', string[]>
export function emptyNationalFeed(): NationalFeed
export function shouldRunNational(feed: NationalFeed, now?: Date): boolean
export function synchronizeNational(previous?: NationalFeed, cached?: Record<string, NationalAverage>, options?: {
  now?: Date
  fetchSnapshot?: typeof fetch
  onProgress?: (progress: { done: number; total: number; date: string | null }) => void
}): Promise<{ feed: NationalFeed; snapshots: Record<string, NationalAverage> }>
