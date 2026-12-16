import { useState } from 'react'
import { ChevronDown, ChevronRight, Download, FileText, LifeBuoy, MessageSquare, PanelLeft, Save, Settings } from 'lucide-react'
import { useWorkbenchStore } from '@/store/useWorkbenchStore'
import { Button, IconButton, Mark, Spinner, ViridisBand } from '@/components/ui/primitives'
import { cn } from '@/lib/cn'
import { PreviewBadge } from '@/components/ui/PreviewBadge'

function ExportMenu({ onExport, onSupport, onReport }: { onExport: () => void; onSupport: () => void; onReport?: () => void }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="relative">
      <Button variant="ghost" size="sm" className="font-normal text-ink-3" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        Export <ChevronDown size={14} />
      </Button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="pop ofs-pop-in absolute right-0 z-40 mt-1 w-64 py-1" role="menu">
            <button type="button" role="menuitem" className="flex w-full items-start gap-2.5 px-3 py-2 text-left hover:bg-wash" onClick={() => { setOpen(false); onExport() }}>
              <Download size={15} className="mt-0.5 shrink-0 text-ink-3" />
              <span><span className="block text-[13.5px]">Export project</span><span className="block text-[12px] text-ink-3">Case files, chat and runs as one JSON file</span></span>
            </button>
            <button type="button" role="menuitem" disabled={!onReport} className="flex w-full items-start gap-2.5 px-3 py-2 text-left hover:bg-wash disabled:opacity-50 disabled:hover:bg-transparent" onClick={() => { setOpen(false); onReport?.() }}>
              <FileText size={15} className="mt-0.5 shrink-0 text-ink-3" />
              <span><span className="block text-[13.5px]">Run report</span><span className="block text-[12px] text-ink-3">{onReport ? 'Setup, checks, residuals and forces of the latest run, as a web page' : 'Run the simulation first'}</span></span>
            </button>
            <button type="button" role="menuitem" className="flex w-full items-start gap-2.5 px-3 py-2 text-left hover:bg-wash" onClick={() => { setOpen(false); onSupport() }}>
              <LifeBuoy size={15} className="mt-0.5 shrink-0 text-ink-3" />
              <span><span className="block text-[13.5px]">Support bundle</span><span className="block text-[12px] text-ink-3">Project, chat and commands with known credentials redacted. Review before sharing.</span></span>
            </button>
          </div>
        </>
      )}
    </div>
  )
}

export function TopBar({ projectName, solver, onHome, onRename, onExport, onSupport, onReport, onSettings, onSaveAll, dirtyCount, saving, status, assistantOpen, onToggleAssistant }: {
  projectName: string
  solver?: string
  onHome: () => void
  onRename?: (name: string) => Promise<void>
  onExport?: () => void
  onSupport?: () => void
  /** Download the latest run's report; missing until there is a finished run. */
  onReport?: () => void
  onSettings: () => void
  onSaveAll?: () => void
  dirtyCount: number
  saving?: boolean
  status?: { text: string; tone: 'quiet' | 'bad' | 'primary' }
  assistantOpen: boolean
  onToggleAssistant: () => void
}) {
  const inspectorOpen = useWorkbenchStore((s) => s.inspectorOpen)
  const toggleInspector = useWorkbenchStore((s) => s.toggleInspector)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(projectName)
  const [busy, setBusy] = useState(false)

  const commitRename = async () => {
    const name = draft.trim()
    if (!onRename || !name || name === projectName) { setEditing(false); return }
    setBusy(true)
    try { await onRename(name); setEditing(false) } catch { /* the workbench reports the error */ } finally { setBusy(false) }
  }

  return (
    <header className="app-drag shrink-0">
      <ViridisBand className="h-[3px]" />
      <div className="flex h-[52px] items-center gap-3 border-b pl-4 pr-2 text-[13px]">
        <span className="titlebar-inset titlebar-inset--start" aria-hidden />
        <button type="button" className="-ml-[5px] flex h-9 w-9 shrink-0 items-center justify-center transition-colors hover:bg-wash" onClick={onHome} title="All projects" aria-label="All projects"><Mark size={26} /></button>
        <IconButton label={inspectorOpen ? 'Hide the side panel' : 'Show the side panel'} aria-pressed={inspectorOpen} onClick={toggleInspector}
          className={inspectorOpen ? 'bg-wash text-ink' : 'text-ink-3'}><PanelLeft size={16} /></IconButton>
        <nav className="flex min-w-0 items-center gap-2" aria-label="Breadcrumb">
          <button type="button" className="shrink-0 text-ink-3 transition-colors hover:text-ink" onClick={onHome}>Projects</button>
          <ChevronRight size={13} className="shrink-0 text-ink-3" />
          {editing ? (
            <form className="flex items-center gap-2" onSubmit={(event) => { event.preventDefault(); void commitRename() }}>
              <input
                autoFocus maxLength={120} value={draft} aria-label="Project name" disabled={busy}
                className="field-input h-8 w-[280px] text-[14px]"
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => { if (event.key === 'Escape') setEditing(false) }}
                onBlur={() => void commitRename()}
              />
              {busy && <Spinner size={14} className="text-ink-3" />}
            </form>
          ) : (
            <h1
              className={cn('t-title truncate text-[15px]', onRename && 'cursor-text hover:bg-wash')}
              aria-current="page" title={onRename ? 'Rename project' : undefined}
              onClick={() => { if (onRename) { setDraft(projectName); setEditing(true) } }}
            >
              {projectName}
            </h1>
          )}
          {/* Solver modules are camelCase identifiers; keep their case instead of the Tag's capitals. */}
          {solver && <span className="hidden shrink-0 bg-wash px-1.5 py-0.5 font-mono text-[11.5px] text-ink-2 lg:block" title="Solver module from system/controlDict">{solver}</span>}
        </nav>
        <div className="flex-1" />
        <PreviewBadge className="hidden md:inline-flex" />
        {status && <span className={cn('hidden items-center gap-2 whitespace-nowrap md:flex', status.tone === 'bad' ? 'text-bad' : status.tone === 'primary' ? 'text-primary-ink' : 'text-ink-3')}>{status.tone === 'primary' && <Spinner size={13} />}{status.text}</span>}
        {dirtyCount > 0 && onSaveAll && (
          <Button variant="outline" size="sm" onClick={onSaveAll} disabled={saving} title="Save every edited file">
            {saving ? <Spinner size={13} /> : <Save size={13} />} Save {dirtyCount} {dirtyCount === 1 ? 'file' : 'files'}
          </Button>
        )}
        {onExport && onSupport && <ExportMenu onExport={onExport} onSupport={onSupport} {...(onReport ? { onReport } : {})} />}
        <IconButton label="Settings" onClick={onSettings}><Settings size={16} /></IconButton>
        <Button variant="ghost" size="sm" className={cn('font-normal', assistantOpen ? 'bg-wash text-ink' : 'text-ink-3')} aria-pressed={assistantOpen} onClick={onToggleAssistant} title={assistantOpen ? 'Hide the assistant' : 'Show the assistant'}>
          <MessageSquare size={14} /> Assistant
        </Button>
        <span className="titlebar-inset titlebar-inset--end" aria-hidden />
      </div>
    </header>
  )
}
