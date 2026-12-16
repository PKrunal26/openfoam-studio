import { useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { useWorkbenchStore } from '@/store/useWorkbenchStore'
import type { ChatMessage, PersistedAgentStep } from '@/store/useChatStore'
import { StatusBlock } from '@/components/workbench/icons'
import { Markdown } from '../Markdown'

export const TOOL_LABELS: Record<string, string> = {
  list_case_files: 'List files',
  read_case_file: 'Read',
  write_case_file: 'Write',
  edit_case_file: 'Edit',
  search_docs: 'Search docs',
  read_doc: 'Read doc',
  run_command: 'Run',
  finish: 'Finish',
}

/** Collapsed trail of what the agent did during this turn. */
function ActivityTrail({ steps }: { steps: PersistedAgentStep[] }) {
  const [open, setOpen] = useState(false)
  const failed = steps.filter((s) => !s.ok).length
  return (
    <div className="mb-2.5">
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="flex items-center gap-1 font-mono text-[11px] text-ink-3 hover:text-ink">
        {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
        {steps.length} {steps.length === 1 ? 'step' : 'steps'}
        {failed > 0 && <span className="text-bad">· {failed} failed</span>}
      </button>
      {open && (
        <ul className="mt-1.5 grid gap-1 border-l border-line-strong pl-3">
          {steps.map((s, i) => (
            <li key={i} className="flex items-center gap-2 text-[12px] text-ink-3">
              <StatusBlock status={s.ok ? 'success' : 'failed'} size={9} />
              <span className="shrink-0 text-ink-2">{TOOL_LABELS[s.tool] ?? s.tool}</span>
              {s.summary && <span className="min-w-0 truncate font-mono text-[11px]">{s.summary}</span>}
              {s.durationMs !== undefined && s.durationMs > 1000 && <span className="ml-auto shrink-0 font-mono text-[11px] tabular-nums">{(s.durationMs / 1000).toFixed(1)}s</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** File chips that open the file in Case files. */
export function FileChips({ files }: { files: string[] }) {
  const select = useWorkbenchStore((s) => s.select)
  return (
    <div className="mt-2.5 flex flex-wrap gap-1">
      {files.map((f) => (
        <button key={f} type="button" title={`Open ${f}`} onClick={() => select({ kind: 'files', path: f })} className="inline-flex h-6 items-center border border-line px-1.5 font-mono text-[11px] text-ink-2 hover:border-ink hover:text-ink">
          {f}
        </button>
      ))}
    </div>
  )
}

export function MessageBlock({ message }: { message: ChatMessage }) {
  if (message.role === 'user') {
    return (
      <article className="ml-6 bg-wash px-3.5 py-2.5 text-[13.5px] leading-relaxed text-ink">
        <div className="whitespace-pre-wrap break-words">{message.content}</div>
      </article>
    )
  }
  return (
    <article className="break-words">
      {message.agentSteps && message.agentSteps.length > 0 && <ActivityTrail steps={message.agentSteps} />}
      <Markdown text={message.content} />
      {message.filesChanged && message.filesChanged.length > 0 && <FileChips files={message.filesChanged} />}
    </article>
  )
}
