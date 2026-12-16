import { create } from 'zustand'
import * as api from '../lib/api'

export type RunView = 'fields' | 'convergence' | 'log' | 'commands'

/** What the workbench shows: replaces the activity bar and editor tabs. */
export type Selection =
  | { kind: 'overview' }
  | { kind: 'geometry' }
  | { kind: 'setup'; itemId: string }
  | { kind: 'files'; path?: string }
  | { kind: 'run'; runId: string; view: RunView }
  | { kind: 'model' }
  | { kind: 'shapes' }
  | { kind: 'learn' }

interface WorkbenchState {
  selection: Selection
  assistantOpen: boolean
  runs: api.RunRecord[]
  runsLoaded: boolean
  runsError: string | null
  select: (selection: Selection) => void
  setAssistantOpen: (open: boolean) => void
  refreshRuns: (projectId: string) => Promise<void>
  reset: () => void
}

let runsToken = 0

export const useWorkbenchStore = create<WorkbenchState>((set) => ({
  selection: { kind: 'overview' },
  assistantOpen: true,
  runs: [],
  runsLoaded: false,
  runsError: null,
  select: (selection) => set({ selection }),
  setAssistantOpen: (assistantOpen) => set({ assistantOpen }),
  refreshRuns: async (projectId) => {
    const token = ++runsToken
    try {
      const runs = await api.listRuns(projectId)
      if (token === runsToken) set({ runs, runsLoaded: true, runsError: null })
    } catch (err) {
      if (token === runsToken) set({ runsLoaded: true, runsError: err instanceof Error ? err.message : String(err) })
    }
  },
  reset: () => { runsToken++; set({ selection: { kind: 'overview' }, runs: [], runsLoaded: false, runsError: null }) },
}))

/**
 * Runs are listed newest first; label them by their order, oldest = Run 1.
 * Mesh-only runs count separately (Mesh 1, Mesh 2…), so a simulation's number
 * does not jump because the mesh was checked in between.
 */
export function runLabel(runs: api.RunRecord[], run: api.RunRecord): string {
  if (run.status === 'reference') return 'Reference'
  const mesh = run.kind === 'mesh'
  const ordinal = runs.filter((candidate) => candidate.status !== 'reference' && (candidate.kind === 'mesh') === mesh).reverse().findIndex((candidate) => candidate.id === run.id)
  const noun = mesh ? 'Mesh' : 'Run'
  return ordinal >= 0 ? `${noun} ${ordinal + 1}` : noun
}

/** Newest run with solved fields (or bundled reference data); a mesh-only run never counts. */
export function latestSolvedRun(runs: api.RunRecord[]): api.RunRecord | undefined {
  return runs.find((run) => run.kind !== 'mesh' && (run.status === 'success' || run.status === 'reference'))
}
