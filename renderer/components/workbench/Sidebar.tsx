import type { ReactNode } from 'react'
import { BookOpen, Box, FileCode, Play, Shapes, SlidersHorizontal, Square } from 'lucide-react'
import { SECTION_LABELS } from '@/lib/foam/deriveSetup'
import { retryCaseTexts, type SetupState } from '@/hooks/useSetup'
import * as api from '@/lib/api'
import { useEditorStore, isDirty } from '@/store/useEditorStore'
import { useRunsStore } from '@/store/useRunsStore'
import { useCaseModelStore } from '@/store/useCaseModelStore'
import { usesShapeBuilder } from '@/lib/newProject'
import { runLabel, useWorkbenchStore, type Selection } from '@/store/useWorkbenchStore'
import { Button, ChangedMark, Notice, Tag, formatDuration } from '@/components/ui/primitives'
import { cn } from '@/lib/cn'
import { ItemIcon, StatusBlock, statusText } from './icons'

export interface RunAction {
  kind: 'run' | 'stop' | 'busy' | 'disabled'
  label: string
  reason?: string
}

function Group({ label, step, action, children }: { label: string; step?: number; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="pb-3">
      <div className="flex h-9 items-end justify-between px-4 pb-1.5">
        <h2 className="t-eyebrow flex items-center gap-2">
          {step !== undefined && <span className="inline-flex h-4 min-w-4 items-center justify-center bg-wash-2 px-1 font-mono text-[10.5px] text-ink-2" aria-hidden>{step}</span>}
          {label}
        </h2>
        {action}
      </div>
      {children}
    </section>
  )
}

function Row({ icon, label, selected, onClick, trailing, indent, title }: {
  icon?: ReactNode; label: ReactNode; selected?: boolean; onClick: () => void; trailing?: ReactNode; indent?: boolean; title?: string
}) {
  return (
    <div className={cn('group relative flex h-8 items-center', selected ? 'bg-primary-tint' : 'hover:bg-wash')}>
      {selected && <span className="absolute inset-y-0 left-0 w-[3px] bg-primary" />}
      <button type="button" title={title} aria-current={selected ? 'true' : undefined} onClick={onClick} className={cn('flex h-full min-w-0 flex-1 items-center gap-2.5 pr-2 text-left text-[13.5px]', indent ? 'pl-9' : 'pl-4', selected && 'font-medium')}>
        {icon && <span className={cn('flex w-4 shrink-0 justify-center', selected ? 'text-primary-ink' : 'text-ink-3')}>{icon}</span>}
        <span className="truncate">{label}</span>
      </button>
      {trailing && <span className="flex shrink-0 items-center pr-3">{trailing}</span>}
    </div>
  )
}

function runDetail(run: api.RunRecord): string | null {
  if (run.status === 'running') return 'Running'
  if (run.status === 'success' && run.finishedAt) return formatDuration(Date.parse(run.finishedAt) - Date.parse(run.startedAt))
  if (run.status === 'reference') return null
  return statusText(run.status)
}

