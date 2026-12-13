import { madridParts } from './shared.js'

export { madridParts }
export const CHANNEL = 'costco_gasolineras'
export const FEED_KEY = 'costco-prices-v1'
const CHANNEL_URL = `https://t.me/s/${CHANNEL}`
const LOCATIONS = new Map([
  ['SESTAO', '15158'],
  ['GETAFE', '13253'],
  ['ROZAS DE MADRID (LAS)', '15062'],
  ['MALAGA', '16542'],
  ['SEVILLA', '14117'],
  ['ZARAGOZA', '16078'],
])

function normalize(text) {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toUpperCase()
}

function plainText(html) {
  return html.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '')
    .replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
}

const madridOffsetFormatter = new Intl.DateTimeFormat('en', {
  timeZone: 'Europe/Madrid',
  timeZoneName: 'shortOffset',
})

function madridOffsetHours(date) {
  const zone = madridOffsetFormatter
    .formatToParts(date)
    .find((p) => p.type === 'timeZoneName')?.value
  const offset = Number(zone?.match(/GMT\+(\d+)/)?.[1])
  if (!offset) throw new Error('No se pudo determinar el horario de Madrid.')
  return offset
}

export function madridTimestamp(day, month, year, hour, minute) {
  const utc = Date.UTC(year, month - 1, day, hour, minute)
  const check = new Date(utc)
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 ||
      check.getUTCDate() !== day || hour > 23 || minute > 59) throw new Error('Fecha inválida en Telegram.')
  // Resolución en 2 pasadas para calcular el offset exacto en días de cambio de hora (DST).
  const firstOffset = madridOffsetHours(check)
  const refinedOffset = madridOffsetHours(new Date(utc - firstOffset * 3600000))
  return new Date(utc - refinedOffset * 3600000).toISOString()
}

export function parseTelegramPage(html) {
  const records = []
  const rejected = []
  const ids = []
  const messages = html.matchAll(/data-post="costco_gasolineras\/(\d+)"([\s\S]*?)(?=data-post="costco_gasolineras\/|$)/g)
  for (const [, id, body] of messages) {
    ids.push(Number(id))
    const textHtml = body.match(/<div class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/)?.[1]
    if (!textHtml) continue
    const text = plainText(textHtml)
    const heading = normalize(text)
    if (!heading.includes('PRECIOS COMBUSTIBLE SOCIOS') && !heading.includes('PRECIOS GASOLINA COSTCO')) continue
    if (!/\bDiesel\b/i.test(text)) continue
    try {
      const dateMatch = text.match(/Actualizaci[oó]n:\s*(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}):(\d{2})/i)
      let publishedAt
      if (dateMatch) {
        publishedAt = madridTimestamp(...dateMatch.slice(1).map(Number))
      } else {
        const legacy = text.match(/Precios Gasolina COSTCO[^\d\n]*(\d{2})\/(\d{2})\/(\d{4})(?:\s*\((\d{2}):(\d{2})h?\))?/i)
        const messageTime = body.match(/<time datetime="([^"]+)"/)?.[1]
        if (!legacy || !messageTime || !Number.isFinite(Date.parse(messageTime))) throw new Error('Falta la fecha de actualización.')
        if (legacy[4]) {
          publishedAt = madridTimestamp(...legacy.slice(1).map(Number))
        } else {
          publishedAt = new Date(messageTime).toISOString()
          const expected = `${legacy[3]}-${legacy[2]}-${legacy[1]}`
          if (madridParts(new Date(publishedAt)).date !== expected) throw new Error('La fecha del texto no coincide con la publicación.')
        }
      }
      let stationId = null
      const prices = new Map()
      for (const line of text.split('\n')) {
        const trimmed = line.trim()
        if (!trimmed) continue
        const location = normalize(trimmed.split(/[·,]/)[0])
        if (LOCATIONS.has(location)) {
          stationId = LOCATIONS.get(location)
          prices.set(stationId, {})
          continue
        }
        // Si aparece un encabezado de otra estación no mapeada (p. ej. "VALENCIA · Valencia"),
        // limpiar stationId para evitar sobrescribir silenciosamente la estación anterior.
        if (
          !/\b(Diesel|Gas95|Gas98)\b/i.test(trimmed) &&
          !/^(PRECIOS|ACTUALIZACI[OÓ]N)/i.test(location) &&
          /[·,]/.test(trimmed) &&
          /^[A-ZÑÇ\s()]{3,}$/.test(location)
        ) {
          stationId = null
          continue
        }
        if (!stationId) continue
        const match = trimmed.match(/\b(Diesel|Gas95)\b[^·:]*[·:]\s*(\d+[.,]\d{1,3})(?![\d.,])/i)
        if (!match) continue
        const value = Number(match[2].replace(',', '.'))
        if (value < 0.5 || value > 5) throw new Error('Precio fuera de rango.')
        prices.get(stationId)[match[1].toLowerCase() === 'diesel' ? 'priceDieselA' : 'priceGasoline95'] = value
      }
      if (prices.size === 0) throw new Error('No se reconocen las estaciones.')
      const batch = []
      for (const [station, price] of prices) {
        if (!Number.isFinite(price.priceGasoline95) || !Number.isFinite(price.priceDieselA)) {
          throw new Error(`Precios incompletos para la estación ${station}.`)
        }
        batch.push({
          stationId: station, messageId: Number(id), publishedAt,
          sourceUrl: `https://t.me/${CHANNEL}/${id}`, ...price,
        })
      }
      records.push(...batch)
    } catch (error) {
      rejected.push({ messageId: Number(id), reason: String(error.message) })
    }
  }
  const before = html.match(/href="[^"]*\?before=(\d+)"[^>]*class="tme_messages_more/)?.[1]
  return { records, rejected, ids, before: before ? Number(before) : null }
}

