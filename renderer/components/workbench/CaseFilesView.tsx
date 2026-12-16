import { useEffect, useMemo, useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import Editor, { loader, type Monaco } from '@monaco-editor/react'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'
import 'monaco-editor/esm/vs/basic-languages/cpp/cpp.contribution.js'
import editorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker'
import { useProjectStore } from '@/store/useProjectStore'
import { isDirty, useEditorStore } from '@/store/useEditorStore'
import { useWorkbenchStore } from '@/store/useWorkbenchStore'
import { useChatStore } from '@/store/useChatStore'
import { Button, ChangedMark, EmptyState, Loading, Notice, Spinner, Tag } from '@/components/ui/primitives'
import { cn } from '@/lib/cn'
import { Frame } from './Frame'

// Wire Monaco workers via Vite (?worker imports). The base editor worker is
// enough for plain-text dictionaries.
;(self as unknown as { MonacoEnvironment: { getWorker: () => Worker } }).MonacoEnvironment = {
  getWorker: () => new editorWorker(),
}
loader.config({ monaco })

function defineTheme(m: Monaco) {
  m.editor.defineTheme('ofs-light', {
    base: 'vs',
    inherit: true,
    rules: [
      { token: 'comment', foreground: '7d8a8e', fontStyle: 'italic' },
      { token: 'keyword', foreground: '177e7a' },
      { token: 'number', foreground: '3b528b' },
      { token: 'string', foreground: '6b4c9a' },
    ],
    colors: {
      'editor.background': '#ffffff',
      'editor.foreground': '#0e1518',
      'editorLineNumber.foreground': '#b3bdc0',
      'editorLineNumber.activeForeground': '#4a575c',
      'editor.lineHighlightBackground': '#f4f7f7',
      'editor.lineHighlightBorder': '#f4f7f7',
      'editor.selectionBackground': '#cfe7e5',
      'editorCursor.foreground': '#177e7a',
      'editorIndentGuide.background1': '#eaefef',
      'editorGutter.background': '#ffffff',
      'scrollbarSlider.background': '#0e151820',
      'scrollbarSlider.hoverBackground': '#0e151838',
    },
  })
}

const EDITOR_OPTIONS = {
  minimap: { enabled: false },
  fontSize: 13,
  lineHeight: 20,
  fontFamily: '"IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
  scrollBeyondLastLine: false,
  renderLineHighlight: 'line',
  tabSize: 4,
  insertSpaces: true,
  wordWrap: 'off',
  smoothScrolling: true,
  cursorBlinking: 'smooth',
  overviewRulerBorder: false,
  hideCursorInOverviewRuler: true,
  padding: { top: 4 },
} as const

// ── Tree ─────────────────────────────────────────────────────────────────────

interface TreeNode { name: string; path: string; isDir: boolean; children: TreeNode[] }

const PINNED_TOP = ['system', 'constant', '0']

function isTimestepDir(name: string): boolean {
  // Numeric time directories ("0.1", "1", "1.5e-3"), but not "0", the initial conditions.
  return name !== '0' && /^\d+(\.\d+)?(e[+-]?\d+)?$/i.test(name)
}

function buildTree(paths: string[]): TreeNode {
  const root: TreeNode = { name: '', path: '', isDir: true, children: [] }
  for (const p of paths.slice().sort()) {
    const parts = p.split('/').filter(Boolean)
    let node = root
    parts.forEach((part, i) => {
      let child = node.children.find((c) => c.name === part)
      if (!child) {
        child = { name: part, path: parts.slice(0, i + 1).join('/'), isDir: i < parts.length - 1, children: [] }
        node.children.push(child)
      }
      node = child
    })
  }
  const sortRec = (n: TreeNode) => {
    n.children.sort((a, b) => (a.isDir === b.isDir ? a.name.localeCompare(b.name) : a.isDir ? -1 : 1))
    n.children.forEach(sortRec)
  }
  sortRec(root)
  // Pin system/constant/0, group numeric time directories, keep the rest alphabetical.
  const pinned = PINNED_TOP.map((name) => root.children.find((c) => c.name === name)).filter((c): c is TreeNode => Boolean(c))
  const timesteps = root.children.filter((c) => c.isDir && isTimestepDir(c.name))
  const others = root.children.filter((c) => !PINNED_TOP.includes(c.name) && !timesteps.includes(c))
  root.children = [...pinned, ...others]
  if (timesteps.length > 0) root.children.push({ name: `Time output (${timesteps.length})`, path: '__time_output__', isDir: true, children: timesteps })
  return root
}

function TreeRows({ node, depth, expanded, toggle, active, dirty, drafts, onOpen }: {
  node: TreeNode
  depth: number
  expanded: Set<string>
  toggle: (path: string) => void
  active: string | null
  dirty: Set<string>
  drafts: Set<string>
  onOpen: (path: string) => void
}) {
  const pad = { paddingLeft: 20 + depth * 14 }
  if (node.isDir) {
    const open = expanded.has(node.path)
    return (
      <>
        <button type="button" style={pad} onClick={() => toggle(node.path)} className="flex h-8 w-full items-center gap-1.5 pr-3 text-left text-[13px] text-ink-2 hover:bg-wash">
          {open ? <ChevronDown size={13} className="shrink-0 text-ink-3" /> : <ChevronRight size={13} className="shrink-0 text-ink-3" />}
          <span className="truncate">{node.name}</span>
        </button>
        {open && node.children.map((child) => <TreeRows key={child.path} node={child} depth={depth + 1} expanded={expanded} toggle={toggle} active={active} dirty={dirty} drafts={drafts} onOpen={onOpen} />)}
      </>
    )
  }
  const selected = node.path === active
  return (
    <button
      type="button" style={pad} onClick={() => onOpen(node.path)} aria-current={selected ? 'true' : undefined}
      className={cn('relative flex h-8 w-full items-center gap-2 pr-3 text-left font-mono text-[12.5px]', selected ? 'bg-primary-tint text-ink' : 'text-ink-2 hover:bg-wash')}
    >
      {selected && <span className="absolute inset-y-0 left-0 w-[3px] bg-primary" />}
      <span className="w-[13px] shrink-0" />
      <span className="min-w-0 flex-1 truncate">{node.name}</span>
      {drafts.has(node.path) ? <span className="font-sans text-[11.5px] text-ink-3">draft</span> : dirty.has(node.path) && <ChangedMark />}
    </button>
  )
}

// ── View ─────────────────────────────────────────────────────────────────────

/** Case files: the tree in the Inspector column, the open file in the main area. */
export function CaseFilesView({ path }: { path?: string }) {
  const project = useProjectStore((s) => s.project)
  const files = useProjectStore((s) => s.files)
  const loading = useProjectStore((s) => s.loading)
  const error = useProjectStore((s) => s.error)
  const tabs = useEditorStore((s) => s.tabs)
  const openCaseFile = useEditorStore((s) => s.openCaseFile)
  const select = useWorkbenchStore((s) => s.select)
  // While the assistant works it writes into a staged copy of the case; those
  // files show here as read-only drafts until the revision is applied.
  const drafts = useChatStore((s) => s.streaming?.drafts)
  const draftPaths = useMemo(() => new Set(Object.keys(drafts ?? {})), [drafts])
  const tree = useMemo(() => buildTree([...new Set([...files.map((f) => f.relPath), ...draftPaths])]), [files, draftPaths])
  const dirty = useMemo(() => new Set(tabs.filter(isDirty).map((t) => t.relPath!).filter(Boolean)), [tabs])
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(PINNED_TOP))
  const isDraft = path != null && draftPaths.has(path)

  useEffect(() => {
    if (!project || !path) return
    // A draft is read from the stream; once applied it opens like any file.
    if (!isDraft) void openCaseFile(project.id, path)
    // Open the folders that lead to the file.
    const parts = path.split('/')
    setExpanded((prev) => {
      const next = new Set(prev)
      for (let i = 1; i < parts.length; i++) next.add(parts.slice(0, i).join('/'))
      return next
    })
  }, [project, path, openCaseFile, isDraft])

  if (!project) return null
  const toggle = (p: string) => setExpanded((prev) => { const next = new Set(prev); if (next.has(p)) next.delete(p); else next.add(p); return next })
  const tab = path ? tabs.find((t) => t.id === `case:${path}`) : undefined

  return (
    <>
      <Frame eyebrow="Case" title="Case files" footer={`${files.length} ${files.length === 1 ? 'file' : 'files'}${draftPaths.size ? ` · ${draftPaths.size} ${draftPaths.size === 1 ? 'draft' : 'drafts'}` : ''}`}>
        {loading ? <p className="text-[13px] text-ink-3">Loading files</p>
          : error ? <Notice tone="error">{error}</Notice>
          : files.length === 0 && draftPaths.size === 0 ? <p className="text-[13px] leading-relaxed text-ink-3">No case files yet. Describe a simulation to the assistant and it writes them.</p>
          : (
            <nav className="-mx-5" aria-label="Case files">
              {tree.children.map((node) => <TreeRows key={node.path} node={node} depth={0} expanded={expanded} toggle={toggle} active={path ?? null} dirty={dirty} drafts={draftPaths} onOpen={(p) => select({ kind: 'files', path: p })} />)}
            </nav>
          )}
      </Frame>
      <main className="flex min-w-0 flex-1 flex-col bg-paper">
        {!path ? <EmptyState title="Pick a file">Every case dictionary is plain text. Edits here and in Setup share one buffer, so either view can save them.</EmptyState>
          : isDraft ? <DraftFile projectId={project.id} path={path} content={drafts?.[path] ?? null} />
          : !tab || tab.loading ? <Loading label={`Opening ${path}`} />
          : tab.error && tab.content == null ? <EmptyState title="This file could not be opened">{tab.error}</EmptyState>
          : <FileEditor projectId={project.id} tabId={tab.id} />}
      </main>
    </>
  )
}

