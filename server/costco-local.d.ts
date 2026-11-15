import type { Plugin } from 'vite'
import type { CostcoFeed } from './costco-feed.js'
export const feedPath: string
export function readFeed(): Promise<CostcoFeed>
export function syncLocalFeed(options?: { backfill?: boolean; scheduled?: boolean; onPage?: (progress: { page: number; records: number; before: number | null }) => void }): Promise<CostcoFeed>
export function costcoFeedPlugin(): Plugin
export function startCostcoScheduler(): () => void
