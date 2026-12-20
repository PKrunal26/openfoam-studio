/**
 * The Claude Code plugin end to end: start its MCP server the way Claude Code does (the command
 * and env from plugin.json, ${CLAUDE_PLUGIN_ROOT} filled in, options left unset), then create,
 * run and read back the cavity over MCP. Real backend and built-in engine; skipped when the
 * engine is not built (scripts/build-engine.sh). ~15 s.
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'child_process'
import fs from 'fs'
import os from 'os'
import path from 'path'
import readline from 'readline'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { stopBackend } from '../../core/headless/backend.js'

const ROOT = path.join(__dirname, '..', '..')
const PLUGIN = path.join(ROOT, 'plugins', 'openfoam-studio')
const ENGINE = path.join(ROOT, 'demo', 'engine', process.platform === 'win32' ? 'foam-engine.exe' : 'foam-engine')
const projects = fs.mkdtempSync(path.join(os.tmpdir(), 'ofs-plugin-e2e-'))

let server: ChildProcessWithoutNullStreams
let nextId = 1
const waiting = new Map<number, (message: any) => void>()

function call(method: string, params: Record<string, unknown> = {}): Promise<any> {
  const id = nextId++
  server.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
  return new Promise(resolve => waiting.set(id, resolve))
}
async function tool(name: string, args: Record<string, unknown> = {}) {
  const { result } = await call('tools/call', { name, arguments: args })
  const text = result.content[0].text as string
  if (result.isError) throw new Error(text)
  try { return JSON.parse(text) } catch { return text }
}

describe.skipIf(!fs.existsSync(ENGINE))('the Claude Code plugin runs the cavity', () => {
  beforeAll(() => {
    const manifest = JSON.parse(fs.readFileSync(path.join(PLUGIN, '.claude-plugin', 'plugin.json'), 'utf8'))
    const entry = manifest.mcpServers.studio as { command: string; args: string[]; env: Record<string, string> }
    const fill = (s: string) => s.replace('${CLAUDE_PLUGIN_ROOT}', PLUGIN)
    const env: Record<string, string | undefined> = { ...process.env, CLAUDE_PLUGIN_ROOT: PLUGIN }
    for (const key of ['OFS_URL', 'OFS_TOKEN', 'OFS_CONFIG_DIR', 'OFS_RUST_ENGINE', 'OFS_APP_ROOT']) delete env[key]
    for (const [key, value] of Object.entries(entry.env)) env[key] = value // options unset: left as written
    env['OFS_PLUGIN_PROJECTS_FOLDER'] = projects // keep this test's projects out of the app's folder
    server = spawn(entry.command === 'node' ? process.execPath : entry.command, entry.args.map(fill), { cwd: os.tmpdir(), env })
    readline.createInterface({ input: server.stdout }).on('line', line => {
      const message = JSON.parse(line)
      waiting.get(message.id)?.(message)
      waiting.delete(message.id)
    })
  })
  afterAll(async () => { server?.stdin.end(); await stopBackend(projects); fs.rmSync(projects, { recursive: true, force: true }) })

  it('connects with the studio tools on the built-in engine', async () => {
    const init = await call('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '0' } })
    expect(init.result.serverInfo.name).toBe('openfoam-studio')
    const { result } = await call('tools/list')
    expect(result.tools.map((t: { name: string }) => t.name)).toEqual(expect.arrayContaining(['create_project', 'write_case_file', 'run_project', 'run_status', 'get_results']))
    expect((await tool('studio_status')).engine).toMatchObject({ kind: 'rust', simulated: false })
  }, 90_000)

  it('creates, runs and reads back the cavity', async () => {
    const project = await tool('create_project', { name: 'Plugin cavity', starter: 'cavity' })
    expect(await tool('read_case_file', { project: project.id, path: 'system/controlDict' })).toMatch(/application\s+icoFoam;/)
    expect((await tool('run_project', { project: 'Plugin cavity' })).state).toBe('running')
    const status = await tool('run_status', { project: project.id, wait_seconds: 120 })
    expect(status.state).toBe('success')
    const results = await tool('get_results', { project: project.id })
    expect(results.run.validation).toMatchObject({ meshChecked: true, solverCompleted: true, finiteFields: true })
    expect(results.cells).toBe(400)
    expect(results.times.at(-1)).toBe(10)
    expect(fs.readdirSync(projects)).toContain('headless.json')
  }, 180_000)
})
