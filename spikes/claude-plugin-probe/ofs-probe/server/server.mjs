#!/usr/bin/env node
// ofs-probe: a throwaway stdio MCP server that tries each way a Claude Code
// plugin can show CFD output, so we learn which surfaces show what.
// Newline-delimited JSON-RPC 2.0 on stdin/stdout; plain Node, no dependencies.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import readline from 'node:readline'
import { meshPng, viewerHtml } from './mesh.mjs'

const VIEWER_URI = 'ui://ofs-probe/mesh-viewer.html'
const APP_MIME = 'text/html;profile=mcp-app'
const FAST = process.env.OFS_PROBE_FAST === '1'
const dataDir = process.env.CLAUDE_PLUGIN_DATA || path.join(os.tmpdir(), 'ofs-probe')

let clientCapabilities = {}
let nextServerId = 1
const pending = new Map()

const send = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`)
const text = (t) => ({ content: [{ type: 'text', text: t }] })
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Ask the client something (server → client request) and wait for its answer. */
function ask(method, params) {
  const id = `s${nextServerId++}`
  send({ id, method, params })
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }))
}

const TOOLS = [
  {
    name: 'mesh_image',
    description: 'Probe: return a picture of a backward-facing-step mesh as a PNG image result.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'mesh_view_app',
    description: 'Probe: show an interactive 3D mesh viewer as an MCP App (the host renders the ui:// resource, if it supports MCP Apps).',
    inputSchema: { type: 'object', properties: {} },
    _meta: { ui: { resourceUri: VIEWER_URI }, 'ui/resourceUri': VIEWER_URI },
  },
  {
    name: 'mesh_browser_page',
    description: 'Probe: write the interactive 3D mesh viewer to an HTML file and return its path, to open in the desktop Browser pane.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'slow_run',
    description: 'Probe: pretend to run a solver for about 10 seconds, sending MCP progress notifications.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'confirm_run',
    description: 'Probe: ask the person to confirm a solver run through MCP elicitation.',
    inputSchema: { type: 'object', properties: {} },
  },
]

async function callTool(name, args, meta) {
  switch (name) {
    case 'mesh_image':
      return { content: [
        { type: 'image', data: meshPng().toString('base64'), mimeType: 'image/png' },
        { type: 'text', text: 'Backward-facing step, 280 cells. Inlet blue, outlet green, walls purple.' },
      ] }
    case 'mesh_view_app':
      return { content: [{ type: 'text', text: `Interactive viewer attached as ${VIEWER_URI}. If the host supports MCP Apps it renders below this tool call; otherwise nothing visual appears.` }],
        _meta: { ui: { resourceUri: VIEWER_URI } } }
    case 'mesh_browser_page': {
      fs.mkdirSync(dataDir, { recursive: true })
      const file = path.join(dataDir, 'mesh-viewer.html')
      fs.writeFileSync(file, viewerHtml())
      return text(`Viewer written to ${file}\nIn the desktop app, click that path to open it in the Browser pane. Elsewhere, open file://${file} in a browser.`)
    }
    case 'slow_run': {
      const token = meta?.progressToken
      const steps = 10
      for (let i = 1; i <= steps; i++) {
        await sleep(FAST ? 10 : 1000)
        if (token !== undefined) send({ method: 'notifications/progress', params: { progressToken: token, progress: i, total: steps, message: `Time = ${i * 0.1}s, Ux residual 1e-${i}` } })
      }
      return text(`Solver run finished after ${steps} steps.${token === undefined ? ' (The client sent no progress token, so no progress was reported.)' : ''}`)
    }
    case 'confirm_run': {
      if (!clientCapabilities.elicitation) return text('This client advertised no elicitation capability, so the probe could not ask.')
      const answer = await ask('elicitation/create', {
        message: 'Run the solver on the backward-facing step? (ofs-probe test, nothing actually runs)',
        requestedSchema: { type: 'object', properties: { confirm: { type: 'boolean', title: 'Run it', description: 'Start the run' } }, required: ['confirm'] },
      })
      return text(`Elicitation answer: action=${answer?.action}, content=${JSON.stringify(answer?.content ?? null)}`)
    }
    default:
      throw Object.assign(new Error(`Unknown tool ${name}`), { code: -32602 })
  }
}

async function handle(message) {
  const { id, method, params } = message
  if (method === undefined && id !== undefined) { // answer to a request of ours
    const waiter = pending.get(id)
    if (waiter) { pending.delete(id); message.error ? waiter.reject(message.error) : waiter.resolve(message.result) }
    return
  }
  if (id === undefined) return // notifications need no answer
  try {
    let result
    switch (method) {
      case 'initialize':
        clientCapabilities = params?.capabilities ?? {}
        result = {
          protocolVersion: params?.protocolVersion ?? '2025-06-18',
          capabilities: { tools: {}, resources: {} },
          serverInfo: { name: 'ofs-probe', version: '0.1.0' },
          instructions: 'ofs-probe only tests which visual outputs this Claude Code surface shows. Its tools do no real CFD.',
        }
        break
      case 'ping': result = {}; break
      case 'tools/list': result = { tools: TOOLS }; break
      case 'tools/call': result = await callTool(params?.name, params?.arguments ?? {}, params?._meta); break
      case 'resources/list':
        result = { resources: [{ uri: VIEWER_URI, name: 'Mesh viewer (MCP App)', mimeType: APP_MIME }] }
        break
      case 'resources/read':
        if (params?.uri !== VIEWER_URI) throw Object.assign(new Error(`Unknown resource ${params?.uri}`), { code: -32002 })
        result = { contents: [{ uri: VIEWER_URI, mimeType: APP_MIME, text: viewerHtml({ mcpApp: true }) }] }
        break
      default:
        send({ id, error: { code: -32601, message: `Method not found: ${method}` } })
        return
    }
    send({ id, result })
  } catch (err) {
    send({ id, error: { code: err.code ?? -32603, message: err.message ?? String(err) } })
  }
}

readline.createInterface({ input: process.stdin }).on('line', (line) => {
  if (!line.trim()) return
  let message
  try { message = JSON.parse(line) } catch { return }
  void handle(message)
})
