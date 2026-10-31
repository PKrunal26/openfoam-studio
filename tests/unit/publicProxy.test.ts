import { afterEach, describe, expect, it } from 'vitest'
import http from 'node:http'
import { createPublicProxy } from '../../demo/publicProxy.js'

const PASSWORD = 'demo-password'

interface Upstream { port: number; seen: http.IncomingHttpHeaders[]; close: () => Promise<void> }

/** Stands in for the hardened app server so proxy behaviour is tested without Docker or projects. */
async function startUpstream(handler?: (req: http.IncomingMessage, res: http.ServerResponse) => void): Promise<Upstream> {
  const seen: http.IncomingHttpHeaders[] = []
  const server = http.createServer((req, res) => {
    seen.push(req.headers)
    if (handler) { handler(req, res); return }
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ ok: true, url: req.url, method: req.method }))
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Could not reserve an upstream port')
  return { port: address.port, seen, close: () => new Promise<void>(resolve => { server.closeAllConnections(); server.close(() => resolve()) }) }
}

async function startProxy(targetPort: number): Promise<{ baseURL: string; close: () => Promise<void> }> {
  const proxy = createPublicProxy({ password: PASSWORD, targetPort })
  await new Promise<void>(resolve => proxy.listen(0, '127.0.0.1', resolve))
  const address = proxy.address()
  if (!address || typeof address === 'string') throw new Error('Could not reserve a proxy port')
  return { baseURL: `http://127.0.0.1:${address.port}`, close: () => new Promise<void>(resolve => { proxy.closeAllConnections(); proxy.close(() => resolve()) }) }
}

const basic = (password: string) => `Basic ${Buffer.from(`demo:${password}`).toString('base64')}`

/** Browsers refuse to let fetch set Origin, so the forwarding rules are checked over a raw socket. */
function rawRequest(baseURL: string, options: { method?: string; path: string; headers: Record<string, string>; body?: string }) {
  const target = new URL(options.path, baseURL)
  return new Promise<{ status: number; body: string }>((resolve, reject) => {
    const request = http.request({
      host: target.hostname, port: Number(target.port), method: options.method ?? 'GET', path: target.pathname, headers: options.headers,
    }, response => {
      let body = ''
      response.setEncoding('utf8')
      response.on('data', chunk => { body += chunk })
      response.on('end', () => resolve({ status: response.statusCode ?? 0, body }))
    })
    request.on('error', reject)
    if (options.body) request.write(options.body)
    request.end()
  })
}

describe('public demo proxy', () => {
  const cleanup: Array<() => Promise<void>> = []
  afterEach(async () => { for (const close of cleanup.splice(0)) await close() })

  async function harness(handler?: (req: http.IncomingMessage, res: http.ServerResponse) => void) {
    const upstream = await startUpstream(handler)
    cleanup.push(upstream.close)
    const proxy = await startProxy(upstream.port)
    cleanup.push(proxy.close)
    return { upstream, proxy }
  }

  it('demands a password before reaching the application', async () => {
    const { upstream, proxy } = await harness()
    const response = await fetch(new URL('/api/projects', proxy.baseURL))
    expect(response.status).toBe(401)
    expect(response.headers.get('www-authenticate')).toMatch(/^Basic realm=/)
    expect(upstream.seen).toHaveLength(0)
  })

  it('rejects a wrong password, including one of a different length', async () => {
    const { upstream, proxy } = await harness()
    for (const wrong of ['nope', '', 'demo-password-with-extra', 'demo-passwor']) {
      const response = await fetch(new URL('/api/projects', proxy.baseURL), { headers: { authorization: basic(wrong) } })
      expect(response.status).toBe(401)
    }
    expect(upstream.seen).toHaveLength(0)
  })

  it('presents the request to the app as a loopback request without a foreign origin', async () => {
    const { upstream, proxy } = await harness()
    const body = JSON.stringify({ name: 'demo' })
    const response = await rawRequest(proxy.baseURL, {
      method: 'POST',
      path: '/api/projects',
      headers: {
        authorization: basic(PASSWORD), 'content-type': 'application/json', origin: 'https://ofs.pkrunal.com',
        host: 'ofs.pkrunal.com', 'content-length': String(Buffer.byteLength(body)),
      },
      body,
    })
    expect(response.status).toBe(200)
    expect(JSON.parse(response.body)).toMatchObject({ ok: true, url: '/api/projects', method: 'POST' })
    const [headers] = upstream.seen
    expect(headers.host).toBe(`127.0.0.1:${upstream.port}`)
    expect(headers.origin).toBeUndefined()
    expect(headers.authorization).toBeUndefined()
  })

  it('streams server-sent events through without buffering them to completion', async () => {
    const { proxy } = await harness((req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' })
      res.write('data: first\n\n')
      setTimeout(() => { res.write('data: second\n\n'); res.end() }, 300)
    })
    const response = await fetch(new URL('/api/projects/x/run', proxy.baseURL), { headers: { authorization: basic(PASSWORD) } })
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('text/event-stream')
    const reader = response.body!.getReader()
    const started = Date.now()
    const first = new TextDecoder().decode((await reader.read()).value)
    expect(first).toContain('data: first')
    expect(Date.now() - started).toBeLessThan(250)
    await reader.cancel()
  })
})
