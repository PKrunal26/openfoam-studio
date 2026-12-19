/**
 * StudioClient: drives OpenFOAM Studio through the same HTTP + SSE API the window uses
 * (demo/server.ts). No Electron, no renderer: the headless CLI (scripts/ofs.ts) and the MCP
 * server (core/headless/mcp.ts) are both thin layers over this class.
 */
import { parseLegacyVtk } from '../../renderer/lib/vtk/legacyVtkParser.js'

export interface ProjectMeta {
  id: string
  name: string
  status: string
  createdAt: string
  latestRunId?: string
  revision?: string
  validation?: { ok: boolean; note?: string }
  [key: string]: unknown
}

export interface RunRecord {
  id: string
  startedAt: string
  finishedAt?: string
  status: 'running' | 'success' | 'failed' | 'aborted' | 'exhausted' | 'reference'
  kind?: 'mesh'
  exits: { cmd: string; code: number }[]
  errorMessage?: string
  image?: string
  validation?: { meshChecked: boolean; solverCompleted: boolean; finiteFields: boolean; finalTime?: number | null; requestedEndTime?: number | null; continuity?: unknown; warnings: string[] }
}

/** One server-sent event from /run: run-started, log, residual, exit, error, diagnosis, done … */
export interface RunEvent { type: string; [key: string]: unknown }

export interface EngineInfo { kind: string; label: string; detail: string; simulated: boolean }

export class StudioError extends Error {
  constructor(message: string, readonly status?: number) { super(message); this.name = 'StudioError' }
}

export class StudioClient {
  constructor(readonly baseUrl: string, private readonly token: string) {}

  /** Connect with a known token, or ask a loopback backend for its session token. */
  static async connect(baseUrl: string, token?: string): Promise<StudioClient> {
    const url = baseUrl.replace(/\/$/, '')
    if (token) return new StudioClient(url, token)
    const res = await fetch(`${url}/api/session`)
    if (!res.ok) throw new StudioError(`No OpenFOAM Studio session at ${url} (${res.status})`, res.status)
    return new StudioClient(url, ((await res.json()) as { token: string }).token)
  }

