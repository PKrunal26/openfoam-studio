import { backendFetch } from '../lib/backendFetch'
import { create } from 'zustand'
import { streamRun, iterateSSE, type RunEvent } from '../lib/sse'
import * as api from '../lib/api'
import { useEditorStore } from './useEditorStore'
import { useProjectStore } from './useProjectStore'
import { backendUrl } from '../lib/backendUrl'

export interface FileFix {
  file: string
  description: string
  oldValue: string
  newValue: string
}

export interface DiagnosisResult {
  errorClass: string
  description: string
  fix: FileFix[]
}

export interface ResidualPoint {
  field: string
  iteration: number
  value: number
}

export type RunStatus = 'idle' | 'running' | 'success' | 'failed' | 'exhausted' | 'aborted'

interface RunsState {
  status: RunStatus
  log: string[] // raw log lines
  residuals: ResidualPoint[]
  exits: { cmd: string; code: number }[]
  diagnosis: DiagnosisResult | null
  unknownErrorTail: string | null
  errorMessage: string | null
  /** Warnings the backend sent with the end of the live run (e.g. skipped function objects). */
  warnings: string[]
  applying: boolean
  abort: (() => void) | null
  currentRunId: string | null
  /** What the live run does: the whole pipeline, or meshing only. */
  runStage: 'all' | 'mesh'

  // Historical viewing — when set, LogsTab renders the historical run instead
  // of live state. Only relevant when live status is idle.
  viewing: 'live' | 'historical'
  historicalRunId: string | null
  historicalLog: string[]
  historicalRecord: api.RunRecord | null
  historicalLoading: boolean
  historicalError: string | null

  startRun: (projectId: string, stage?: 'all' | 'mesh') => void
  cancel: () => void
  applyFix: (projectId: string, fix: FileFix[]) => Promise<void>
  viewHistoricalRun: (projectId: string, run: api.RunRecord) => Promise<void>
  viewLiveRun: () => void
  reset: () => void
}

const initial = {
  status: 'idle' as RunStatus,
  log: [] as string[],
  residuals: [] as ResidualPoint[],
  exits: [] as { cmd: string; code: number }[],
  diagnosis: null as DiagnosisResult | null,
  unknownErrorTail: null as string | null,
  errorMessage: null as string | null,
  warnings: [] as string[],
  applying: false,
  abort: null as (() => void) | null,
  currentRunId: null as string | null,
  runStage: 'all' as 'all' | 'mesh',
  viewing: 'live' as 'live' | 'historical',
  historicalRunId: null as string | null,
  historicalLog: [] as string[],
  historicalRecord: null as api.RunRecord | null,
  historicalLoading: false,
  historicalError: null as string | null,
}

// Caps prevent unbounded array growth during long runs (10k+ log lines would
// OOM the Electron renderer). The on-disk runs/<runId>.log is the authoritative
// full log; here we keep only the tail for live display. Trim is amortized:
// only slice when the array grows past 1.5x the cap.
const MAX_LOG = 5000
const MAX_RESIDUALS = 30_000 // one point per field per step: ~10k steps of a 3-field case
const TRIM_THRESHOLD = 1.5

/**
 * Reduce a single SSE run event into a partial state update. Pulled out so
 * both `startRun` (via streamRun) and `applyFix` (which manually consumes the
 * apply-fix endpoint's SSE response) share the same logic.
 */
function reduceRunEvent(state: typeof initial, e: RunEvent): Partial<typeof initial> {
  if (e.type === 'run-started') return { currentRunId: e.runId }
  if (e.type === 'log') {
    const next = [...state.log, e.line]
    return next.length > MAX_LOG * TRIM_THRESHOLD
      ? { log: next.slice(-MAX_LOG) }
      : { log: next }
  }
  if (e.type === 'residual') {
    const next = [
      ...state.residuals,
      { field: e.field, iteration: e.iteration, value: e.value },
    ]
    return next.length > MAX_RESIDUALS * TRIM_THRESHOLD
      ? { residuals: next.slice(-MAX_RESIDUALS) }
      : { residuals: next }
  }
  if (e.type === 'exit') return { exits: [...state.exits, { cmd: e.cmd, code: e.code }], ...(e.code !== 0 ? { status: 'failed' as const } : {}) }
  if (e.type === 'error') {
    return { errorMessage: e.message, status: state.status === 'running' ? 'failed' : state.status }
  }
  if (e.type === 'diagnosis') {
    return { diagnosis: e.result as DiagnosisResult, status: 'failed' }
  }
  if (e.type === 'exhausted') return { status: 'exhausted' }
  if (e.type === 'unknown-error') return { unknownErrorTail: e.log, status: 'failed' }
  if (e.type === 'done') {
    const warnings = e.warnings?.length ? { warnings: e.warnings } : {}
    if (e.status === 'aborted' || e.status === 'failed' || e.status === 'exhausted') return { status: e.status, ...warnings }
    return state.status === 'running' ? { status: 'success', ...warnings } : warnings
  }
  return {}
}

type RunStreamState = typeof initial

/**
 * Reduce a batch of SSE run events. Log lines and residual points are appended
 * in one copy per batch; any other event first settles what came before it, so
 * order and status match applying the events one by one.
 */
