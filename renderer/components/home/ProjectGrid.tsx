import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, Plus, Settings as SettingsIcon, Trash2, Upload } from 'lucide-react'
import * as api from '@/lib/api'
import { navigate } from '@/lib/router'
import { useDialogFocus } from '@/hooks/useDialogFocus'
import { cn } from '@/lib/cn'
import { Button, Notice, Readout, Spinner, ViridisBand, Wordmark, pad2 } from '@/components/ui/primitives'

interface Props {
  onOpenSettings: () => void
  inspectMode?: boolean
  onOpenSetup: () => void
}

const STATUS: Record<api.ProjectMeta['status'], { label: string; mark: string }> = {
  idle: { label: 'new', mark: 'bg-ink-4' },
  draft: { label: 'draft', mark: 'bg-ink-4' },
  generating: { label: 'writing the case', mark: 'bg-v2' },
  running: { label: 'running', mark: 'bg-v2' },
  ready: { label: 'ready to run', mark: 'bg-v2' },
  done: { label: 'solved', mark: 'bg-ok' },
  error: { label: 'failed', mark: 'bg-bad' },
  'needs-input': { label: 'needs input', mark: 'bg-warn' },
  unvalidated: { label: 'unvalidated', mark: 'bg-warn' },
  'validation-failed': { label: 'validation failed', mark: 'bg-bad' },
  interrupted: { label: 'interrupted', mark: 'bg-warn' },
}

/** The results capture the workbench saved for this project, or a quiet placeholder. */
function ProjectThumbnail({ id, capturedAt }: { id: string; capturedAt?: string }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!capturedAt) { setUrl(null); return }
    const controller = new AbortController()
    let objectUrl: string | null = null
    api.getThumbnail(id, controller.signal)
      .then((blob) => { if (blob && !controller.signal.aborted) { objectUrl = URL.createObjectURL(blob); setUrl(objectUrl) } })
      .catch(() => { if (!controller.signal.aborted) setUrl(null) })
    return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl) }
  }, [id, capturedAt])
  if (!url) return <div className="flex h-full items-center justify-center font-mono text-[12px] text-ink-4">no results yet</div>
  return <img src={url} alt="" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
}