/** A staged file the assistant wrote this turn: read-only until the revision is applied. */
function DraftFile({ projectId, path, content }: { projectId: string; path: string; content: string | null }) {
  return (
    <>
      <div className="flex h-11 shrink-0 items-center gap-3 border-b pl-5 pr-3">
        <span className="min-w-0 flex-1 truncate font-mono text-[12.5px] text-ink">{path}</span>
        <Tag tone="primary" title="Written by the assistant, not applied yet">Draft</Tag>
      </div>
      <Notice tone="info" className="mx-5 mt-3">The assistant wrote this and is still working. It is applied to the case when the assistant finishes; until then it is read-only.</Notice>
      {content == null
        ? <EmptyState title="Too large to preview">This file opens here once it is applied.</EmptyState>
        : (
          <div className="min-h-0 flex-1 pt-2">
            <Editor path={`draft/${projectId}/${path}`} theme="ofs-light" language="cpp" beforeMount={defineTheme} value={content} options={{ ...EDITOR_OPTIONS, readOnly: true, domReadOnly: true }} />
          </div>
        )}
    </>
  )
}

function FileEditor({ projectId, tabId }: { projectId: string; tabId: string }) {
  const tab = useEditorStore((s) => s.tabs.find((t) => t.id === tabId))
  const updateContent = useEditorStore((s) => s.updateContent)
  const saveTab = useEditorStore((s) => s.saveTab)
  const dirty = tab ? isDirty(tab) : false

  // Cmd/Ctrl+S saves the open file.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 's') {
        e.preventDefault()
        if (dirty) saveTab(projectId, tabId).catch(() => {})
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [dirty, projectId, tabId, saveTab])

  if (!tab) return null
  return (
    <>
      <div className="flex h-11 shrink-0 items-center gap-3 border-b pl-5 pr-3">
        <span className="min-w-0 flex-1 truncate font-mono text-[12.5px] text-ink">{tab.relPath}</span>
        {dirty && <span className="flex items-center gap-1.5 text-[12.5px] text-ink-3"><ChangedMark /> Unsaved</span>}
        <Button size="xs" variant={dirty ? 'primary' : 'outline'} disabled={!dirty || tab.saving} onClick={() => saveTab(projectId, tabId).catch(() => {})}>
          {tab.saving ? <><Spinner size={12} /> Saving</> : 'Save'}
        </Button>
      </div>
      {tab.saveError && (
        <Notice tone="error" className="mx-5 mt-3">
          {tab.saveError}
          <button type="button" className="ml-2 underline" onClick={() => useEditorStore.getState().guard(() => { void useEditorStore.getState().reloadFiles(projectId, tabId) }, [tabId])}>Reload the disk version</button>
        </Notice>
      )}
      <div className="min-h-0 flex-1 pt-2">
        <Editor
          path={`${projectId}/${tab.relPath}`}
          theme="ofs-light"
          language="cpp"
          beforeMount={defineTheme}
          value={tab.content ?? ''}
          onChange={(v) => updateContent(tabId, v ?? '')}
          options={EDITOR_OPTIONS}
        />
      </div>
    </>
  )
}
