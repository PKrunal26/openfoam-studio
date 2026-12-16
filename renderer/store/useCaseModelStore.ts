import { create } from 'zustand'
import * as api from '../lib/api'
import type { CaseModel } from '../lib/caseModel'

export type CaseModelSaveState = 'idle' | 'loading' | 'saving' | 'saved' | 'error'

interface CaseModelStore {
  projectId: string | null
  model: CaseModel | null
  state: CaseModelSaveState
  error: string | null
  /** Load the project's Case Model unless it is already the one in memory. */
  load: (projectId: string) => Promise<void>
  /** Replace the model in memory and save it shortly after the last change. */
  set: (model: CaseModel) => void
}

const SAVE_DELAY_MS = 450
let timer: ReturnType<typeof setTimeout> | null = null

/** The open project's Case Model, shared by every screen that edits it. */
export const useCaseModelStore = create<CaseModelStore>((setState, getState) => ({
  projectId: null,
  model: null,
  state: 'idle',
  error: null,

  load: async (projectId) => {
    if (getState().projectId === projectId && getState().model) return
    if (timer) { clearTimeout(timer); timer = null }
    setState({ projectId, model: null, state: 'loading', error: null })
    try {
      const { model } = await api.getCaseModel(projectId)
      if (getState().projectId === projectId) setState({ model, state: 'idle' })
    } catch (err) {
      if (getState().projectId === projectId) setState({ state: 'error', error: err instanceof Error ? err.message : String(err) })
    }
  },

  set: (model) => {
    const { projectId } = getState()
    if (!projectId) return
    setState({ model, state: 'saving', error: null })
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => {
      timer = null
      api.saveCaseModel(projectId, model)
        .then(() => { if (getState().projectId === projectId && getState().model === model) setState({ state: 'saved' }) })
        .catch((err) => { if (getState().projectId === projectId) setState({ state: 'error', error: err instanceof Error ? err.message : String(err) }) })
    }, SAVE_DELAY_MS)
  },
}))