export function ProjectGrid({ onOpenSettings, inspectMode, onOpenSetup }: Props) {
  const [projects, setProjects] = useState<api.ProjectMeta[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [prompt, setPrompt] = useState('')
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const deleteDialog = useRef<HTMLDivElement>(null)
  const importInput = useRef<HTMLInputElement>(null)
  useDialogFocus(deleteDialog, !!confirmDelete, () => { if (!busy) setConfirmDelete(null) })

  const refresh = async () => {
    setLoading(true)
    try {
      setProjects(await api.listProjects())
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void refresh()
  }, [])

  const onCreate = async () => {
    if (!name.trim() || busy) return
    setBusy(true)
    try {
      const p = await api.createProject(name.trim(), prompt.trim())
      setName('')
      setPrompt('')
      setCreating(false)
      navigate({ name: 'project', id: p.id })
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally { setBusy(false) }
  }

  const onStarter = async (starter: 'cavity' | 'solved-cavity' = 'cavity') => {
    if (busy) return
    setBusy(true); setError(null)
    try { const p = await api.createProject(starter === 'cavity' ? 'Lid-driven cavity · Re 100' : 'Cavity example (reference data)', '', starter); navigate({ name: 'project', id: p.id }) }
    catch (err) { setError(err instanceof Error ? err.message : String(err)) }
    finally { setBusy(false) }
  }

  const onImport = async (file: File | undefined) => {
    if (!file || busy) return
    setBusy(true); setError(null)
    try {
      const project = await api.importProject(file)
      navigate({ name: 'project', id: project.id })
    } catch (err) { setError(err instanceof Error ? err.message : String(err)) }
    finally { setBusy(false); if (importInput.current) importInput.current.value = '' }
  }

  const onDelete = async (id: string) => {
    if (busy) return
    setBusy(true); setError(null)
    try {
      await api.deleteProject(id)
      setConfirmDelete(null)
      await refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally { setBusy(false) }
  }

  const cancelCreate = () => { setCreating(false); setName(''); setPrompt('') }
  const showStarter = !loading && (projects.length === 0 || !!inspectMode)

  return (
    <div className="flex h-full flex-col bg-paper text-ink">
      <div className="app-drag shrink-0">
        <ViridisBand className="h-[3px]" />
        <header className="flex h-[52px] items-center gap-5 border-b px-5">
          <span className="titlebar-inset titlebar-inset--start -mr-5" aria-hidden />
          <Wordmark />
          <div className="flex-1" />
          <Button variant="ghost" size="sm" className="font-normal text-ink-3" onClick={onOpenSettings}><SettingsIcon size={15} /> Settings</Button>
          <span className="titlebar-inset titlebar-inset--end -ml-5" aria-hidden />
        </header>
      </div>

      {confirmDelete && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4">
          <div ref={deleteDialog} role="dialog" aria-modal="true" aria-labelledby="delete-project-title" className="pop w-full max-w-md p-6">
            <p className="t-eyebrow">Move to trash</p>
            <h2 id="delete-project-title" className="t-title mt-2 text-[20px]">{projects.find((p) => p.id === confirmDelete)?.name}</h2>
            <p className="mt-3 text-[13.5px] leading-relaxed text-ink-2">This removes the project from the list. Its files stay in the app's project trash for manual recovery. Export a copy first if you want a portable backup.</p>
            {error && <Notice tone="error" className="mt-4">{error}</Notice>}
            <div className="mt-6 flex justify-end gap-2">
              <Button disabled={busy} onClick={() => setConfirmDelete(null)}>Keep project</Button>
              <Button variant="danger" disabled={busy} onClick={() => void onDelete(confirmDelete)}>{busy ? <><Spinner size={14} /> Moving</> : 'Move to trash'}</Button>
            </div>
          </div>
        </div>
      )}

      <main className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[1240px] px-6 pb-16 pt-12 sm:px-10">
          {inspectMode && (
            <Notice tone="warning" className="mb-8 flex items-center justify-between gap-3">
              <span>Inspect mode. Setup is incomplete, so the assistant and runs are off.</span>
              <Button size="xs" onClick={onOpenSetup}>Open setup</Button>
            </Notice>
          )}

          <p className="t-eyebrow">OpenFOAM 13 · on this computer</p>
          <div className="mt-3 flex flex-wrap items-end justify-between gap-x-10 gap-y-4">
            <h1 className="t-display text-[52px]">Projects</h1>
            <div className="flex items-center gap-2 pb-1.5">
              <input ref={importInput} type="file" accept=".json,application/json" className="hidden" aria-label="Choose project export" onChange={(e) => void onImport(e.target.files?.[0])} />
              <Button disabled={busy} onClick={() => importInput.current?.click()}><Upload size={15} /> Import</Button>
              <Button variant="primary" onClick={() => setCreating(true)}><Plus size={15} /> New project</Button>
            </div>
          </div>
          <p className="mt-3 max-w-[560px] text-[15px] leading-relaxed text-ink-2">
            Describe a flow in plain English. The assistant writes the case, you review it as forms or as files, and every run keeps its fields, residuals and log.
          </p>

          {error && !confirmDelete && (
            <Notice tone="error" className="mt-8 flex items-center justify-between gap-3">
              <span>{error}</span>
              <Button size="xs" onClick={() => void refresh()}>Retry</Button>
            </Notice>
          )}

          {creating && (
            <section className="mt-10 border-t pt-8" aria-labelledby="new-project-title">
              <p className="t-eyebrow">New project</p>
              <h2 id="new-project-title" className="t-title mt-2 text-[24px]">Describe the simulation</h2>
              <div className="mt-6 grid max-w-[720px] gap-5">
                <label className="grid gap-1.5">
                  <span className="text-[13px] text-ink-2">Name</span>
                  <input autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void onCreate(); if (e.key === 'Escape') cancelCreate() }} placeholder="Lid-driven cavity" className="field-input text-[14px]" />
                </label>
                <label className="grid gap-1.5">
                  <span className="text-[13px] text-ink-2">What should it simulate? <span className="text-ink-4">Optional</span></span>
                  <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Water at 2 m/s through a 90° pipe bend, 50 mm diameter, turbulent, steady" rows={4} className="field-input h-auto resize-y py-2.5 text-[14px] leading-relaxed" />
                  <span className="text-[12.5px] text-ink-3">The assistant starts writing the case as soon as the project opens.</span>
                </label>
                <div className="flex gap-2">
                  <Button variant="primary" onClick={() => void onCreate()} disabled={!name.trim() || busy}>{busy ? <><Spinner size={14} /> Creating</> : 'Create project'}</Button>
                  <Button onClick={cancelCreate}>Cancel</Button>
                </div>
              </div>
            </section>
          )}

          {showStarter && (
            <section className="mt-10 grid gap-10 border-t pt-10 lg:grid-cols-[1.3fr_1fr]">
              <div>
                <p className="t-eyebrow">Your first simulation</p>
                <h2 className="t-title mt-2 text-[28px]">From a case to a flow field.</h2>
                <p className="mt-3 max-w-lg text-[14.5px] leading-relaxed text-ink-2">Start with a small, editable lid-driven cavity. Review the inputs, check the mesh, solve locally, then look at the velocity and the residuals.</p>
                <div className="mt-6 flex flex-wrap items-center gap-3">
                  <Button variant="primary" size="lg" disabled={busy} onClick={() => void onStarter()}>{busy ? <><Spinner size={15} /> Creating the case</> : 'Start the cavity'}</Button>
                  <Button variant="ghost" disabled={busy} onClick={() => void onStarter('solved-cavity')}>Inspect the solved example</Button>
                </div>
                <p className="mt-3 text-[12.5px] text-ink-3">The cavity writes case files locally, with no AI request. The solved example is reference data and runs nothing.</p>
              </div>
              <div className="bg-wash p-6">
                <p className="t-eyebrow">Simulation brief</p>
                <div className="mt-3">
                  <Readout label="Physics" value="Laminar, incompressible" />
                  <Readout label="Reynolds number" value="100" />
                  <Readout label="Geometry" value="Square cavity, 2D" />
                  <Readout label="Boundaries" value="Moving lid, fixed walls" />
                </div>
                <p className="mt-4 text-[12.5px] leading-relaxed text-ink-3">This alpha demonstrates OpenFOAM 13 setup and execution. Check benchmark evidence before drawing engineering conclusions; other physics are experimental.</p>
              </div>
            </section>
          )}

          {loading && <div className="mt-12 flex items-center gap-3 text-ink-3"><Spinner /> Loading projects</div>}

          {!loading && projects.length > 0 && (
            <ul className="mt-10 grid gap-x-8 gap-y-12 border-t pt-10 sm:grid-cols-2 lg:grid-cols-3">
              {projects.map((p, index) => {
                const status = STATUS[p.status] ?? STATUS.idle
                return (
                  <li
                    key={p.id}
                    role="link"
                    tabIndex={0}
                    aria-label={`Open ${p.name}`}
                    onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); navigate({ name: 'project', id: p.id }) } }}
                    onClick={() => navigate({ name: 'project', id: p.id })}
                    className="group relative flex cursor-pointer flex-col outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-4"
                  >
                    <div className="relative aspect-[16/10] w-full overflow-hidden bg-wash">
                      <ProjectThumbnail id={p.id} capturedAt={p.thumbnailAt} />
                      <span className="absolute left-0 top-0 bg-paper px-2.5 py-1.5 font-mono text-[12px] font-medium">{pad2(index + 1)}</span>
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); setConfirmDelete(p.id) }}
                        aria-label={`Delete ${p.name}`}
                        title="Move to trash"
                        className="absolute right-0 top-0 flex h-8 w-8 items-center justify-center bg-paper text-ink-3 opacity-0 transition-opacity hover:text-bad focus-visible:opacity-100 group-hover:opacity-100"
                      >
                        <Trash2 size={14} />
                      </button>
                      <span className="absolute bottom-0 right-0 flex h-9 w-9 translate-y-full items-center justify-center bg-ink text-white transition-transform group-hover:translate-y-0" aria-hidden><ArrowUpRight size={17} /></span>
                      <span className="absolute inset-x-0 bottom-0 h-[3px] origin-left scale-x-0 bg-primary transition-transform duration-300 group-hover:scale-x-100" aria-hidden />
                    </div>
                    <div className="mt-4 flex items-center gap-3">
                      <span className="t-eyebrow truncate">{p.example ? 'Reference data' : 'Case'} · {new Date(p.createdAt).toLocaleDateString()}</span>
                      <span className="h-px flex-1 bg-line" />
                    </div>
                    <h3 className="t-title mt-2 text-[21px] decoration-primary decoration-2 underline-offset-4 group-hover:underline">{p.name}</h3>
                    <p className={cn('mt-1.5 line-clamp-3 text-[13.5px] leading-relaxed', p.prompt ? 'text-ink-2' : 'text-ink-4')}>{p.prompt || 'No description.'}</p>
                    <p className="mt-3 flex items-center gap-2 font-mono text-[11.5px] text-ink-3">
                      <span className={cn('h-2 w-2', status.mark)} /> {status.label}
                      {(p.status === 'generating' || p.status === 'running') && <Spinner size={11} />}
                    </p>
                  </li>
                )
              })}
            </ul>
          )}

          {!loading && projects.length === 0 && !creating && !showStarter && (
            <p className="mt-10 border-t pt-10 text-ink-3">Your projects appear here.</p>
          )}
        </div>
      </main>
    </div>
  )
}
