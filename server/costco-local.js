import { readFile, writeFile, mkdir, rename } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { emptyFeed, madridParts, shouldRunScheduled, synchronizeFeed } from './costco-feed.js'

const seedPath = fileURLToPath(new URL('../data/costco-prices.json', import.meta.url))
export const feedPath = process.env.DATA_DIR ? resolve(process.env.DATA_DIR, 'costco-prices.json') : seedPath
let syncing = null

export async function readFeed() {
  try {
    return JSON.parse(await readFile(feedPath, 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') {
      if (feedPath !== seedPath) {
        try { return JSON.parse(await readFile(seedPath, 'utf8')) } catch (seedError) {
          if (seedError.code !== 'ENOENT') throw seedError
        }
      }
      return emptyFeed()
    }
    throw error
  }
}

async function saveFeed(feed) {
  await mkdir(dirname(feedPath), { recursive: true })
  await writeFile(`${feedPath}.tmp`, `${JSON.stringify(feed)}\n`)
  await rename(`${feedPath}.tmp`, feedPath)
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
      if (request.method !== 'GET' || request.url?.split('?')[0] !== '/') {
        response.statusCode = 405
        response.end()
        return
      }
      try {
        const feed = await readFeed()
        response.setHeader('Content-Type', 'application/json; charset=utf-8')
        response.setHeader('Cache-Control', 'no-store')
        response.end(JSON.stringify(feed))
      } catch {
        response.statusCode = 503
        response.end(JSON.stringify({ error: 'No se pudo leer el histórico Costco.' }))
      }
    })
    const stop = startCostcoScheduler()
    server.httpServer?.once('close', stop)
  }
  return { name: 'costco-feed', configureServer: configure, configurePreviewServer: configure }
}
