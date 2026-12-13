import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { emptyFeed, madridParts, shouldRunScheduled, synchronizeFeed } from './costco-feed.js'
import { createJsonPayloadCache, writeJsonAtomic } from './shared.js'

const seedPath = fileURLToPath(new URL('../data/costco-prices.json', import.meta.url))
export const feedPath = process.env.DATA_DIR ? resolve(process.env.DATA_DIR, 'costco-prices.json') : seedPath
let syncing = null

const payloadCache = createJsonPayloadCache({
  filePath: feedPath,
  seedPath,
  fallback: emptyFeed,
})

export async function readFeedPayload() {
  return payloadCache.get()
}

export async function readFeed() {
  return (await payloadCache.get()).data
}

async function saveFeed(feed) {
  await writeJsonAtomic(feedPath, feed)
  await payloadCache.set(feed)
}

export function syncLocalFeed(options = {}) {
  if (syncing) return syncing
  syncing = (async () => {
    const previous = await readFeed()
    const lastScheduledDate = options.scheduled ? madridParts().date : previous.lastScheduledDate
    try {
      const feed = await synchronizeFeed(previous, options)
      feed.lastScheduledDate = lastScheduledDate
      await saveFeed(feed)
      return feed
    } catch (error) {
      await saveFeed({ ...previous, lastAttemptAt: new Date().toISOString(), lastScheduledDate, lastError: error.message })
      throw error
    }
  })().finally(() => { syncing = null })
  return syncing
}

export function startCostcoScheduler() {
  const timer = setInterval(async () => {
    try {
      if (shouldRunScheduled(await readFeed())) await syncLocalFeed({ scheduled: true })
    } catch (error) {
      console.error('Sincronización Costco:', error.message)
    }
  }, 60000)
  timer.unref()
  return () => clearInterval(timer)
}

export function costcoFeedPlugin() {
  const configure = (server) => {
    // Solo se lee el archivo por visitante; Telegram se consulta por el programador.
    server.middlewares.use('/api/costco-prices', async (request, response) => {
      const isHead = request.method === 'HEAD'
      if ((request.method !== 'GET' && !isHead) || request.url?.split('?')[0] !== '/') {
        response.statusCode = 405
        response.setHeader('Allow', 'GET, HEAD')
        response.end()
        return
      }
      try {
        const entry = await readFeedPayload()
        response.setHeader('Content-Type', 'application/json; charset=utf-8')
        response.setHeader('Cache-Control', 'public, max-age=60, must-revalidate')
        response.setHeader('ETag', entry.etag)
        if (request.headers['if-none-match'] === entry.etag) {
          response.statusCode = 304
          response.end()
          return
        }
        response.end(isHead ? undefined : entry.raw)
      } catch {
        response.statusCode = 503
        response.end(isHead ? undefined : JSON.stringify({ error: 'No se pudo leer el histórico Costco.' }))
      }
    })
    const stop = startCostcoScheduler()
    server.httpServer?.once('close', stop)
  }
  return { name: 'costco-feed', configureServer: configure, configurePreviewServer: configure }
}
