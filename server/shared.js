import { createHash } from 'node:crypto'
import { mkdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { gzipSync } from 'node:zlib'

export const MITECO_BASE = 'https://sedeaplicaciones.minetur.gob.es/ServiciosRESTCarburantes/PreciosCarburantes'

export const MITECO_PATH_RE =
  /^\/api\/(?:Listados\/(?:Provincias|MunicipiosPorProvincia\/\d+)|EstacionesTerrestres\/Filtro(?:Provincia|Municipio)\/\d+|EstacionesTerrestresHist\/FiltroProvincia\/\d{2}-\d{2}-\d{4}\/\d+)\/?$/i

const madridPartsFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Madrid',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

export function madridParts(date = new Date()) {
  const parts = Object.fromEntries(
    madridPartsFormatter.formatToParts(date).map((p) => [p.type, p.value]),
  )
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    hour: Number(parts.hour),
    minute: Number(parts.minute),
  }
}

export async function writeJsonAtomic(filePath, data) {
  await mkdir(dirname(filePath), { recursive: true })
  const unique = `${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}`
  const tmpPath = `${filePath}.${unique}.tmp`
  try {
    await writeFile(tmpPath, `${JSON.stringify(data)}\n`)
    await rename(tmpPath, filePath)
  } catch (error) {
    await unlink(tmpPath).catch(() => {})
    throw error
  }
}

export async function readJsonSafe(filePath, fallback, seedPath = null) {
  try {
    return JSON.parse(await readFile(filePath, 'utf8'))
  } catch (error) {
    if (error?.code !== 'ENOENT') {
      console.error(`Error leyendo JSON ${filePath}:`, error?.message || error)
    }
    if (seedPath && seedPath !== filePath) {
      try {
        return JSON.parse(await readFile(seedPath, 'utf8'))
      } catch (seedError) {
        if (seedError?.code !== 'ENOENT') {
          console.error(`Error leyendo semilla JSON ${seedPath}:`, seedError?.message || seedError)
        }
      }
    }
    return typeof fallback === 'function' ? fallback() : fallback
  }
}

/**
 * Caché en memoria para feeds JSON que cambian como mucho una vez al día.
 * Pre-serializa el Buffer plano, el Buffer gzip y un ETag débil para evitar
 * readFile + JSON.parse + JSON.stringify + gzipSync en cada petición HTTP.
 */
export function createJsonPayloadCache({ filePath, seedPath = null, fallback }) {
  let cached = null

  function buildEntry(data, mtimeMs) {
    const raw = Buffer.from(JSON.stringify(data))
    const gzip = raw.length > 512 ? gzipSync(raw) : null
    const hash = createHash('sha1').update(raw).digest('base64url').slice(0, 16)
    return { data, raw, gzip, etag: `W/"${hash}"`, mtimeMs }
  }

  async function resolveMtime() {
    for (const candidate of seedPath && seedPath !== filePath ? [filePath, seedPath] : [filePath]) {
      try {
        const info = await stat(candidate)
        return `${candidate}:${info.mtimeMs}:${info.size}`
      } catch (error) {
        if (error?.code !== 'ENOENT') throw error
      }
    }
    return null
  }

  return {
    async get() {
      const mtimeMs = await resolveMtime()
      if (cached && cached.mtimeMs === mtimeMs) return cached
      const data = await readJsonSafe(filePath, fallback, seedPath)
      cached = buildEntry(data, mtimeMs)
      return cached
    },
    set(data) {
      cached = buildEntry(data, null)
      // Refrescar firma de disco en el siguiente acceso si cambió por proceso externo
      return resolveMtime()
        .then((mtimeMs) => {
          if (cached?.data === data) cached.mtimeMs = mtimeMs
        })
        .catch(() => {})
    },
    invalidate() {
      cached = null
    },
  }
}
