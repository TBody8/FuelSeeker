export interface CostcoRecord {
  stationId: string
  messageId: number
  publishedAt: string
  sourceUrl: string
  priceGasoline95: number
  priceDieselA: number
}
export interface CostcoFeed {
  schemaVersion: number
  channel: string
  checkedAt: string | null
  lastAttemptAt: string | null
  lastScheduledDate: string | null
  lastError: string | null
  historyComplete: boolean
  records: CostcoRecord[]
  rejected: { messageId: number; reason: string }[]
}
export const CHANNEL: string
export const FEED_KEY: string
export function emptyFeed(): CostcoFeed
export function madridParts(date?: Date): { date: string; hour: number; minute: number }
export function madridTimestamp(day: number, month: number, year: number, hour: number, minute: number): string
export function shouldRunScheduled(feed: CostcoFeed, now?: Date): boolean
export function parseTelegramPage(html: string): { records: CostcoRecord[]; rejected: CostcoFeed['rejected']; ids: number[]; before: number | null }
export function synchronizeFeed(previous?: CostcoFeed, options?: {
  backfill?: boolean; maxPages?: number; pageDelayMs?: number
  fetchPage?: typeof fetch
  onPage?: (progress: { page: number; records: number; before: number | null }) => void | Promise<void>
}): Promise<CostcoFeed>