  private async request(path: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers)
    headers.set('X-OFS-Token', this.token)
    if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
    const res = await fetch(`${this.baseUrl}${path}`, { ...init, headers })
    if (!res.ok) {
      const body = await res.text()
      let message = body
      try { message = (JSON.parse(body) as { error?: string }).error ?? body } catch { /* plain text */ }
      throw new StudioError(message || `${init.method ?? 'GET'} ${path} failed (${res.status})`, res.status)
    }
    return res
  }

  private async json<T>(path: string, init?: RequestInit): Promise<T> {
    return (await (await this.request(path, init)).json()) as T
  }

  identity() { return this.json<{ application: string; version: string; protocol: number }>('/api/identity') }
  engine() { return this.json<EngineInfo & { preview: string }>('/api/engine') }
  health() { return this.json<{ ok: boolean; checks: { name: string; label: string; pass: boolean }[] }>('/health') }

  listProjects() { return this.json<ProjectMeta[]>('/api/projects') }
  getProject(id: string) { return this.json<ProjectMeta>(`/api/projects/${encodeURIComponent(id)}`) }

  /** A new project. `starter: 'cavity'` loads the bundled lid-driven cavity for the app's engine. */
  createProject(options: { name?: string; starter?: 'cavity'; scenario?: string; prompt?: string }) {
    return this.json<ProjectMeta>('/api/projects', { method: 'POST', body: JSON.stringify(options) })
  }

  /** Resolve a project by id, or by exact (then unique case-insensitive) name. */
  async findProject(idOrName: string): Promise<ProjectMeta> {
    const projects = await this.listProjects()
    const byId = projects.find(p => p.id === idOrName)
    if (byId) return byId
    const exact = projects.filter(p => p.name === idOrName)
    const loose = exact.length ? exact : projects.filter(p => p.name.toLowerCase() === idOrName.toLowerCase())
    if (loose.length === 1) return loose[0]!
    if (loose.length > 1) throw new StudioError(`Several projects are named "${idOrName}": ${loose.map(p => p.id).join(', ')}. Use the id.`)
    throw new StudioError(`No project "${idOrName}".`, 404)
  }

  listFiles(id: string) { return this.json<{ relPath: string }[]>(`/api/projects/${id}/files`) }
  async readFile(id: string, relPath: string): Promise<string> {
    return (await this.request(`/api/projects/${id}/file?path=${encodeURIComponent(relPath)}`)).text()
  }

  /** Replace one case input file (0/, constant/, system/). Refused while the project is running. */
  async writeFile(id: string, relPath: string, content: string) {
    // The backend refuses to overwrite a file whose current text the writer has not seen.
    const exists = (await this.listFiles(id)).some(file => file.relPath === relPath)
    const expectedContent = exists ? await this.readFile(id, relPath) : undefined
    return this.json<{ ok: boolean; revision: string }>(`/api/projects/${id}/file?path=${encodeURIComponent(relPath)}`, {
      method: 'PUT', body: JSON.stringify(expectedContent === undefined ? { content } : { content, expectedContent }),
    })
  }

  runs(id: string) { return this.json<RunRecord[]>(`/api/projects/${id}/runs`) }
  async runLog(id: string, runId: string): Promise<string> { return (await this.request(`/api/projects/${id}/runs/${runId}/log`)).text() }
  stop(id: string) { return this.json<{ ok: boolean }>(`/api/projects/${id}/stop`, { method: 'POST', body: '{}' }) }

  vtkManifest(id: string, runId?: string) {
    return this.json<{ files: { relPath: string; size: number; time: number | null; kind: string; patchName?: string }[]; runId: string | null; stale: boolean; validation: unknown }>(
      `/api/projects/${id}/vtk/manifest${runId ? `?runId=${encodeURIComponent(runId)}` : ''}`)
  }
  async vtkFile(id: string, relPath: string, runId?: string): Promise<string> {
    const query = `path=${encodeURIComponent(relPath)}${runId ? `&runId=${encodeURIComponent(runId)}` : ''}`
    return (await this.request(`/api/projects/${id}/vtk/file?${query}`)).text()
  }

  /**
   * Start a run (stage 'mesh' stops after meshing) and stream its events until `done`. The run
   * belongs to this HTTP request: aborting `signal` or closing the process stops it, as closing
   * the window does. A refusal before the run starts (e.g. the built-in engine cannot run the
   * case) rejects with the server's message.
   */
  async run(id: string, options: { stage?: 'all' | 'mesh'; signal?: AbortSignal; onEvent?: (event: RunEvent) => void } = {}): Promise<RunEvent> {
    const res = await this.request(`/api/projects/${id}/run`, {
      method: 'POST',
      body: JSON.stringify(options.stage && options.stage !== 'all' ? { stage: options.stage } : {}),
      ...(options.signal ? { signal: options.signal } : {}),
    })
    let done: RunEvent | undefined
    for await (const event of readSse(res)) {
      options.onEvent?.(event)
      if (event.type === 'done') done = event
    }
    if (!done) throw new StudioError('The run stream ended without a result. The backend may have stopped.')
    return done
  }
}

async function* readSse(res: Response): AsyncGenerator<RunEvent> {
  if (!res.body) return
  const decoder = new TextDecoder()
  let buffer = ''
  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    buffer += decoder.decode(chunk, { stream: true })
    let at: number
    while ((at = buffer.indexOf('\n\n')) >= 0) {
      const frame = buffer.slice(0, at)
      buffer = buffer.slice(at + 2)
      for (const line of frame.split('\n')) {
        if (!line.startsWith('data:')) continue
        try { yield JSON.parse(line.slice(5).trim()) as RunEvent } catch { /* keep-alive or partial */ }
      }
    }
  }
}

// ── Progress and results, shared by the CLI and the MCP server ─────────────────

/** What a run is doing, rebuilt from its events or its stored log (same OpenFOAM-format text). */
export interface RunProgress {
  runId?: string
  state: 'starting' | 'running' | 'success' | 'failed' | 'aborted' | 'exhausted' | 'refused'
  step?: string
  time?: number
  endTime?: number
  percent?: number
  residuals: Record<string, number>
  error?: string
  logTail: string[]
}

export class ProgressTracker {
  readonly progress: RunProgress = { state: 'starting', residuals: {}, logTail: [] }
  constructor(endTime?: number) { if (endTime !== undefined) this.progress.endTime = endTime }

  event(event: RunEvent) {
    const p = this.progress
    if (event.type === 'run-started') { p.runId = String(event['runId']); p.state = 'running' }
    else if (event.type === 'log') this.line(String(event['line'] ?? ''))
    else if (event.type === 'error') p.error = String(event['message'] ?? '')
    else if (event.type === 'done') {
      const status = String(event['status'] ?? 'failed')
      p.state = (['success', 'failed', 'aborted', 'exhausted'].includes(status) ? status : 'failed') as RunProgress['state']
      if (event['runId']) p.runId = String(event['runId'])
    }
  }