export function Sidebar({ setup, action, onAction, meshAction, onMesh, explanation, errors, notes = [] }: {
  setup: SetupState
  action: RunAction
  onAction: () => void
  /** Mesh only (blockMesh + checkMesh + export), offered beside Run. */
  meshAction?: RunAction
  onMesh?: () => void
  explanation?: string
  errors: string[]
  /** Information about the last run that is not an error (shown above the Run button). */
  notes?: string[]
}) {
  const selection = useWorkbenchStore((s) => s.selection)
  const select = useWorkbenchStore((s) => s.select)
  const runs = useWorkbenchStore((s) => s.runs)
  const runsError = useWorkbenchStore((s) => s.runsError)
  const anyDirty = useEditorStore((s) => s.tabs.some(isDirty))
  const liveRunId = useRunsStore((s) => s.currentRunId)
  const liveStatus = useRunsStore((s) => s.status)
  const selectedItem = selection.kind === 'setup' ? selection.itemId : null
  // Wind-tunnel and pipe cases are built from parts and the Quick setup form;
  // box cases (cavity, dam break, assistant-written) come from their files alone.
  const shapeCase = useCaseModelStore((s) => usesShapeBuilder(s.model))
  // Mesh settings (blockMeshDict) live with the mesh they make, not under Setup.
  const meshItems = setup.sections.filter((section) => section.node === 'mesh').flatMap((section) => section.items)

  // Mark items by their own fields; a file edit outside the forms shows on Case files.
  const itemChanged = (fieldIds: string[]) => fieldIds.some((id) => setup.changed.has(id))
  const fieldIdsOf = (itemId: string) => setup.sections.flatMap((s) => s.items).find((i) => i.id === itemId)?.groups.flatMap((g) => g.fields.map((f) => f.id)) ?? []

  const ordered = [...runs].reverse()
  const liveMissing = liveStatus === 'running' && liveRunId && !runs.some((run) => run.id === liveRunId)

  const openRun = (run: api.RunRecord) => {
    if (selection.kind === 'run' && selection.runId === run.id) return
    const view: Selection = { kind: 'run', runId: run.id, view: run.status === 'success' || run.status === 'reference' ? 'fields' : 'log' }
    select(view)
  }

  return (
    <nav className="flex h-full w-[256px] shrink-0 flex-col border-r bg-paper" aria-label="Case">
      <div className="min-h-0 flex-1 overflow-y-auto pt-2">
        {shapeCase && (
          <div className="pb-1 pt-1">
            <Row icon={<SlidersHorizontal size={15} strokeWidth={1.75} />} label="Quick setup" title="Fluid, speed, physics and mesh in one form; the case files are written from it" selected={selection.kind === 'model'} onClick={() => select({ kind: 'model' })} />
          </div>
        )}

        <Group label="Geometry" step={1}>
          {shapeCase && <Row icon={<Shapes size={15} strokeWidth={1.75} />} label="Shapes" title="Build the body from boxes, cylinders and spheres" selected={selection.kind === 'shapes'} onClick={() => select({ kind: 'shapes' })} />}
          <Row icon={<Box size={15} strokeWidth={1.75} />} label="Mesh" title="The mesh and its named boundaries (patches)" selected={selection.kind === 'geometry'} onClick={() => select({ kind: 'geometry' })} />
          {meshItems.map((item) => (
            <Row
              key={item.id} icon={<ItemIcon icon={item.icon} />} label={meshItems.length === 1 ? 'Mesh settings' : item.label} selected={selectedItem === item.id}
              onClick={() => select({ kind: 'setup', itemId: item.id })} trailing={itemChanged(fieldIdsOf(item.id)) && <ChangedMark />}
            />
          ))}
        </Group>

        <Group label="Setup" step={2}>
          {setup.sections.length === 0 && (setup.error && !setup.loading ? (
            <p className="px-4 pb-1 text-[12.5px] leading-snug text-ink-3">
              Could not read the case files: {setup.error}.{' '}
              <button type="button" className="font-medium text-ink underline underline-offset-2" onClick={retryCaseTexts}>Retry</button>
            </p>
          ) : (
            <p className="px-4 pb-1 text-[12.5px] leading-snug text-ink-3">{setup.loading ? 'Reading case files…' : 'No case yet. Describe the simulation to the assistant and its settings appear here.'}</p>
          ))}
          {setup.sections.filter((section) => section.node !== 'mesh').map((section) => {
            const single = section.items.length === 1 && section.node !== 'boundaryConditions' && section.node !== 'materials'
            if (single) {
              const item = section.items[0]!
              return (
                <Row
                  key={section.node} icon={<ItemIcon icon={item.icon} />} label={SECTION_LABELS[section.node]} selected={selectedItem === item.id}
                  onClick={() => select({ kind: 'setup', itemId: item.id })} trailing={itemChanged(fieldIdsOf(item.id)) && <ChangedMark />}
                />
              )
            }
            return (
              <div key={section.node}>
                <div className="flex h-8 items-center pl-4 text-[13.5px] text-ink-3">{SECTION_LABELS[section.node]}</div>
                {section.items.map((item) => (
                  <Row
                    key={item.id} indent icon={<ItemIcon icon={item.icon} />} label={item.label} selected={selectedItem === item.id}
                    onClick={() => select({ kind: 'setup', itemId: item.id })} trailing={itemChanged(fieldIdsOf(item.id)) && <ChangedMark />}
                  />
                ))}
              </div>
            )
          })}
        </Group>

        <Group label="Runs and results" step={3} action={runs.length > 0 ? <span className="font-mono text-[11px] text-ink-4">{runs.filter((run) => run.status !== 'reference').length}</span> : undefined}>
          {runsError && <p className="px-4 text-[12.5px] text-bad">{runsError}</p>}
          {ordered.length === 0 && !liveMissing && <p className="px-4 text-[12.5px] leading-snug text-ink-3">No runs yet.</p>}
          {ordered.map((run) => {
            const selected = selection.kind === 'run' && selection.runId === run.id
            const detail = runDetail(run)
            const live = run.id === liveRunId && liveStatus === 'running'
            return (
              <div key={run.id} className="relative">
                <Row
                  icon={<StatusBlock status={live ? 'running' : run.status} size={15} />} selected={selected} onClick={() => openRun(run)}
                  title={`${run.id} · started ${new Date(run.startedAt).toLocaleString()}`}
                  label={<span className="flex items-center gap-2">{runLabel(runs, run)}{run.status === 'reference' && <Tag>Data</Tag>}</span>}
                  trailing={detail && <span className="font-mono text-[11px] text-ink-3">{detail}</span>}
                />
                {live && (
                  <div className="absolute inset-x-0 bottom-0 h-[2px] overflow-hidden bg-wash-2">
                    <div className="ofs-indeterminate h-full w-1/3 bg-primary" />
                  </div>
                )}
              </div>
            )
          })}
          {liveMissing && (
            <div className="relative">
              <Row icon={<StatusBlock status="running" size={15} />} selected={selection.kind === 'run' && selection.runId === liveRunId} onClick={() => select({ kind: 'run', runId: liveRunId!, view: 'log' })} label="New run" trailing={<span className="font-mono text-[11px] text-ink-3">Starting</span>} />
              <div className="absolute inset-x-0 bottom-0 h-[2px] overflow-hidden bg-wash-2"><div className="ofs-indeterminate h-full w-1/3 bg-primary" /></div>
            </div>
          )}
        </Group>

        <Group label="More">
          <Row
            icon={<FileCode size={15} strokeWidth={1.75} />} label="Case files" title="Every OpenFOAM dictionary in the case, as text"
            selected={selection.kind === 'files'} onClick={() => select({ kind: 'files' })} trailing={anyDirty && <ChangedMark title="Unsaved file edits" />}
          />
          <Row icon={<BookOpen size={15} strokeWidth={1.75} />} label="Guided lessons" selected={selection.kind === 'learn'} onClick={() => select({ kind: 'learn' })} />
        </Group>
      </div>

      <div className="shrink-0 space-y-2.5 border-t p-4">
        {errors.map((error) => <Notice key={error} tone="error">{error}</Notice>)}
        {notes.map((note) => <Notice key={note} tone="info">{note}</Notice>)}
        {action.kind === 'stop' ? (
          <Button variant="danger" className="w-full justify-between" onClick={onAction}>{action.label}<Square size={13} className="fill-current" /></Button>
        ) : (
          <>
            <Button variant="primary" className="w-full justify-between" disabled={action.kind !== 'run'} onClick={onAction} title={action.reason}>
              {action.label}<Play size={14} />
            </Button>
            {meshAction && onMesh && (
              <Button variant="outline" className="w-full justify-between" disabled={meshAction.kind !== 'run'} onClick={onMesh} title={meshAction.reason ?? 'blockMesh and checkMesh only, no solve'}>
                {meshAction.label}<Box size={14} />
              </Button>
            )}
          </>
        )}
        {explanation && <p className="text-[12px] leading-snug text-ink-3">{explanation}</p>}
      </div>
    </nav>
  )
}