function reduceRunEvents(state: RunStreamState, events: RunEvent[]): RunStreamState {
  let next = state
  let lines: string[] = []
  let points: RunStreamState['residuals'] = []
  const settle = () => {
    if (lines.length) {
      const log = [...next.log, ...lines]
      next = { ...next, log: log.length > MAX_LOG * TRIM_THRESHOLD ? log.slice(-MAX_LOG) : log }
      lines = []
    }
    if (points.length) {
      const residuals = [...next.residuals, ...points]
      next = { ...next, residuals: residuals.length > MAX_RESIDUALS * TRIM_THRESHOLD ? residuals.slice(-MAX_RESIDUALS) : residuals }
      points = []
    }
  }
  for (const e of events) {
    if (e.type === 'log') lines.push(e.line)
    else if (e.type === 'residual') points.push({ field: e.field, iteration: e.iteration, value: e.value })
    else { settle(); next = { ...next, ...reduceRunEvent(next, e) } }
  }
  settle()
  return next
}

/**
 * A solver prints hundreds of lines a second (a 60 s cylinder run: ~34k lines
 * in under a minute). One store update per line re-rendered the log view for
 * each and froze the page, so log and residual events wait up to
 * STREAM_FLUSH_MS and land together. Every other event flushes the queue
 * first, and so do the stream's close and error paths.
 */
const STREAM_FLUSH_MS = 100
function createRunEventQueue(apply: (events: RunEvent[]) => void) {
  let queue: RunEvent[] = []
  let timer: ReturnType<typeof setTimeout> | null = null
  const flush = () => {
    if (timer) { clearTimeout(timer); timer = null }
    if (!queue.length) return
    const batch = queue
    queue = []
    apply(batch)
  }
  return {
    push(e: RunEvent) {
      queue.push(e)
      if (e.type === 'log' || e.type === 'residual') timer ??= setTimeout(flush, STREAM_FLUSH_MS)
      else flush()
    },
    flush,
  }
}

let requestToken = 0
let historyToken = 0

export const useRunsStore = create<RunsState>((set, get) => ({
  ...initial,

  startRun: (projectId, stage = 'all') => {
    if (get().status === 'running' || get().applying) return
    const token = ++requestToken
    set({ ...initial, status: 'running', viewing: 'live', runStage: stage })

    const queue = createRunEventQueue((events) => { if (token === requestToken) set((s) => reduceRunEvents(s, events)) })
    const handle = streamRun(projectId, {
      onEvent: (e) => { if (token === requestToken) queue.push(e) },
      onError: (err) => { queue.flush(); if (token === requestToken) set({ status: 'failed', errorMessage: err.message, abort: null }) },
      onClose: () => { queue.flush(); if (token === requestToken) set((s) => s.status === 'running' ? { status: 'failed', errorMessage: 'Connection ended before the run reported completion. Check the log and retry.', abort: null } : { abort: null }) },
    }, stage === 'mesh' ? 'mesh' : undefined)
    set({ abort: handle.abort })
  },

  cancel: () => {
    requestToken++
    get().abort?.()
    set({ status: 'aborted', applying: false, abort: null })
  },

  applyFix: async (projectId, fix) => {
    if (get().applying || get().status === 'running') return
    const token = ++requestToken
    const ctrl = new AbortController()
    set({ ...initial, applying: true, status: 'running', abort: () => ctrl.abort() })
    try {
      const res = await backendFetch(backendUrl(`/api/projects/${projectId}/apply-fix`), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fix }), signal: ctrl.signal,
      })
      if (token !== requestToken) return
      set({ applying: false })
      const queue = createRunEventQueue((events) => { if (token === requestToken) set((s) => reduceRunEvents(s, events)) })
      for await (const evt of iterateSSE(res)) {
        if (token !== requestToken) break
        queue.push(evt as RunEvent)
      }
      queue.flush()
      if (token === requestToken) { void useEditorStore.getState().reloadFiles(projectId); void useProjectStore.getState().refreshFiles() }
      if (token === requestToken) set((s) => s.status === 'running'
        ? { status: 'failed', errorMessage: 'Recovery ended before the server confirmed completion. Review files and logs before retrying.', abort: null, applying: false }
        : { abort: null, applying: false })
    } catch (err) {
      if (token !== requestToken) return
      set({ applying: false, status: ctrl.signal.aborted ? 'aborted' : 'failed', errorMessage: ctrl.signal.aborted ? null : err instanceof Error ? err.message : String(err), abort: null })
    }
  },

  viewHistoricalRun: async (projectId, run) => {
    const token = ++historyToken
    set({
      viewing: 'historical',
      historicalRunId: run.id,
      historicalRecord: run,
      historicalLog: [],
      historicalLoading: true,
      historicalError: null,
    })
    try {
      const text = await api.getRunLog(projectId, run.id)
      if (token !== historyToken) return
      const lines = text.split('\n')
      // Drop trailing empty line from final '\n'
      if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
      set({ historicalLog: lines, historicalLoading: false })
    } catch (err) {
      if (token !== historyToken) return
      set({
        historicalLoading: false,
        historicalError: err instanceof Error ? err.message : String(err),
      })
    }
  },

  viewLiveRun: () => { historyToken++; set({ viewing: 'live' }) },

  reset: () => {
    requestToken++
    historyToken++
    get().abort?.()
    set({ ...initial })
  },
}))
