import { createPublicProxy } from './publicProxy.js'

const password = process.env['OFS_DEMO_PASSWORD']
if (!password || password.length < 12) {
  console.error('[proxy] Set OFS_DEMO_PASSWORD to at least 12 characters before sharing the demo.')
  process.exit(1)
}
const targetPort = Number(process.env['OFS_PORT']) || 3456
const port = Number(process.env['OFS_PROXY_PORT']) || 3457
const server = createPublicProxy({ password, targetPort })
// Loopback only: the tunnel client runs on this machine and dials in locally.
server.listen(port, '127.0.0.1', () => {
  console.log(`[proxy] password gate on http://127.0.0.1:${port} -> http://127.0.0.1:${targetPort}`)
})
