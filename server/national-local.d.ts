import type { Plugin } from 'vite'
import type { NationalFeed } from './national-feed.js'
export const nationalPath: string
export function readNationalFeed(): Promise<NationalFeed>
export function syncLocalNational(options?: {
  scheduled?: boolean
  onProgress?: (progress: { done: number; total: number; date: string | null }) => void
}): Promise<NationalFeed>
export function startNationalScheduler(): () => void
export function nationalFeedPlugin(): Plugin
