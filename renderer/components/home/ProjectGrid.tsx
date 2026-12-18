import { useEffect, useRef, useState } from 'react'
import { Plus, Search, Settings as SettingsIcon, Trash2, Upload } from 'lucide-react'
import * as api from '@/lib/api'
import { navigate } from '@/lib/router'
import { useDialogFocus } from '@/hooks/useDialogFocus'
import { cn } from '@/lib/cn'
import { Button, IconButton, Notice, Spinner, ViridisBand, Wordmark, timeAgo } from '@/components/ui/primitives'
import { PreviewBadge } from '@/components/ui/PreviewBadge'
import { NewProjectDialog } from './NewProjectDialog'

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
  if (!url) return <div className="flex h-full items-center justify-center text-[12.5px] text-ink-4">No results yet</div>
  return <img src={url} alt="" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
}

export function ProjectGrid({ onOpenSettings, inspectMode, onOpenSetup }: Props) {
  const [projects, setProjects] = useState<api.ProjectMeta[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [creating, setCreating] = useState(false)
  const [query, setQuery] = useState('')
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

  // ⌘N / Ctrl+N opens the new-project dialog, as in most document apps.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'n') { e.preventDefault(); setCreating(true) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const onSolvedExample = async () => {
    if (busy) return
    setBusy(true); setError(null)
    try { const p = await api.createProject('Cavity example (reference data)', '', 'solved-cavity'); navigate({ name: 'project', id: p.id }) }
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

  const needle = query.trim().toLowerCase()
  const shown = needle ? projects.filter((p) => `${p.name} ${p.prompt}`.toLowerCase().includes(needle)) : projects

  return (
    <div className="flex h-full flex-col bg-paper text-ink">
      <div className="app-drag shrink-0">
        <ViridisBand className="h-[3px]" />
        <header className="flex h-[52px] items-center gap-2 border-b px-5">
          <span className="titlebar-inset titlebar-inset--start -mr-2" aria-hidden />
          <Wordmark />
          <div className="flex-1" />
          <PreviewBadge />
          <input ref={importInput} type="file" accept=".json,application/json" className="hidden" aria-label="Choose project export" onChange={(e) => void onImport(e.target.files?.[0])} />
          <Button variant="ghost" size="sm" className="font-normal text-ink-3" disabled={busy} onClick={() => importInput.current?.click()} title="Open a project exported from OpenFOAM Studio"><Upload size={15} /> Import</Button>
          <IconButton label="Settings" onClick={onOpenSettings}><SettingsIcon size={16} /></IconButton>
          <Button variant="primary" size="sm" className="ml-1" onClick={() => setCreating(true)} title="New simulation (⌘N)"><Plus size={15} /> New simulation</Button>
          <span className="titlebar-inset titlebar-inset--end -ml-2" aria-hidden />
        </header>
      </div>

      <NewProjectDialog open={creating} onClose={() => setCreating(false)} assistantReady={!inspectMode} />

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
        <div className="mx-auto max-w-[1240px] px-6 pb-16 pt-6 sm:px-8">
          {inspectMode && (
            <Notice tone="warning" className="mb-6 flex items-center justify-between gap-3">
              <span>Inspect mode. Setup is incomplete, so the assistant and runs are off.</span>
              <Button size="xs" onClick={onOpenSetup}>Open setup</Button>
            </Notice>
          )}

          {error && !confirmDelete && (
            <Notice tone="error" className="mb-6 flex items-center justify-between gap-3">
              <span>{error}</span>
              <Button size="xs" onClick={() => void refresh()}>Retry</Button>
            </Notice>
          )}

          {loading && projects.length === 0 && <div className="mt-16 flex items-center justify-center gap-3 text-ink-3"><Spinner /> Loading projects</div>}

          {!loading && projects.length === 0 && !error && (
            <div className="mx-auto mt-[12vh] max-w-[440px] text-center">
              <h1 className="t-title text-[22px]">Start your first simulation</h1>
              <p className="mt-2 text-[14px] leading-relaxed text-ink-2">
                Describe a flow in plain English. The assistant writes the OpenFOAM case, you check it, and every run keeps its fields, residuals and log.
              </p>
              <div className="mt-6 flex justify-center gap-2">
                <Button variant="primary" onClick={() => setCreating(true)}><Plus size={15} /> New simulation</Button>
                <Button disabled={busy} onClick={() => void onSolvedExample()}>{busy ? <Spinner size={14} /> : null} Open a solved example</Button>
              </div>
            </div>
          )}

          {projects.length > 0 && (
            <>
              <div className="flex items-center gap-3">
                <h1 className="text-[15px] font-semibold">Projects</h1>
                <span className="font-mono text-[12px] text-ink-4">{projects.length}</span>
                <div className="flex-1" />
                <label className="relative block w-full max-w-[260px]">
                  <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-4" aria-hidden />
                  <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search projects" aria-label="Search projects" className="field-input h-8 pl-8 text-[13px]" />
                </label>
              </div>

              {shown.length === 0 && <p className="mt-10 text-center text-[13.5px] text-ink-3">No project matches “{query.trim()}”.</p>}

              <ul className="mt-5 grid gap-x-6 gap-y-8 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {shown.map((p) => {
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
                      <div className="relative aspect-[16/10] w-full overflow-hidden border bg-wash transition-colors group-hover:border-primary">
                        <ProjectThumbnail id={p.id} capturedAt={p.thumbnailAt} />
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); setConfirmDelete(p.id) }}
                          aria-label={`Delete ${p.name}`}
                          title="Move to trash"
                          className="absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center bg-paper/90 text-ink-3 opacity-0 transition-opacity hover:text-bad focus-visible:opacity-100 group-hover:opacity-100"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                      <h3 className="mt-3 truncate text-[14.5px] font-medium">{p.name}</h3>
                      <p className="mt-1 flex items-center gap-2 text-[12.5px] text-ink-3">
                        <span className={cn('h-2 w-2 shrink-0', status.mark)} aria-hidden />
                        <span className="truncate">{p.example ? 'Reference data' : status.label}</span>
                        {(p.status === 'generating' || p.status === 'running') && <Spinner size={11} />}
                        <span className="ml-auto shrink-0 text-ink-4" title={new Date(p.createdAt).toLocaleString()}>{timeAgo(p.createdAt)}</span>
                      </p>
                    </li>
                  )
                })}
              </ul>
            </>
          )}
        </div>
      </main>
    </div>
  )
}
