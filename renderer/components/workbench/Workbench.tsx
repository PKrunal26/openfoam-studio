import { useEffect, useMemo, useRef, useState } from 'react'
import { MessageSquare } from 'lucide-react'
import * as api from '@/lib/api'
import { backendFetch } from '@/lib/backendFetch'
import { useSetup, useSetupLoader, type SetupState } from '@/hooks/useSetup'
import { patchLabel } from '@/lib/foam/deriveSetup'
import { useProjectStore } from '@/store/useProjectStore'
import { useEditorStore, isDirty } from '@/store/useEditorStore'
import { useChatStore } from '@/store/useChatStore'
import { useRunsStore } from '@/store/useRunsStore'
import { useCaseModelStore } from '@/store/useCaseModelStore'
import { usesShapeBuilder } from '@/lib/newProject'
import { sidebarRunError, sidebarRunNotes } from '@/lib/engineRefusal'
import { latestSolvedRun, runLabel, useWorkbenchStore, type Selection } from '@/store/useWorkbenchStore'
import { AIPanel } from '@/components/ai/AIPanel'
import { Button, EmptyState, Loading } from '@/components/ui/primitives'
import { navigate } from '@/lib/router'
import { TopBar } from './TopBar'
import { Sidebar, type RunAction } from './Sidebar'
import { SetupInspector } from './SetupInspector'
import { boundaryKeys, GeometryViewport, GeometryWorkspace, MeshActionContext } from './GeometryView'
import { CaseFilesView } from './CaseFilesView'
import { CaseModelView } from './CaseModelView'
import { LearnView } from './LearnView'
import { GeometryStudio } from './GeometryStudio'
import { ResultsWorkspace } from './ResultsWorkspace'
import { CommandsView, ConvergenceView, LogView, RunHeader, hasFields } from './RunViews'

const REQUIRED = ['system/controlDict', 'system/blockMeshDict', 'system/fvSchemes', 'system/fvSolution']
/** blockMesh needs only these; fields and schemes can come later. */
const MESH_REQUIRED = ['system/blockMeshDict', 'system/controlDict']

/** One short line under the Run button on what the case is ready for. */
function explanation(project: api.ProjectMeta, runStatus: string, missing: string[], runStage: 'all' | 'mesh'): string {
  if (project.example) return 'Bundled reference data. Nothing here can be re-run.'
  if (runStage === 'mesh') {
    if (runStatus === 'running') return 'Meshing the case and checking the mesh. Nothing is solved.'
    if (runStatus === 'success') return 'Mesh generated and checked. Geometry shows it; run the case to solve.'
    if (runStatus === 'failed' || runStatus === 'exhausted') return 'Meshing failed. Read the log, fix blockMeshDict, and mesh again.'
  }
  if (runStatus === 'running') return 'Meshing, solving and export each report their own outcome.'
  if (runStatus === 'success') return 'Run finished. Check the mesh, residuals and fields; finishing is not physics validation.'
  if (runStatus === 'failed' || runStatus === 'exhausted') return 'Run failed. Read the log and the proposed fix before trying again.'
  if (runStatus === 'aborted') return 'Run stopped. Review the files and log before restarting.'
  if (missing.length) return `Case incomplete: ${missing.map((m) => m.split('/').pop()).join(', ')} missing.`
  switch (project.status) {
    case 'done': return 'Latest run finished. Review its checks and fields.'
    case 'error': return 'Latest operation failed. Review the log before trying again.'
    case 'ready': return 'Preflight checks passed. Review the setup, then run.'
    case 'validation-failed': return 'Validation failed. Ask the assistant or read the log before running.'
    case 'needs-input': return 'The assistant needs an answer before this can run.'
    case 'interrupted': return 'The previous operation was interrupted. Review before restarting.'
    default: return 'Inputs are unvalidated. Running meshes the case before solving.'
  }
}

