/**
 * MCP server (stdio, JSON-RPC 2.0, one message per line) over the headless client, so Claude
 * Code (or a plugin later) can drive OpenFOAM Studio without the window. Dependency-free: it
 * implements initialize, tools/list and tools/call, which is all a tool server needs.
 *
 * Runs started here belong to this process: they keep going after run_project returns, and
 * stop if the MCP server exits (as closing the window stops a run).
 */
import readline from 'readline'
import { readResults, StudioClient, type ProjectMeta } from './client.js'
import { RunManager } from './runs.js'

type Json = Record<string, unknown>
interface Tool { name: string; description: string; inputSchema: Json; call: (args: Json) => Promise<unknown> }

const PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05']

const project = { type: 'string', description: 'Project id, or its exact name.' }

export function studioTools(client: StudioClient, runs: RunManager): Tool[] {
  const resolve = async (args: Json): Promise<ProjectMeta> => client.findProject(String(args['project'] ?? ''))
  return [
    {
      name: 'studio_status',
      description: 'Which engine the OpenFOAM Studio backend runs on (the built-in engine) and whether it is healthy.',
      inputSchema: { type: 'object', properties: {} },
      call: async () => ({ backend: client.baseUrl, engine: await client.engine(), health: await client.health() }),
    },
    {
      name: 'list_projects',
      description: 'List OpenFOAM Studio projects (id, name, status, latest run).',
      inputSchema: { type: 'object', properties: {} },
      call: async () => (await client.listProjects()).map(p => ({ id: p.id, name: p.name, status: p.status, createdAt: p.createdAt, latestRunId: p.latestRunId ?? null })),
    },
    {
      name: 'create_project',
      description: 'Create a project. starter "cavity" loads the bundled lid-driven cavity (Re=100, icoFoam) ready to run.',
      inputSchema: { type: 'object', properties: { name: { type: 'string' }, starter: { type: 'string', enum: ['cavity'] } }, required: ['name'] },
      call: async args => client.createProject({ name: String(args['name']), ...(args['starter'] ? { starter: 'cavity' as const } : {}) }),
    },
    {
      name: 'open_project',
      description: 'Open a project: its metadata, case files and recent runs.',
      inputSchema: { type: 'object', properties: { project }, required: ['project'] },
      call: async args => {
        const meta = await resolve(args)
        const { messages: _messages, ...rest } = meta as ProjectMeta & { messages?: unknown }
        return { ...rest, files: (await client.listFiles(meta.id)).map(f => f.relPath), runs: (await client.runs(meta.id)).slice(0, 5) }
      },
    },
    {
      name: 'read_case_file',
      description: 'Read one case input file, e.g. system/controlDict or 0/U.',
      inputSchema: { type: 'object', properties: { project, path: { type: 'string' } }, required: ['project', 'path'] },
      call: async args => client.readFile((await resolve(args)).id, String(args['path'])),
    },
    {
      name: 'write_case_file',
      description: 'Replace one case input file (under 0/, constant/ or system/) with new content. Refused while the project is running.',
      inputSchema: { type: 'object', properties: { project, path: { type: 'string' }, content: { type: 'string' } }, required: ['project', 'path', 'content'] },
      call: async args => client.writeFile((await resolve(args)).id, String(args['path']), String(args['content'])),
    },
    {
      name: 'run_project',
      description: 'Start meshing and solving the project on the built-in engine and return once it has started. Poll run_status for progress. If the engine cannot run the case, the result says so and nothing runs. stage "mesh" stops after meshing.',
      inputSchema: { type: 'object', properties: { project, stage: { type: 'string', enum: ['all', 'mesh'] } }, required: ['project'] },
      call: async args => runs.start((await resolve(args)).id, args['stage'] === 'mesh' ? 'mesh' : 'all'),
    },
    {
      name: 'run_status',
      description: 'Progress of the project\'s current or latest run: state, current step, simulated time vs end time, latest initial residuals, last log lines. Optionally wait up to wait_seconds for it to finish.',
      inputSchema: { type: 'object', properties: { project, wait_seconds: { type: 'number', minimum: 0, maximum: 600 } }, required: ['project'] },
      call: async args => {
        const id = (await resolve(args)).id
        const wait = Number(args['wait_seconds'] ?? 0)
        const progress = wait > 0 ? await runs.wait(id, wait * 1000) : await runs.status(id)
        return { ...progress, logTail: progress.logTail.slice(-12) }
      },
    },
    {
      name: 'stop_run',
      description: 'Stop the project\'s running operation (the engine writes the fields reached and exits).',
      inputSchema: { type: 'object', properties: { project }, required: ['project'] },
      call: async args => runs.stop((await resolve(args)).id),
    },
    {
      name: 'get_results',
      description: 'Results of the latest (or given) run: status and validation, final residuals, written times, cell count, and min/max of every field at the last time.',
      inputSchema: { type: 'object', properties: { project, run_id: { type: 'string' } }, required: ['project'] },
      call: async args => readResults(client, (await resolve(args)).id, args['run_id'] ? String(args['run_id']) : undefined),
    },
    {
      name: 'get_run_log',
      description: 'The stored log of the latest (or given) run; tail lines only by default.',
      inputSchema: { type: 'object', properties: { project, run_id: { type: 'string' }, tail: { type: 'number', minimum: 1, maximum: 5000 } }, required: ['project'] },
      call: async args => {
        const id = (await resolve(args)).id
        const runId = args['run_id'] ? String(args['run_id']) : (await client.runs(id))[0]?.id
        if (!runId) return 'This project has no runs yet.'
        return (await client.runLog(id, runId)).split('\n').slice(-Number(args['tail'] ?? 200)).join('\n')
      },
    },
  ]
}

