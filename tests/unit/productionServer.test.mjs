import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createAppServer } from '../../server/app.js'

test('Servidor Dokploy: sirve la SPA, JSON nacional comprimido y endpoints protegidos sin consultar fuentes', async () => {
  const server = createAppServer()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const base = `http://127.0.0.1:${server.address().port}`
  const originalFetch = globalThis.fetch
  let upstreamRequests = 0
  globalThis.fetch = async (url, options) => {
    if (String(url).startsWith(base)) return originalFetch(url, options)
    upstreamRequests++
    throw new Error('Esta prueba no debe consultar las fuentes externas.')
  }
  try {
    const national = await fetch(`${base}/api/national-averages`, { headers: { 'Accept-Encoding': 'gzip' } })
    assert.equal(national.status, 200)
    assert.equal(national.headers.get('Content-Encoding'), 'gzip')
    const body = await national.json()
    assert.equal(body.source, 'MITECO')
    assert.equal(body.periods['1y'].length, 13)
    assert.equal(body.periods['5y'].length, 21)
    assert.ok(Number(national.headers.get('content-length')) < 3000)
    const head = await fetch(`${base}/api/national-averages`, { method: 'HEAD' })
    assert.equal(head.status, 200)
    assert.equal(await head.text(), '')
    assert.equal((await fetch(`${base}/api/health`)).status, 200)
    assert.match(await (await fetch(base)).text(), /<html lang="es">/)
    assert.equal((await fetch(`${base}/api/EstacionesTerrestres/`)).status, 404)
    assert.equal((await fetch(`${base}/server/costco-feed.js`)).status, 404)
    assert.equal((await fetch(`${base}/..%2Fpackage.json`)).status, 403)
    assert.equal((await fetch(`${base}/api/national-averages`, { method: 'POST' })).status, 405)
    assert.equal(upstreamRequests, 0)
  } finally {
    globalThis.fetch = originalFetch
    await new Promise((resolve) => server.close(resolve))
  }
})