  line(line: string) {
    const p = this.progress
    p.logTail.push(line)
    if (p.logTail.length > 40) p.logTail.shift()
    const step = /^> (\S+)\s+(\S+)/.exec(line.trim())
    if (step) p.step = step[1] === 'foam-engine' ? step[2] : step[1]
    // Exports and meshing also print "Time = …"; only the solve moves the clock.
    const time = /^Time = ([\d.eE+-]+)/.exec(line.trim())
    if (time && !EXPORT_STEPS.has(p.step ?? '')) {
      p.time = Number(time[1])
      if (p.endTime) p.percent = Math.min(100, Math.round((p.time / p.endTime) * 1000) / 10)
    }
    const residual = /Solving for (\w+(?:\.\w+)?), Initial residual = ([\d.eE+-]+)/.exec(line)
    if (residual) p.residuals[residual[1]!] = Number(residual[2])
  }
}

const EXPORT_STEPS = new Set(['mesh', 'check', 'vtk', 'setfields', 'blockMesh', 'checkMesh', 'foamToVTK', 'setFields', 'snappyHexMesh'])

export function endTimeOf(controlDict: string): number | undefined {
  const value = Number(/\bendTime\s+([\d.eE+-]+)\s*;/.exec(controlDict)?.[1])
  return Number.isFinite(value) ? value : undefined
}

export interface FieldRange { field: string; location: 'point' | 'cell'; components: number; min: number; max: number }

export interface ResultsSummary {
  project: { id: string; name: string; status: string }
  run: RunRecord | null
  finalResiduals: Record<string, number>
  finalTime?: number
  times: number[]
  internalMeshFile?: string
  cells?: number
  fields: FieldRange[]
  note?: string
}

/** A run record without its per-step continuity history (kept: the last observation). */
function compactRun(run: RunRecord): RunRecord {
  const continuity = run.validation?.continuity as { observations?: unknown[] } | undefined
  if (!run.validation || !continuity?.observations) return run
  return { ...run, validation: { ...run.validation, continuity: { ...continuity, observations: continuity.observations.slice(-1) } } }
}

/** The latest (or given) run: its record, final residuals, written times and field ranges at the last time. */
export async function readResults(client: StudioClient, projectId: string, runId?: string): Promise<ResultsSummary> {
  const meta = await client.getProject(projectId)
  const runs = await client.runs(projectId)
  const run = (runId ? runs.find(r => r.id === runId) : runs.find(r => r.kind !== 'mesh' && r.status !== 'running') ?? runs[0]) ?? null
  const summary: ResultsSummary = { project: { id: meta.id, name: meta.name, status: meta.status }, run: run && compactRun(run), finalResiduals: {}, times: [], fields: [] }
  if (!run) { summary.note = 'This project has no runs yet.'; return summary }
  const tracker = new ProgressTracker()
  try { for (const line of (await client.runLog(projectId, run.id)).split('\n')) tracker.line(line) } catch { /* no log */ }
  summary.finalResiduals = tracker.progress.residuals
  if (tracker.progress.time !== undefined) summary.finalTime = tracker.progress.time
  const manifest = await client.vtkManifest(projectId, run.id).catch(() => null)
  const internal = (manifest?.files ?? []).filter(f => f.kind === 'internalMesh' && f.time !== null)
  summary.times = [...new Set(internal.map(f => f.time as number))].sort((a, b) => a - b)
  const last = internal.filter(f => f.time === summary.times.at(-1)).at(-1)
  if (!last) { summary.note = 'No exported results for this run.'; return summary }
  summary.internalMeshFile = last.relPath
  if (last.size > 64 * 1024 * 1024) { summary.note = 'Final VTK file is over 64 MB; field ranges skipped.'; return summary }
  const dataset = parseLegacyVtk(await client.vtkFile(projectId, last.relPath, run.id))
  summary.cells = dataset.numCells
  for (const [location, arrays] of [['point', dataset.pointData], ['cell', dataset.cellData]] as const) {
    for (const array of Object.values(arrays)) {
      if (array.name === 'cellID') continue
      const n = array.numComponents
      let min = Infinity, max = -Infinity
      for (let i = 0; i < array.data.length; i += n) {
        let v = 0
        if (n === 1) v = array.data[i]!
        else { for (let c = 0; c < n; c++) v += array.data[i + c]! ** 2; v = Math.sqrt(v) }
        if (v < min) min = v
        if (v > max) max = v
      }
      summary.fields.push({ field: n === 1 ? array.name : `|${array.name}|`, location, components: n, min, max })
    }
  }
  return summary
}
