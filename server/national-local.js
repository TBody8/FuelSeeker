import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { emptyNationalFeed, shouldRunNational, synchronizeNational } from './national-feed.js'
import { createJsonPayloadCache, madridParts, readJsonSafe, writeJsonAtomic } from './shared.js'

const seedPath = fileURLToPath(new URL('../data/national-averages.json', import.meta.url))
export const nationalPath = process.env.DATA_DIR ? resolve(process.env.DATA_DIR, 'national-averages.json') : seedPath
const cachePath = resolve(dirname(nationalPath), 'national-snapshots.json')
let syncing = null

const payloadCache = createJsonPayloadCache({
  filePath: nationalPath,
  seedPath,
  fallback: emptyNationalFeed,
})

export async function readNationalPayload() {
  return payloadCache.get()
}

export async function readNationalFeed() {
  return (await payloadCache.get()).data
}

async function saveJson(path, data) {
  await writeJsonAtomic(path, data)
  if (path === nationalPath) await payloadCache.set(data)
}

export function syncLocalNational(options = {}) {
  if (syncing) return syncing
  syncing = (async () => {
    const previous = await readNationalFeed()
    const snapshots = await readJsonSafe(cachePath, {})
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
      const isHead = request.method === 'HEAD'
      if ((request.method !== 'GET' && !isHead) || request.url?.split('?')[0] !== '/') {
        response.statusCode = 405
        response.setHeader('Allow', 'GET, HEAD')
        response.end()
        return
      }
      try {
        const entry = await readNationalPayload()
        const status = entry.data.periods?.['1y']?.length ? 200 : 503
        response.setHeader('Content-Type', 'application/json; charset=utf-8')
        response.setHeader('Cache-Control', 'public, max-age=60, must-revalidate')
        response.setHeader('ETag', entry.etag)
        if (status === 200 && request.headers['if-none-match'] === entry.etag) {
          response.statusCode = 304
          response.end()
          return
        }
        response.statusCode = status
        response.end(isHead ? undefined : entry.raw)
      } catch {
        response.statusCode = 503
        response.end(isHead ? undefined : JSON.stringify({ error: 'No se pudo leer la serie nacional precalculada.' }))
      }
    })
    const stop = startNationalScheduler()
    server.httpServer?.once('close', stop)
  }
  return { name: 'national-feed', configureServer: configure, configurePreviewServer: configure }
}