export function emptyFeed() {
  return {
    schemaVersion: 1, channel: CHANNEL, checkedAt: null, lastAttemptAt: null,
    lastScheduledDate: null, lastError: null, historyComplete: false, records: [], rejected: [],
  }
}

export async function synchronizeFeed(previous = emptyFeed(), options = {}) {
  const { backfill = false, maxPages = 200, fetchPage = fetch, onPage, pageDelayMs = 750 } = options
  const merged = new Map(previous.records.map((r) => [`${r.messageId}:${r.stationId}`, r]))
  const knownIds = new Set(previous.records.map((r) => r.messageId))
  const rejected = new Map((previous.rejected || []).map((r) => [r.messageId, r]))
  let before = null
  let complete = previous.historyComplete
  let pages = 0
  const seenCursors = new Set()
  let reachedKnown = false
  for (; pages < maxPages;) {
    const url = before ? `${CHANNEL_URL}?before=${before}` : CHANNEL_URL
    const response = await fetchPage(url, { signal: AbortSignal.timeout(30000), headers: { Accept: 'text/html' } })
    if (!response.ok) throw new Error(`Telegram respondió ${response.status}. Se conservan los precios anteriores.`)
    const parsed = parseTelegramPage(await response.text())
    if (pages === 0 && parsed.records.length === 0) throw new Error('Telegram no devolvió publicaciones de precios válidas.')
    for (const record of parsed.records) {
      merged.set(`${record.messageId}:${record.stationId}`, record)
      rejected.delete(record.messageId)
    }
    for (const error of parsed.rejected) rejected.set(error.messageId, error)
    pages += 1
    await onPage?.({ page: pages, records: merged.size, before: parsed.before })
    reachedKnown = parsed.records.some((r) => knownIds.has(r.messageId))
    if (!parsed.before || parsed.ids.length === 0) {
      complete = true
      break
    }
    if (!backfill && reachedKnown) break
    if (seenCursors.has(parsed.before)) throw new Error('Telegram repitió la página de histórico.')
    seenCursors.add(parsed.before)
    before = parsed.before
    if (pageDelayMs > 0) await new Promise((resolve) => setTimeout(resolve, pageDelayMs))
  }
  if (pages === maxPages && !complete && (backfill || !reachedKnown)) {
    throw new Error(`Se alcanzó el límite de ${maxPages} páginas sin completar la importación.`)
  }
  return {
    ...previous, checkedAt: new Date().toISOString(), lastAttemptAt: new Date().toISOString(),
    lastError: null, historyComplete: complete, rejected: [...rejected.values()],
    records: [...merged.values()].sort((a, b) =>
      a.publishedAt.localeCompare(b.publishedAt) || a.messageId - b.messageId || a.stationId.localeCompare(b.stationId)),
  }
}

export function shouldRunScheduled(feed, now = new Date()) {
  const local = madridParts(now)
  return local.hour === 23 && feed.lastScheduledDate !== local.date
}
