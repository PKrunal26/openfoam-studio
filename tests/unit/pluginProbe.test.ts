import { afterEach, describe, expect, it } from 'vitest'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import fs from 'node:fs'
import os from 'node:os'

// The throwaway Claude Code plugin that checks which visual outputs each
// surface shows. Its MCP server is plain Node with no dependencies.
const here = path.dirname(fileURLToPath(import.meta.url))
const pluginRoot = path.join(here, '..', '..', 'spikes', 'claude-plugin-probe', 'ofs-probe')
const serverPath = path.join(pluginRoot, 'server', 'server.mjs')

type Message = { id?: number; method?: string; params?: Record<string, unknown>; result?: Record<string, unknown>; error?: unknown }

class Client {
  private buffer = ''
  private nextId = 1
  readonly received: Message[] = []
  private waiters: Array<() => void> = []
  constructor(readonly child: ChildProcessWithoutNullStreams) {
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      this.buffer += chunk
      let nl: number
      while ((nl = this.buffer.indexOf('\n')) >= 0) {
        const line = this.buffer.slice(0, nl).trim()
        this.buffer = this.buffer.slice(nl + 1)
        if (line) this.received.push(JSON.parse(line) as Message)
        this.waiters.splice(0).forEach((wake) => wake())
      }
    })
  }
  send(message: Record<string, unknown>) { this.child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`) }
  async waitFor(match: (m: Message) => boolean, timeoutMs = 5000): Promise<Message> {
    const deadline = Date.now() + timeoutMs
    for (;;) {
      const hit = this.received.find(match)
      if (hit) return hit
      if (Date.now() > deadline) throw new Error('timed out waiting for a message')
      await new Promise<void>((wake) => { this.waiters.push(wake); setTimeout(wake, 50) })
    }
  }
  async request(method: string, params: Record<string, unknown> = {}): Promise<Message> {
    const id = this.nextId++
    this.send({ id, method, params })
    return this.waitFor((m) => m.id === id && (m.result !== undefined || m.error !== undefined))
  }
}

let child: ChildProcessWithoutNullStreams | null = null
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ofs-probe-'))

async function start(capabilities: Record<string, unknown> = {}): Promise<Client> {
  child = spawn(process.execPath, [serverPath], { env: { ...process.env, OFS_PROBE_FAST: '1', CLAUDE_PLUGIN_DATA: dataDir } })
  const client = new Client(child)
  const init = await client.request('initialize', { protocolVersion: '2025-06-18', capabilities, clientInfo: { name: 'test', version: '0' } })
  expect(init.result?.serverInfo).toMatchObject({ name: 'ofs-probe' })
  client.send({ method: 'notifications/initialized' })
  return client
}

afterEach(() => { child?.kill(); child = null })

describe('ofs-probe MCP server', () => {
  it('lists the probe tools, the interactive one pointing at its UI resource', async () => {
    const client = await start()
    const list = await client.request('tools/list')
    const tools = (list.result?.tools ?? []) as Array<{ name: string; _meta?: { ui?: { resourceUri?: string } } }>
    expect(tools.map((t) => t.name).sort()).toEqual(['confirm_run', 'mesh_browser_page', 'mesh_image', 'mesh_view_app', 'slow_run'])
    expect(tools.find((t) => t.name === 'mesh_view_app')?._meta?.ui?.resourceUri).toBe('ui://ofs-probe/mesh-viewer.html')
  })

  it('returns the mesh as a PNG image', async () => {
    const client = await start()
    const res = await client.request('tools/call', { name: 'mesh_image', arguments: {} })
    const content = res.result?.content as Array<{ type: string; data?: string; mimeType?: string }>
    const image = content.find((c) => c.type === 'image')!
    expect(image.mimeType).toBe('image/png')
    expect(Buffer.from(image.data!, 'base64').subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  })

  it('serves the viewer as an MCP App resource', async () => {
    const client = await start()
    const res = await client.request('resources/read', { uri: 'ui://ofs-probe/mesh-viewer.html' })
    const contents = res.result?.contents as Array<{ mimeType: string; text: string }>
    expect(contents[0]!.mimeType).toBe('text/html;profile=mcp-app')
    expect(contents[0]!.text).toContain('<canvas')
  })

  it('writes the viewer as a page on disk for the Browser pane', async () => {
    const client = await start()
    const res = await client.request('tools/call', { name: 'mesh_browser_page', arguments: {} })
    const text = (res.result?.content as Array<{ text: string }>)[0]!.text
    const file = text.match(/(\/\S+\.html)/)![1]!
    expect(fs.readFileSync(file, 'utf8')).toContain('<canvas')
  })

  it('reports progress while a slow run works', async () => {
    const client = await start()
    const res = await client.request('tools/call', { name: 'slow_run', arguments: {}, _meta: { progressToken: 'p1' } })
    const progress = client.received.filter((m) => m.method === 'notifications/progress')
    expect(progress.length).toBeGreaterThanOrEqual(3)
    expect(progress.every((m) => m.params?.progressToken === 'p1')).toBe(true)
    expect(JSON.stringify(res.result)).toContain('finished')
  })

  it('asks the person through elicitation when the client can, and says so when it cannot', async () => {
    const withElicit = await start({ elicitation: {} })
    const call = withElicit.request('tools/call', { name: 'confirm_run', arguments: {} })
    const ask = await withElicit.waitFor((m) => m.method === 'elicitation/create')
    withElicit.send({ id: ask.id, result: { action: 'accept', content: { confirm: true } } })
    expect(JSON.stringify((await call).result)).toContain('accept')
    withElicit.child.kill()

    const without = await start()
    const res = await without.request('tools/call', { name: 'confirm_run', arguments: {} })
    expect(JSON.stringify(res.result)).toContain('no elicitation')
  })
})

describe('ofs-probe MCP server, major edge cases', () => {
  it('starts exactly as .mcp.json says from an installed copy whose path has spaces, with no data dir set', async () => {
    const installed = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ofs probe ')), 'Application Support', 'ofs-probe')
    fs.cpSync(pluginRoot, installed, { recursive: true })
    const config = JSON.parse(fs.readFileSync(path.join(installed, '.mcp.json'), 'utf8')) as { mcpServers: Record<string, { command: string; args: string[] }> }
    const server = config.mcpServers['ofs-probe']!
    expect(server.command).toBe('node')
    const args = server.args.map((a) => a.replaceAll('${CLAUDE_PLUGIN_ROOT}', installed))
    const env = { ...process.env, OFS_PROBE_FAST: '1' }
    delete env.CLAUDE_PLUGIN_DATA
    child = spawn(process.execPath, args, { env })
    const client = new Client(child)
    await client.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '0' } })
    const image = await client.request('tools/call', { name: 'mesh_image', arguments: {} })
    expect(JSON.stringify(image.result)).toContain('image/png')
    const page = await client.request('tools/call', { name: 'mesh_browser_page', arguments: {} })
    const file = JSON.stringify(page.result).match(/(\/[^"\\]+\.html)/)![1]!
    expect(fs.existsSync(file)).toBe(true)
  })

  it('survives a garbage line, an unknown method and an unknown tool, then keeps answering', async () => {
    const client = await start()
    client.child.stdin.write('this is not json\n')
    const unknownMethod = await client.request('no/such/method')
    expect(unknownMethod.error).toMatchObject({ code: -32601 })
    const unknownTool = await client.request('tools/call', { name: 'nope', arguments: {} })
    expect(unknownTool.error).toBeDefined()
    expect((await client.request('ping')).result).toEqual({})
  })

  it('reports a declined confirmation instead of failing the call', async () => {
    const client = await start({ elicitation: {} })
    const call = client.request('tools/call', { name: 'confirm_run', arguments: {} })
    const ask = await client.waitFor((m) => m.method === 'elicitation/create')
    client.send({ id: ask.id, result: { action: 'decline' } })
    const res = await call
    expect(res.error).toBeUndefined()
    expect(JSON.stringify(res.result)).toContain('decline')
  })

  it('keeps answering other requests while a slow run is in flight', async () => {
    child = spawn(process.execPath, [serverPath], { env: { ...process.env, CLAUDE_PLUGIN_DATA: dataDir } })
    const client = new Client(child)
    await client.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '0' } })
    const slow = client.request('tools/call', { name: 'slow_run', arguments: {}, _meta: { progressToken: 'p2' } })
    const t0 = Date.now()
    expect((await client.request('tools/list')).result?.tools).toBeDefined()
    expect(Date.now() - t0).toBeLessThan(1000)
    client.child.kill()
    void slow.catch(() => undefined)
  })

  it('exits when Claude Code closes its stdin, leaving no orphan process', async () => {
    const client = await start()
    const exited = new Promise<number | null>((resolve) => client.child.on('exit', (code) => resolve(code)))
    client.child.stdin.end()
    const code = await Promise.race([exited, new Promise<'alive'>((r) => setTimeout(() => r('alive'), 3000))])
    expect(code).not.toBe('alive')
  })
})
