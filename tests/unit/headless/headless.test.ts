import { PassThrough } from 'stream'
import { describe, expect, it } from 'vitest'
import { endTimeOf, ProgressTracker, StudioError, type StudioClient } from '../../../core/headless/client.js'
import { serveMcp } from '../../../core/headless/mcp.js'

describe('ProgressTracker', () => {
  it('follows steps, solver time, percent and residuals from run events', () => {
    const t = new ProgressTracker(10)
    t.event({ type: 'run-started', runId: 'r1' })
    for (const line of ['> foam-engine mesh -case /x', 'Time = 0', '> foam-engine run -case /x', 'Time = 2.5', 'Solving for Ux, Initial residual = 0.01, Final residual = 1e-6', 'Solving for p, Initial residual = 0.2, Final residual = 1e-7'])
      t.event({ type: 'log', line })
    expect(t.progress).toMatchObject({ runId: 'r1', state: 'running', step: 'run', time: 2.5, percent: 25, residuals: { Ux: 0.01, p: 0.2 } })
    t.event({ type: 'log', line: '> foam-engine vtk -case /x' })
    t.event({ type: 'log', line: 'Time = 0' })
    expect(t.progress.time).toBe(2.5)
    t.event({ type: 'done', status: 'aborted', runId: 'r1' })
    expect(t.progress.state).toBe('aborted')
  })
  it('reads endTime from a controlDict', () => {
    expect(endTimeOf('startTime 0;\nendTime         0.5;\ndeltaT 0.005;')).toBe(0.5)
    expect(endTimeOf('stopAt writeNow;')).toBeUndefined()
  })
})

/** A client double: only what the exercised tools call. */
function fakeClient(): StudioClient {
  const projects = [{ id: 'abc12345', name: 'Cavity', status: 'done', createdAt: '2026-12-19T00:00:00Z' }]
  return {
    baseUrl: 'http://127.0.0.1:1',
    identity: async () => ({ application: 'openfoam-studio', version: '9.9.9', protocol: 1 }),
    listProjects: async () => projects,
    findProject: async (key: string) => {
      const p = projects.find(x => x.id === key || x.name === key)
      if (!p) throw new StudioError(`No project "${key}".`, 404)
      return p
    },
    readFile: async () => 'endTime 1;',
    run: async () => { throw new StudioError("The built-in engine can't run this case: snappyHexMesh is not available in the built-in engine yet. Nothing was run.", 422) },
  } as unknown as StudioClient
}

async function session(messages: object[]): Promise<Record<string, any>[]> {
  const input = new PassThrough()
  const output = new PassThrough()
  const replies: Record<string, any>[] = []
  output.on('data', chunk => { for (const line of String(chunk).split('\n')) if (line.trim()) replies.push(JSON.parse(line)) })
  const served = serveMcp(fakeClient(), { input, output })
  for (const m of messages) input.write(JSON.stringify(m) + '\n')
  input.end()
  await served
  return replies.sort((a, b) => a.id - b.id)
}

describe('MCP server', () => {
  it('initializes, lists the studio tools and calls them', async () => {
    const [init, list, call, missing, refused] = await session([
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } } },
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      { jsonrpc: '2.0', id: 2, method: 'tools/list' },
      { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'list_projects', arguments: {} } },
      { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'open_project', arguments: { project: 'nope' } } },
      { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'run_project', arguments: { project: 'Cavity' } } },
    ])
    expect(init!.result).toMatchObject({ protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'openfoam-studio', version: '9.9.9' } })
    expect(list!.result.tools.map((t: { name: string }) => t.name)).toEqual(['studio_status', 'list_projects', 'create_project', 'open_project', 'read_case_file', 'write_case_file', 'run_project', 'run_status', 'stop_run', 'get_results', 'get_run_log'])
    expect(JSON.parse(call!.result.content[0].text)).toEqual([{ id: 'abc12345', name: 'Cavity', status: 'done', createdAt: '2026-12-19T00:00:00Z', latestRunId: null }])
    expect(missing!.result).toMatchObject({ isError: true, content: [{ text: 'No project "nope".' }] })
    // A refused run is reported as the run's state, in the engine's own words.
    expect(JSON.parse(refused!.result.content[0].text)).toMatchObject({ state: 'refused', error: expect.stringContaining("can't run this case") })
  })
  it('answers unknown methods with a JSON-RPC error', async () => {
    const [reply] = await session([{ jsonrpc: '2.0', id: 7, method: 'resources/list' }])
    expect(reply!.error).toMatchObject({ code: -32601 })
  })
})
