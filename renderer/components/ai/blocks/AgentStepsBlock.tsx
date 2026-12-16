import { useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { Spinner } from '@/components/ui/primitives'
import { StatusBlock } from '@/components/workbench/icons'
import type { AgentStep, AgentToolCall } from '@/store/useChatStore'
import { Markdown } from '../Markdown'

interface Props {
  steps: AgentStep[]
  pending: AgentToolCall[]
  finishSummary?: string
}

const TOOL_LABELS: Record<string, string> = {
  list_case_files: 'List case files',
  read_case_file: 'Read',
  write_case_file: 'Write',
  edit_case_file: 'Edit',
  search_docs: 'Search docs',
  read_doc: 'Read doc',
  run_command: 'Run',
  finish: 'Finish',
}

function summarizeArgs(tool: string, args: unknown): string {
  if (!args || typeof args !== 'object') return ''
  const a = args as Record<string, unknown>
  if (tool === 'write_case_file' || tool === 'edit_case_file' || tool === 'read_case_file') {
    return typeof a.path === 'string' ? a.path : ''
  }
  if (tool === 'search_docs') {
    return typeof a.query === 'string' ? `“${a.query}”` : ''
  }
  if (tool === 'read_doc') {
    return typeof a.path === 'string' ? a.path : ''
  }
  if (tool === 'run_command') {
    const cmd = typeof a.cmd === 'string' ? a.cmd : ''
    const steps = typeof a.steps === 'number' ? ` (${a.steps} steps)` : ''
    return cmd + steps
  }
  if (tool === 'finish') return ''
  return ''
}

function ToolCallRow({ call }: { call: AgentToolCall }) {
  const [open, setOpen] = useState(false)
  const hasDetail = (call.preview && call.preview.length > 0) || (call.lines && call.lines.length > 0)
  const label = TOOL_LABELS[call.tool] ?? call.tool
  const args = summarizeArgs(call.tool, call.args)

  return (
    <li className="text-[12.5px]">
      <button
        type="button"
        className="flex h-7 w-full items-center gap-2 text-left disabled:cursor-default"
        onClick={() => hasDetail && setOpen((v) => !v)}
        disabled={!hasDetail}
        aria-expanded={hasDetail ? open : undefined}
      >
        {call.status === 'running' ? <Spinner size={11} className="text-primary-ink" /> : <StatusBlock status={call.status === 'ok' ? 'success' : 'failed'} size={9} />}
        <span className="shrink-0 text-ink">{label}</span>
        {args && <span className="min-w-0 truncate font-mono text-[11px] text-ink-3">{args}</span>}
        <span className="ml-auto flex shrink-0 items-center gap-1 text-ink-3">
          {call.durationMs !== undefined && call.durationMs > 100 && <span className="font-mono text-[11px] tabular-nums">{(call.durationMs / 1000).toFixed(1)}s</span>}
          {hasDetail && (open ? <ChevronDown size={12} /> : <ChevronRight size={12} />)}
        </span>
      </button>
      {open && hasDetail && (
        <div className="mb-2 ml-4 space-y-1.5">
          {call.preview && <p className="whitespace-pre-wrap break-words text-[12px] leading-relaxed text-ink-3">{call.preview}</p>}
          {call.lines && call.lines.length > 0 && (
            <pre className="max-h-40 overflow-y-auto bg-wash px-2 py-1.5 font-mono text-[11px] leading-snug text-ink-2">{call.lines.join('\n')}</pre>
          )}
        </div>
      )}
    </li>
  )
}

export function AgentStepsBlock({ steps, pending, finishSummary }: Props) {
  const allCalls: AgentToolCall[] = [...steps.flatMap((s) => s.toolCalls), ...pending]
  if (allCalls.length === 0 && !finishSummary) return null

  return (
    <div>
      <p className="t-eyebrow mb-1">Agent activity · {allCalls.length} {allCalls.length === 1 ? 'step' : 'steps'}</p>
      <ul className="border-l border-line-strong pl-3">
        {allCalls.map((c) => <ToolCallRow key={c.id} call={c} />)}
      </ul>
      {finishSummary && <div className="mt-3"><Markdown text={finishSummary} /></div>}
    </div>
  )
}
