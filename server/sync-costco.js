import { syncLocalFeed, feedPath } from './costco-local.js'

try {
  const feed = await syncLocalFeed({
    backfill: process.argv.includes('--backfill'),
    onPage: ({ page, records }) => console.log(`Página ${page}: ${records} precios de estaciones importados.`),
  })
  const latest = new Map()
  for (const record of feed.records) latest.set(record.stationId, record)
  console.log(JSON.stringify({
    file: feedPath, checkedAt: feed.checkedAt, historyComplete: feed.historyComplete,
    records: feed.records.length, rejected: feed.rejected,
    first: feed.records[0]?.publishedAt, latest: [...latest.values()],
  }, null, 2))
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
