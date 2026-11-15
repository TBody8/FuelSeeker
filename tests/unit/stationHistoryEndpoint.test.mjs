import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createAppServer } from '../../server/app.js'

test('HTTP históricos: enruta provincia/estación, progreso 202 y errores sin exponer snapshots', async () => {
  const calls = []
  const server = createAppServer({ historyStore: {
    get: async (province, station) => {
      calls.push([province, station])
      return { status: 202, body: { data: [], done: 3, total: 26, missingDates: [] } }
    },
  } })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const url = `http://127.0.0.1:${server.address().port}/api/station-history?province=28&station=9001`
  try {
    const response = await fetch(url)
    assert.equal(response.status, 202)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    assert.deepEqual(await response.json(), { data: [], done: 3, total: 26, missingDates: [] })
    assert.deepEqual(calls, [[28, '9001']])
    assert.equal((await fetch(url, { method: 'POST' })).status, 405)
    assert.equal((await fetch(url, { method: 'HEAD' })).status, 405)
    assert.equal(calls.length, 1)
  } finally { await new Promise((resolve) => server.close(resolve)) }
})