/** The project workbench: top bar, sidebar, inspector + main, assistant. */
export function Workbench({ executable, inspectMode, onOpenSetup, onOpenSettings }: {
  executable: boolean
  inspectMode: boolean
  onOpenSetup: () => void
  onOpenSettings: () => void
}) {
  const project = useProjectStore((s) => s.project)
  const files = useProjectStore((s) => s.files)
  const loading = useProjectStore((s) => s.loading)
  const projectError = useProjectStore((s) => s.error)
  const engineRefusal = useRunsStore((s) => sidebarRunError(s.status, s.errorMessage))
  const runWarnings = useRunsStore((s) => s.warnings)
  const runNotes = useMemo(() => sidebarRunNotes(runWarnings), [runWarnings])
  const tabs = useEditorStore((s) => s.tabs)
  const streaming = useChatStore((s) => s.streaming)
  const runStatus = useRunsStore((s) => s.status)
  const runStage = useRunsStore((s) => s.runStage)
  const currentRunId = useRunsStore((s) => s.currentRunId)
  const selection = useWorkbenchStore((s) => s.selection)
  const select = useWorkbenchStore((s) => s.select)
  const runs = useWorkbenchStore((s) => s.runs)
  const runsLoaded = useWorkbenchStore((s) => s.runsLoaded)
  const assistantOpen = useWorkbenchStore((s) => s.assistantOpen)
  const setAssistantOpen = useWorkbenchStore((s) => s.setAssistantOpen)
  const [savingRun, setSavingRun] = useState(false)
  const [savingAll, setSavingAll] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const followLive = useRef(false)
  const defaultedFor = useRef<string | null>(null)

  useSetupLoader()
  const setup = useSetup()
  const projectId = project?.id ?? null
  const caseModel = useCaseModelStore((s) => (s.projectId === projectId ? s.model : null))
  const caseModelSettled = useCaseModelStore((s) => s.projectId === projectId && s.state !== 'loading')
  // The sidebar shows Quick setup and Shapes only for cases built from parts.
  useEffect(() => { if (projectId) void useCaseModelStore.getState().load(projectId) }, [projectId])

  // Narrow windows start with the assistant closed so the main area keeps room.
  useEffect(() => { if (window.innerWidth < 1180) setAssistantOpen(false) }, [setAssistantOpen])
  useEffect(() => { setError(null) }, [projectId])
  // ⌘\ / Ctrl+\ hides or shows the Inspector column, as in most editors.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && (e.key === '\\' || e.code === 'Backslash')) { e.preventDefault(); useWorkbenchStore.getState().toggleInspector() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Run history: on load, when a run starts (it gets an id) and when it ends.
  useEffect(() => {
    if (projectId) void useWorkbenchStore.getState().refreshRuns(projectId)
  }, [projectId, currentRunId, runStatus])

  // First view of a project: its latest results, else the first setup item.
  useEffect(() => {
    if (!projectId || defaultedFor.current === projectId || !runsLoaded || setup.loading || !caseModelSettled) return
    if (useWorkbenchStore.getState().selection.kind !== 'overview') { defaultedFor.current = projectId; return }
    defaultedFor.current = projectId
    const latest = latestSolvedRun(runs)
    const firstItem = setup.sections[0]?.items[0]
    if (latest) select({ kind: 'run', runId: latest.id, view: 'fields' })
    else if (usesShapeBuilder(caseModel)) select({ kind: 'model' })
    else if (firstItem) select({ kind: 'setup', itemId: firstItem.id })
  }, [projectId, runsLoaded, runs, setup.loading, setup.sections, select, caseModel, caseModelSettled])

  // Follow a run this window started: open its log, then its fields when it succeeds.
  useEffect(() => {
    if (!followLive.current || !currentRunId) return
    const current = useWorkbenchStore.getState().selection
    if (runStatus === 'running') {
      if (current.kind !== 'run' || current.runId !== currentRunId) select({ kind: 'run', runId: currentRunId, view: 'log' })
    } else {
      followLive.current = false
      if (runStatus !== 'success' || current.kind !== 'run' || current.runId !== currentRunId) return
      // A mesh-only run ends on the geometry; a solve ends on its fields.
      if (useRunsStore.getState().runStage === 'mesh') select({ kind: 'geometry' })
      else if (current.view === 'log') select({ kind: 'run', runId: currentRunId, view: 'fields' })
    }
  }, [currentRunId, runStatus, select])

  // The selected run drives which log, residuals and fields the views read.
  const selectedRunId = selection.kind === 'run' ? selection.runId : null
  const selectedRecord = selectedRunId ? runs.find((run) => run.id === selectedRunId) : undefined
  const selectedRecordStatus = selectedRecord?.status
  useEffect(() => {
    if (!projectId || !selectedRunId) return
    const store = useRunsStore.getState()
    if (selectedRunId === store.currentRunId) { store.viewLiveRun(); return }
    const record = useWorkbenchStore.getState().runs.find((run) => run.id === selectedRunId)
    if (record && (store.viewing !== 'historical' || store.historicalRunId !== record.id || store.historicalRecord?.status !== record.status)) {
      void store.viewHistoricalRun(projectId, record)
    }
  }, [projectId, selectedRunId, selectedRecordStatus, currentRunId])

  const dirtyCount = tabs.filter(isDirty).length
  const missing = REQUIRED.filter((path) => !files.some((file) => file.relPath === path))

  const action: RunAction = useMemo(() => {
    if (runStatus === 'running') return { kind: 'stop', label: 'Stop run' }
    if (!project) return { kind: 'disabled', label: 'Run simulation' }
    if (project.example) return { kind: 'disabled', label: 'Reference data', reason: 'Bundled reference data is not an executable case' }
    if (!executable) return { kind: 'disabled', label: 'Run simulation', reason: 'Finish setup before running' }
    if (savingRun) return { kind: 'busy', label: 'Saving' }
    if (streaming) return { kind: 'disabled', label: 'Run simulation', reason: 'Wait for the assistant to finish' }
    if (missing.length) return { kind: 'disabled', label: 'Run simulation', reason: `Missing ${missing.join(', ')}` }
    return { kind: 'run', label: dirtyCount > 0 ? 'Save and run' : 'Run simulation' }
  }, [runStatus, project, executable, savingRun, streaming, missing, dirtyCount])

  // Mesh only: blockMesh + checkMesh + mesh export, no solve. Needs less of the case.
  const meshAction: RunAction = useMemo(() => {
    const meshMissing = MESH_REQUIRED.filter((path) => !files.some((file) => file.relPath === path))
    const label = dirtyCount > 0 ? 'Save and mesh' : 'Generate mesh'
    if (runStatus === 'running' || !project || project.example) return { kind: 'disabled', label }
    if (!executable) return { kind: 'disabled', label, reason: 'Finish setup before meshing' }
    if (savingRun) return { kind: 'busy', label: 'Saving' }
    if (streaming) return { kind: 'disabled', label, reason: 'Wait for the assistant to finish' }
    if (meshMissing.length) return { kind: 'disabled', label, reason: `Missing ${meshMissing.join(', ')}` }
    return { kind: 'run', label }
  }, [runStatus, project, executable, savingRun, streaming, files, dirtyCount])

  if (!project) {
    return (
      <div className="flex h-full w-full flex-col bg-paper">
        <TopBar projectName={loading ? 'Loading' : 'Project'} onHome={() => navigate({ name: 'home' })} onSettings={onOpenSettings} dirtyCount={0} assistantOpen={false} onToggleAssistant={() => {}} />
        {projectError
          ? <EmptyState title="This project could not be opened" action={<Button onClick={() => navigate({ name: 'home' })}>All projects</Button>}>{projectError}</EmptyState>
          : <Loading label="Opening the project" />}
      </div>
    )
  }

  const onRun = async (stage: 'all' | 'mesh' = 'all') => {
    if (stage === 'all' && action.kind === 'stop') { useRunsStore.getState().cancel(); return }
    if ((stage === 'mesh' ? meshAction : action).kind !== 'run') return
    const id = project.id
    setSavingRun(true); setError(null)
    try {
      await useEditorStore.getState().saveAll(id)
      if (useProjectStore.getState().project?.id !== id) return
      followLive.current = true
      useRunsStore.getState().startRun(id, stage)
    } catch (err) {
      if (useProjectStore.getState().project?.id === id) setError(err instanceof Error ? err.message : String(err))
    } finally { setSavingRun(false) }
  }

  const onSaveAll = async () => {
    setSavingAll(true); setError(null)
    try { await useEditorStore.getState().saveAll(project.id); await useProjectStore.getState().refreshFiles() }
    catch (err) { setError(err instanceof Error ? err.message : String(err)) }
    finally { setSavingAll(false) }
  }

  const onRename = async (name: string) => {
    const id = project.id
    try {
      const renamed = await api.renameProject(id, name)
      if (useProjectStore.getState().project?.id === id) useProjectStore.setState({ project: renamed })
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      throw err
    }
  }

  const onExport = async (support: boolean) => {
    const { name, id } = project
    try {
      const res = await backendFetch(support ? api.projectSupportUrl(id) : api.projectExportUrl(id))
      if (!res.ok) {
        const detail = await res.json().catch(() => null) as { error?: string } | null
        throw new Error(detail?.error ?? `Export failed: ${res.status}`)
      }
      const url = URL.createObjectURL(await res.blob())
      const link = document.createElement('a')
      link.href = url
      link.download = `${name.replace(/[^a-z0-9_-]/gi, '_')}${support ? '-support' : ''}.json`
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (err) { setError(err instanceof Error ? err.message : String(err)) }
  }

  const reportRun = runs.find((r) => r.status === 'success' || r.status === 'failed')
  const onReport = async () => {
    if (!reportRun) return
    try {
      const res = await backendFetch(api.runReportUrl(project.id, reportRun.id))
      if (!res.ok) throw new Error(`Report failed: ${res.status}`)
      const url = URL.createObjectURL(await res.blob())
      const link = document.createElement('a')
      link.href = url
      link.download = `${project.name.replace(/[^a-z0-9_-]/gi, '_')}-run-${reportRun.id}.html`
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (err) { setError(err instanceof Error ? err.message : String(err)) }
  }

  const status = runStatus === 'running' ? { text: 'Running', tone: 'primary' as const }
    : streaming ? { text: 'Assistant is working', tone: 'primary' as const }
    : undefined

  // The solver module the case's controlDict names; no tag until there is one.
  const solverModule = setup.sections.flatMap((section) => section.items)
    .flatMap((item) => item.groups).find((group) => group.id === 'model:solver')
    ?.fields.find((field) => field.path?.[field.path.length - 1] === 'solver')?.value

  return (
    <div className="flex h-full w-full flex-col bg-paper text-ink">
      <TopBar
        projectName={project.name}
        solver={project.example ? 'Reference data' : solverModule}
        onHome={() => navigate({ name: 'home' })}
        onRename={onRename}
        onExport={() => useEditorStore.getState().guard(() => { void onExport(false) })}
        onSupport={() => void onExport(true)}
        {...(reportRun ? { onReport: () => void onReport() } : {})}
        onSettings={onOpenSettings}
        onSaveAll={() => void onSaveAll()}
        dirtyCount={dirtyCount}
        saving={savingAll}
        status={status}
        assistantOpen={assistantOpen}
        onToggleAssistant={() => setAssistantOpen(!assistantOpen)}
      />
      {inspectMode && (
        <div className="flex shrink-0 items-center justify-between gap-3 border-b bg-warn-tint px-4 py-2 text-[13px] text-[#6f4705]">
          <span>Inspect mode. You can read the files and results; finish setup to use the assistant and run simulations.</span>
          <Button size="xs" onClick={onOpenSetup}>Open setup</Button>
        </div>
      )}
      <div className="flex min-h-0 flex-1">
        <Sidebar
          setup={setup}
          action={action}
          onAction={() => void onRun()}
          meshAction={meshAction}
          onMesh={() => void onRun('mesh')}
          explanation={engineRefusal ? 'Change the case to something the built-in engine supports, then run again.' : explanation(project, runStatus, missing, runStage)}
          errors={[engineRefusal, error, projectError].filter((e): e is string => !!e)}
          notes={runNotes}
        />
        <MeshActionContext.Provider value={{ label: meshAction.label, enabled: meshAction.kind === 'run', reason: meshAction.reason, run: () => void onRun('mesh') }}>
          <Content selection={selection} setup={setup} assistantOpen={assistantOpen} onOpenAssistant={() => setAssistantOpen(true)} />
        </MeshActionContext.Provider>
        {assistantOpen && <AIPanel onClose={() => setAssistantOpen(false)} />}
      </div>
    </div>
  )
}

function Content({ selection, setup, assistantOpen, onOpenAssistant }: {
  selection: Selection
  setup: SetupState
  assistantOpen: boolean
  onOpenAssistant: () => void
}) {
  const runs = useWorkbenchStore((s) => s.runs)
  const currentRunId = useRunsStore((s) => s.currentRunId)
  const runStatus = useRunsStore((s) => s.status)
  const reloadKey = runs[0] ? `${runs[0].id}:${runs[0].status}` : 'none'

  if (selection.kind === 'geometry') return <GeometryWorkspace setup={setup} reloadKey={reloadKey} />
  if (selection.kind === 'files') return <CaseFilesView path={selection.path} />
  if (selection.kind === 'model') return <CaseModelView />
  if (selection.kind === 'learn') return <LearnView />
  if (selection.kind === 'shapes') return <GeometryStudio />

  if (selection.kind === 'setup') {
    const patch = selection.itemId.startsWith('bc:') ? selection.itemId.slice(3) : null
    return (
      <>
        <SetupInspector itemId={selection.itemId} setup={setup} />
        <main className="relative min-w-0 flex-1">
          <GeometryViewport highlight={patch} reloadKey={reloadKey} boundaryKeys={boundaryKeys(setup)} />
          {patch && <span className="pop pointer-events-none absolute left-3 top-3 z-10 px-2.5 py-1.5 text-[12.5px] text-ink-2">Showing <span className="font-medium text-ink">{patchLabel(patch)}</span></span>}
        </main>
      </>
    )
  }

  if (selection.kind === 'run') {
    const record = runs.find((run) => run.id === selection.runId)
      ?? (selection.runId === currentRunId ? { id: currentRunId, startedAt: new Date().toISOString(), status: runStatus === 'running' ? 'running' as const : 'failed' as const, exits: [] } : undefined)
    if (!record) return <main className="min-w-0 flex-1"><Loading label="Loading the run" /></main>
    const live = record.id === currentRunId && runStatus === 'running'
    const status = live ? 'running' : record.status
    const view = selection.view === 'fields' && !hasFields(status) ? 'log' : selection.view
    const header = <RunHeader run={record} view={view} />
    if (view === 'fields') return <ResultsWorkspace key={record.id} header={header} title={runLabel(runs, record)} />
    return (
      <main className="flex min-w-0 flex-1 flex-col">
        {header}
        <div className="min-h-0 flex-1">
          {view === 'log' ? <LogView /> : view === 'convergence' ? <ConvergenceView /> : <CommandsView runId={record.id} />}
        </div>
      </main>
    )
  }

  return (
    <main className="min-w-0 flex-1">
      <EmptyState
        title={setup.sections.length ? 'Pick something on the left' : 'No case yet'}
        action={!assistantOpen && <Button variant="primary" onClick={onOpenAssistant}><MessageSquare size={15} /> Open the assistant</Button>}
      >
        {setup.sections.length
          ? 'Setup shows the case as forms, Case files shows every dictionary, and each run keeps its own fields, residuals and log.'
          : 'Describe the simulation to the assistant. It writes the OpenFOAM case, and the setup appears on the left as it does.'}
      </EmptyState>
    </main>
  )
}
