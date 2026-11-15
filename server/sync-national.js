import { syncLocalNational, nationalPath } from './national-local.js'

try {
  const feed = await syncLocalNational({
    onProgress: ({ done, total, date }) => console.log(`${done}/${total}${date ? ` · ${date}` : ' · fechas ya guardadas'}`),
  })
  console.log(JSON.stringify({
    file: nationalPath, updatedAt: feed.updatedAt, missingDates: feed.missingDates,
    samples: { '1y': feed.periods['1y'].length, '5y': feed.periods['5y'].length },
    latest: feed.periods['1y'][0], bytes: Buffer.byteLength(JSON.stringify(feed)),
  }, null, 2))
  if (feed.lastError) process.exitCode = 1
} catch (error) { console.error(error.message); process.exitCode = 1 }