/** Serve MCP on the given streams until input ends. */
export async function serveMcp(client: StudioClient, io: { input: NodeJS.ReadableStream; output: NodeJS.WritableStream } = { input: process.stdin, output: process.stdout }): Promise<void> {
  const runs = new RunManager(client)
  const tools = studioTools(client, runs)
  const send = (message: Json) => { io.output.write(JSON.stringify(message) + '\n') }
  const pending = new Set<Promise<void>>()

  const handle = async (message: Json) => {
    const id = message['id']
    const method = String(message['method'] ?? '')
    const params = (message['params'] ?? {}) as Json
    const reply = (result: unknown) => { if (id !== undefined) send({ jsonrpc: '2.0', id, result }) }
    const fail = (code: number, text: string) => { if (id !== undefined) send({ jsonrpc: '2.0', id, error: { code, message: text } }) }
    if (method === 'initialize') {
      const asked = String(params['protocolVersion'] ?? '')
      reply({ protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0], capabilities: { tools: {} }, serverInfo: { name: 'openfoam-studio', version: (await client.identity()).version } })
    } else if (method === 'ping') reply({})
    else if (method === 'tools/list') reply({ tools: tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) })
    else if (method === 'tools/call') {
      const tool = tools.find(t => t.name === params['name'])
      if (!tool) { fail(-32602, `Unknown tool: ${String(params['name'])}`); return }
      try {
        const result = await tool.call((params['arguments'] ?? {}) as Json)
        reply({ content: [{ type: 'text', text: typeof result === 'string' ? result : JSON.stringify(result, null, 2) }] })
      } catch (error) {
        reply({ content: [{ type: 'text', text: error instanceof Error ? error.message : String(error) }], isError: true })
      }
    } else if (method.startsWith('notifications/')) { /* nothing to do */ }
    else fail(-32601, `Method not found: ${method}`)
  }

  const lines = readline.createInterface({ input: io.input })
  for await (const line of lines) {
    if (!line.trim()) continue
    let message: Json
    try { message = JSON.parse(line) as Json } catch { send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); continue }
    const job = handle(message).catch(error => { if (message['id'] !== undefined) send({ jsonrpc: '2.0', id: message['id'], error: { code: -32603, message: String(error) } }) })
    pending.add(job)
    void job.finally(() => pending.delete(job))
  }
  await Promise.allSettled([...pending])
  runs.abortAll()
}
