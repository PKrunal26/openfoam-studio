import http from 'node:http'
import { createHash, timingSafeEqual } from 'node:crypto'

export interface PublicProxyOptions {
  /** Shared secret a viewer must supply before any request reaches the application. */
  password: string
  targetPort: number
  targetHost?: string
  realm?: string
}

/** Headers that describe the public hop and would fail the application's loopback checks. */
const STRIPPED_HEADERS = ['authorization', 'origin', 'referer', 'cf-connecting-ip', 'cf-ray', 'cf-ipcountry',
  'x-forwarded-for', 'x-forwarded-proto', 'x-forwarded-host', 'cdn-loop']

const digest = (value: string) => createHash('sha256').update(value).digest()

function suppliedPassword(header: string | undefined): string | undefined {
  if (!header?.startsWith('Basic ')) return undefined
  const decoded = Buffer.from(header.slice('Basic '.length), 'base64').toString('utf8')
  const separator = decoded.indexOf(':')
  return separator === -1 ? undefined : decoded.slice(separator + 1)
}

/**
 * Password gate for sharing a local demo over a tunnel. The application keeps its own
 * loopback guards: requests are rewritten to look like same-machine traffic, never widened.
 */
export function createPublicProxy(options: PublicProxyOptions): http.Server {
  const targetHost = options.targetHost ?? '127.0.0.1'
  const expected = digest(options.password)
  const realm = options.realm ?? 'OpenFOAM Studio demo'

  return http.createServer((req, res) => {
    const offered = suppliedPassword(typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined)
    if (offered === undefined || !timingSafeEqual(digest(offered), expected)) {
      res.writeHead(401, {
        'WWW-Authenticate': `Basic realm="${realm}", charset="UTF-8"`,
        'Content-Type': 'text/plain; charset=utf-8',
        'X-Robots-Tag': 'noindex, nofollow',
      })
      res.end('This demo requires the password shared with you.\n')
      return
    }

    const headers: http.OutgoingHttpHeaders = { ...req.headers }
    for (const name of STRIPPED_HEADERS) delete headers[name]
    headers.host = `${targetHost}:${options.targetPort}`

    const upstream = http.request({ host: targetHost, port: options.targetPort, method: req.method, path: req.url, headers }, response => {
      res.writeHead(response.statusCode ?? 502, { ...response.headers, 'X-Robots-Tag': 'noindex, nofollow' })
      // Piped without aggregation so run and generate event streams reach the browser live.
      response.pipe(res)
    })
    upstream.on('error', () => {
      if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end('The OpenFOAM Studio server is not reachable.\n')
    })
    req.on('aborted', () => upstream.destroy())
    req.pipe(upstream)
  })
}
