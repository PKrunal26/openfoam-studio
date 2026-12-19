/**
 * Runs started headlessly keep their event stream here, so a caller can start a run, return,
 * and ask for progress later (the MCP server works this way). A run started elsewhere (the
 * window, another CLI call) is read back from the backend's run record and live log instead.
 */
import { endTimeOf, ProgressTracker, StudioClient, type RunProgress } from './client.js'

interface ActiveRun { tracker: ProgressTracker; controller: AbortController; finished: Promise<void> }

export class RunManager {
  private readonly active = new Map<string, ActiveRun>()
  constructor(private readonly client: StudioClient) {}

  /** Start a run and return once it has started (or was refused). It keeps going in the background. */
  async start(projectId: string, stage: 'all' | 'mesh' = 'all'): Promise<RunProgress> {
    const current = this.active.get(projectId)
    if (current && !isFinal(current.tracker.progress.state)) throw new Error(`Project ${projectId} already has a run in progress (${current.tracker.progress.runId ?? 'starting'}).`)
    const tracker = new ProgressTracker(await this.endTime(projectId))
    const controller = new AbortController()
    let started!: () => void
    const startedOrDone = new Promise<void>(resolve => { started = resolve })
    const finished = this.client.run(projectId, {
      stage,
      signal: controller.signal,
      onEvent: event => { tracker.event(event); if (event.type === 'run-started' || event.type === 'done') started() },
    }).then(() => undefined, (error: unknown) => {
      const p = tracker.progress
      if (p.state === 'starting') p.state = 'refused'
      else if (!isFinal(p.state)) p.state = controller.signal.aborted ? 'aborted' : 'failed'
      p.error = error instanceof Error ? error.message : String(error)
    }).finally(() => started())
    this.active.set(projectId, { tracker, controller, finished })
    await startedOrDone
    return { ...tracker.progress }
  }

  /** Progress of the project's current or latest run. */
  async status(projectId: string): Promise<RunProgress> {
    const local = this.active.get(projectId)
    if (local) return { ...local.tracker.progress }
    const runs = await this.client.runs(projectId)
    const run = runs[0]
    if (!run) return { state: 'starting', residuals: {}, logTail: [], error: 'This project has no runs yet.' }
    const tracker = new ProgressTracker(await this.endTime(projectId))
    tracker.progress.runId = run.id
    for (const line of (await this.client.runLog(projectId, run.id).catch(() => '')).split('\n')) tracker.line(line)
    tracker.progress.state = run.status === 'reference' ? 'success' : run.status
    if (run.errorMessage) tracker.progress.error = run.errorMessage
    return { ...tracker.progress }
  }

  /** Ask the backend to stop the project's operation; waits briefly for a run held here to end. */
  async stop(projectId: string): Promise<RunProgress> {
    await this.client.stop(projectId)
    const local = this.active.get(projectId)
    if (local) await Promise.race([local.finished, new Promise(resolve => setTimeout(resolve, 15_000))])
    return this.status(projectId)
  }

  /** Wait for a run held here to finish (or `timeoutMs`), then report its progress. */
  async wait(projectId: string, timeoutMs: number): Promise<RunProgress> {
    const local = this.active.get(projectId)
    if (local) await Promise.race([local.finished, new Promise(resolve => setTimeout(resolve, timeoutMs))])
    return this.status(projectId)
  }

  /** End every run held by this process (its streams close, so the backend stops them). */
  abortAll() { for (const run of this.active.values()) run.controller.abort() }

  private async endTime(projectId: string): Promise<number | undefined> {
    try { return endTimeOf(await this.client.readFile(projectId, 'system/controlDict')) } catch { return undefined }
  }
}

export function isFinal(state: RunProgress['state']): boolean {
  return state !== 'starting' && state !== 'running'
}
