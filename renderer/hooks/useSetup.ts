import { useEffect, useMemo } from 'react'
import { create } from 'zustand'
import * as api from '../lib/api'
import { deriveSetup, fieldValues, setupFiles, type SetupSection } from '../lib/foam/deriveSetup'
import { useEditorStore } from '../store/useEditorStore'
import { useProjectStore } from '../store/useProjectStore'

interface CaseTexts {
  projectId: string | null
  /** The file list `disk` was read for; null when nothing has been asked for. */
  source: ReadonlyArray<{ relPath: string }> | null
  disk: Record<string, string>
  loading: boolean
  error: string | null
}

/** Disk text of the dictionaries the Setup tree reads, per project. */
export const caseTexts = create<CaseTexts>(() => ({ projectId: null, source: null, disk: {}, loading: false, error: null }))

let loadToken = 0

/**
 * Read the Setup dictionaries for this project and file list unless the store
 * already holds them. A store started afresh (a hot reload re-runs this module)
 * holds nothing, so it is filled again instead of showing an empty Setup.
 */
export function syncCaseTexts(projectId: string | null, files: ReadonlyArray<{ relPath: string }>) {
  const state = caseTexts.getState()
  if (!projectId) {
    if (state.projectId !== null || state.source !== null) { ++loadToken; caseTexts.setState({ projectId: null, source: null, disk: {}, loading: false, error: null }) }
    return
  }
  if (state.projectId === projectId && state.source === files) return
  const token = ++loadToken
  caseTexts.setState({ projectId, source: files, loading: true, error: null, ...(state.projectId !== projectId ? { disk: {} } : {}) })
  const wanted = setupFiles(files.map((file) => file.relPath))
  Promise.all(wanted.map(async (rel) => [rel, await api.readFile(projectId, rel)] as const))
    .then((entries) => { if (token === loadToken) caseTexts.setState({ disk: Object.fromEntries(entries), loading: false, error: null }) })
    .catch((err) => { if (token === loadToken) caseTexts.setState({ loading: false, error: err instanceof Error ? err.message : String(err) }) })
}

/** Forget what was read so the loader reads the Setup files again. */
export function retryCaseTexts() {
  caseTexts.setState({ source: null })
}

/** Keep the Setup dictionaries loaded. Call once, from the workbench. */
export function useSetupLoader() {
  const projectId = useProjectStore((s) => s.project?.id ?? null)
  const files = useProjectStore((s) => s.files)
  const source = caseTexts((s) => s.source)
  useEffect(() => { syncCaseTexts(projectId, files) }, [projectId, files, source])
}

export interface SetupState {
  sections: SetupSection[]
  /** Text per Setup file as edited (buffer) and as saved on disk. */
  current: Record<string, string>
  saved: Record<string, string>
  /** Field ids whose edited value differs from the saved one. */
  changed: Set<string>
  /** Files with unsaved edits. */
  dirtyFiles: Set<string>
  loading: boolean
  error: string | null
}

export function useSetup(): SetupState {
  const files = useProjectStore((s) => s.files)
  const disk = caseTexts((s) => s.disk)
  const loading = caseTexts((s) => s.loading)
  const error = caseTexts((s) => s.error)
  const tabs = useEditorStore((s) => s.tabs)
  const paths = useMemo(() => files.map((file) => file.relPath), [files])

  const { current, saved, dirtyFiles } = useMemo(() => {
    const current: Record<string, string> = { ...disk }
    const saved: Record<string, string> = { ...disk }
    const dirtyFiles = new Set<string>()
    for (const tab of tabs) {
      if (tab.kind !== 'case' || !tab.relPath || !(tab.relPath in disk)) continue
      if (tab.savedContent != null) saved[tab.relPath] = tab.savedContent
      if (tab.content != null) current[tab.relPath] = tab.content
      if (tab.content != null && tab.savedContent != null && tab.content !== tab.savedContent) dirtyFiles.add(tab.relPath)
    }
    return { current, saved, dirtyFiles }
  }, [disk, tabs])

  const sections = useMemo(() => deriveSetup(paths, current), [paths, current])
  const changed = useMemo(() => {
    if (dirtyFiles.size === 0) return new Set<string>()
    const before = fieldValues(deriveSetup(paths, saved))
    const out = new Set<string>()
    for (const [id, value] of fieldValues(sections)) if (before.get(id) !== value) out.add(id)
    return out
  }, [paths, saved, sections, dirtyFiles])

  return { sections, current, saved, changed, dirtyFiles, loading, error }
}
