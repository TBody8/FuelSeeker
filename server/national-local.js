import { readFile, writeFile, mkdir, rename } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { emptyNationalFeed, shouldRunNational, synchronizeNational } from './national-feed.js'
import { madridParts } from './costco-feed.js'

const seedPath = fileURLToPath(new URL('../data/national-averages.json', import.meta.url))
export const nationalPath = process.env.DATA_DIR ? resolve(process.env.DATA_DIR, 'national-averages.json') : seedPath
const cachePath = resolve(dirname(nationalPath), 'national-snapshots.json')
let syncing = null

async function readJson(path, fallback) {
  try { return JSON.parse(await readFile(path, 'utf8')) } catch (error) {
    if (error.code === 'ENOENT') return fallback
    throw error
  }
}

export async function readNationalFeed() {
  return readJson(nationalPath, nationalPath !== seedPath ? await readJson(seedPath, emptyNationalFeed()) : emptyNationalFeed())
}

async function saveJson(path, data) {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(`${path}.tmp`, `${JSON.stringify(data)}\n`)
  await rename(`${path}.tmp`, path)
}

export function syncLocalNational(options = {}) {
  if (syncing) return syncing
  syncing = (async () => {
    const previous = await readNationalFeed()
    const snapshots = await readJson(cachePath, {})
    const now = new Date()
    const lastScheduledDate = options.scheduled ? madridParts(now).date : previous.lastScheduledDate
    try {
      const result = await synchronizeNational(previous, snapshots, { ...options, now })
      result.feed.lastScheduledDate = lastScheduledDate
      await saveJson(cachePath, result.snapshots)
      await saveJson(nationalPath, result.feed)
      return result.feed
    } catch (error) {
      await saveJson(nationalPath, {
        ...previous, lastScheduledDate, lastAttemptAt: now.toISOString(), lastError: error.message,
      })
      throw error
    }
  })().finally(() => { syncing = null })
  return syncing
}

export function startNationalScheduler() {
  const timer = setInterval(async () => {
    try {
      if (shouldRunNational(await readNationalFeed())) await syncLocalNational({ scheduled: true })
    } catch (error) { console.error('Sincronización nacional:', error.message) }
  }, 60000)
  timer.unref()
  return () => clearInterval(timer)
}

export function nationalFeedPlugin() {
  const configure = (server) => {
    server.middlewares.use('/api/national-averages', async (request, response) => {
      if (request.method !== 'GET' || request.url?.split('?')[0] !== '/') {
        response.statusCode = 405
        response.end()
        return
      }
      try {
        const feed = await readNationalFeed()
        response.setHeader('Content-Type', 'application/json; charset=utf-8')
        response.setHeader('Cache-Control', 'no-store')
        response.end(JSON.stringify(feed))
      } catch {
        response.statusCode = 503
        response.end(JSON.stringify({ error: 'No se pudo leer la serie nacional precalculada.' }))
      }
    })
    const stop = startNationalScheduler()
    server.httpServer?.once('close', stop)
  }
  return { name: 'national-feed', configureServer: configure, configurePreviewServer: configure }
}
