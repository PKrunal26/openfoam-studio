import { memo, useEffect, useMemo, useRef, useState } from 'react'
import * as api from '@/lib/api'
import { useProjectStore } from '@/store/useProjectStore'
import { useRunsStore } from '@/store/useRunsStore'
import { runLabel, useWorkbenchStore, type RunView } from '@/store/useWorkbenchStore'
import { EmptyState, Loading, Notice, Tag, formatDuration, timeAgo } from '@/components/ui/primitives'
import { ResidualChart } from '@/components/results/ResidualChart'
import { cn } from '@/lib/cn'
import { parseResidualsFromLog } from '@/lib/residuals'
import { StatusBlock, statusText, statusTone, type RunState } from './icons'

const TABS: { view: RunView; label: string }[] = [
  { view: 'fields', label: 'Fields' },
  { view: 'convergence', label: 'Convergence' },
  { view: 'log', label: 'Log' },
  { view: 'commands', label: 'Commands' },
]

/** Live state when the selected run is the one streaming, else the stored record. */
export function useRunStatus(run: api.RunRecord): RunState {
  const liveRunId = useRunsStore((s) => s.currentRunId)
  const liveStatus = useRunsStore((s) => s.status)
  if (run.id === liveRunId && liveStatus === 'running') return 'running'
  return run.status
}

export function hasFields(status: RunState): boolean {
  return status === 'success' || status === 'reference'
}

export function RunHeader({ run, view }: { run: api.RunRecord; view: RunView }) {
  const runs = useWorkbenchStore((s) => s.runs)
  const select = useWorkbenchStore((s) => s.select)
  const status = useRunStatus(run)
  const duration = run.finishedAt ? formatDuration(Date.parse(run.finishedAt) - Date.parse(run.startedAt)) : null
  return (
    <div className="@container flex h-11 shrink-0 items-stretch border-b bg-paper pl-5">
      <div className="flex shrink-0 items-center gap-2.5 pr-4 whitespace-nowrap">
        <span className="t-title text-[15px]">{runLabel(runs, run)}</span>
        {status !== 'success' && <Tag tone={statusTone(status)}>{statusText(status)}</Tag>}
      </div>
      <div className="flex items-stretch" role="tablist" aria-label="Run views">
        {TABS.map((tab) => {
          const disabled = tab.view === 'fields' && !hasFields(status)
          const selected = view === tab.view
          return (
            <button
              key={tab.view} type="button" role="tab" aria-selected={selected} disabled={disabled} title={disabled ? 'Available when the run has finished' : undefined}
              className={cn('relative px-3 text-[13.5px] whitespace-nowrap transition-colors disabled:text-ink-4', selected ? 'font-medium text-ink' : 'text-ink-3 hover:text-ink')}
              onClick={() => select({ kind: 'run', runId: run.id, view: tab.view })}
            >
              {tab.label}
              {selected && <span className="absolute inset-x-3 bottom-0 h-[3px] bg-primary" />}
            </button>
          )
        })}
      </div>
      <div className="min-w-0 flex-1" />
      <p className="t-mono hidden items-center gap-4 pr-5 text-[11.5px] whitespace-nowrap text-ink-3 @3xl:flex">
        <span title={new Date(run.startedAt).toLocaleString()}>started {timeAgo(run.startedAt)}</span>
        {duration && <span>took {duration}</span>}
        <span className="text-ink-4">{run.id.slice(0, 8)}</span>
      </p>
    </div>
  )
}

/** Log lines, residuals and exits for whichever run the runs store is showing. */
function useRunOutput() {
  const viewing = useRunsStore((s) => s.viewing)
  const liveLog = useRunsStore((s) => s.log)
  const liveResiduals = useRunsStore((s) => s.residuals)
  const liveExits = useRunsStore((s) => s.exits)
  const historicalRecord = useRunsStore((s) => s.historicalRecord)
  const historicalLog = useRunsStore((s) => s.historicalLog)
  const historicalLoading = useRunsStore((s) => s.historicalLoading)
  const historicalError = useRunsStore((s) => s.historicalError)
  const historical = viewing === 'historical' && historicalRecord != null
  const log = historical ? historicalLog : liveLog
  const residuals = useMemo(() => (historical ? parseResidualsFromLog(historicalLog) : liveResiduals), [historical, historicalLog, liveResiduals])
  return { historical, log, residuals, exits: historical ? historicalRecord.exits : liveExits, loading: historical && historicalLoading, error: historical ? historicalError : null, record: historical ? historicalRecord : null }
}

function ExitStrip({ exits }: { exits: { cmd: string; code: number }[] }) {
  if (exits.length === 0) return null
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-b px-5 py-2 font-mono text-[11.5px]">
      {exits.map((exit, i) => (
        <span key={`${exit.cmd}-${i}`} className="flex items-center gap-1.5">
          <StatusBlock status={exit.code === 0 ? 'success' : 'failed'} size={11} />
          <span className="text-ink-2">{exit.cmd}</span>
          <span className={exit.code === 0 ? 'text-ink-4' : 'text-bad'}>exit {exit.code}</span>
        </span>
      ))}
    </div>
  )
}

/**
 * A long transient run logs 30k+ lines. One element per line for all of them
 * stalls the page, so the view shows the tail and offers the rest on request.
 */
const LOG_VIEW_LINES = 2000

const LogLine = memo(function LogLine({ line }: { line: string }) {
  const trimmed = line.trim()
  const tone = trimmed.startsWith('>') ? 'text-ink font-medium'
    : /FATAL|ERROR/.test(trimmed) ? 'text-bad'
    : /^Time = /.test(trimmed) ? 'text-primary-ink'
    : /warning/i.test(trimmed) ? 'text-warn'
    : 'text-ink-2'
  return <div className={cn('whitespace-pre-wrap break-all', tone)}>{line}</div>
})

export function LogView() {
  const { log, exits, loading, error, record, historical } = useRunOutput()
  const errorMessage = useRunsStore((s) => s.errorMessage)
  const unknownErrorTail = useRunsStore((s) => s.unknownErrorTail)
  const ref = useRef<HTMLDivElement>(null)
  const [stick, setStick] = useState(true)
  const [showAll, setShowAll] = useState(false)
  useEffect(() => setShowAll(false), [record?.id, historical])
  const hidden = showAll ? 0 : Math.max(0, log.length - LOG_VIEW_LINES)

  useEffect(() => {
    if (stick && ref.current) ref.current.scrollTop = ref.current.scrollHeight
  }, [log.length, stick])

  if (loading) return <Loading label="Reading the solver log" />
  return (
    <div className="flex h-full min-h-0 flex-col">
      <ExitStrip exits={exits} />
      {error && <Notice tone="error" className="m-4">Could not read this log: {error}</Notice>}
      {!historical && errorMessage && <Notice tone="error" className="mx-5 mt-4">{errorMessage}</Notice>}
      {historical && record?.errorMessage && <Notice tone="error" className="mx-5 mt-4">{record.errorMessage}</Notice>}
      <div
        ref={ref}
        onScroll={() => { const el = ref.current; if (el) setStick(el.scrollHeight - el.scrollTop - el.clientHeight < 12) }}
        className="min-h-0 flex-1 overflow-y-auto bg-paper px-5 py-3 font-mono text-[12px] leading-[1.6]"
      >
        {hidden > 0 && (
          <button type="button" onClick={() => setShowAll(true)} className="mb-2 text-[12px] text-ink-3 underline underline-offset-2 hover:text-ink">
            Showing the last {LOG_VIEW_LINES.toLocaleString('en-US')} of {log.length.toLocaleString('en-US')} lines. Show all
          </button>
        )}
        {log.length === 0 ? <p className="text-ink-3">{historical ? 'This run has no stored log.' : 'Waiting for solver output.'}</p> : (hidden ? log.slice(hidden) : log).map((line, i) => <LogLine key={hidden + i} line={line} />)}
        {!historical && unknownErrorTail && (
          <details className="mt-3 border-l-[3px] border-bad bg-bad-tint px-3 py-2 text-[12px]">
            <summary className="cursor-pointer text-bad">Unrecognised error. Show the last 50 log lines</summary>
            <pre className="mt-2 max-h-60 overflow-y-auto whitespace-pre-wrap text-ink-2">{unknownErrorTail}</pre>
          </details>
        )}
      </div>
    </div>
  )
}

export function ConvergenceView() {
  const { residuals, loading } = useRunOutput()
  const ref = useRef<HTMLDivElement>(null)
  const [height, setHeight] = useState(360)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const observer = new ResizeObserver(([entry]) => { if (entry) setHeight(Math.max(220, entry.contentRect.height)) })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  if (loading) return <Loading label="Reading the solver log" />
  const fields = new Set(residuals.map((point) => point.field))
  return (
    <div className="flex h-full flex-col px-5 pb-5 pt-4">
      <div className="mb-3 flex items-baseline justify-between">
        <h3 className="t-eyebrow">Initial residuals · log scale</h3>
        <span className="font-mono text-[11.5px] text-ink-3">{fields.size} fields · {residuals.length} points</span>
      </div>
      <div ref={ref} className="min-h-0 flex-1">
        <ResidualChart key={height} residuals={residuals} height={height} />
      </div>
    </div>
  )
}

export function CommandsView({ runId }: { runId: string }) {
  const project = useProjectStore((s) => s.project)
  const liveStatus = useRunsStore((s) => s.status)
  const [commands, setCommands] = useState<api.CommandRecord[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (!project) return
    let alive = true
    api.listCommands(project.id, 500)
      .then((all) => { if (alive) { setCommands(all.filter((command) => command.runId === runId).reverse()); setError(null) } })
      .catch((err) => { if (alive) setError(err instanceof Error ? err.message : String(err)) })
    return () => { alive = false }
  }, [project, runId, liveStatus])

  if (error) return <EmptyState title="Commands could not be loaded">{error}</EmptyState>
  if (!commands) return <Loading label="Loading commands" />
  if (commands.length === 0) return <EmptyState title="No commands recorded">Docker commands appear here as the run executes them.</EmptyState>
  return (
    <div className="h-full overflow-y-auto">
      <table className="w-full border-collapse text-left text-[13px]">
        <thead className="sticky top-0 bg-paper">
          <tr className="border-b">
            {['Command', 'Arguments', 'Exit', 'Time', 'When'].map((heading) => <th key={heading} className="t-eyebrow px-5 py-2.5 font-medium first:pl-5">{heading}</th>)}
          </tr>
        </thead>
        <tbody>
          {commands.map((command, i) => (
            <tr key={`${command.ts}-${i}`} className="border-b align-top hover:bg-wash">
              <td className="px-5 py-2"><span className="flex items-center gap-2 font-mono"><StatusBlock status={command.status === 'success' ? 'success' : 'failed'} size={12} />{command.cmd}</span></td>
              <td className="max-w-[340px] px-5 py-2 font-mono text-[12px] text-ink-2"><span className="line-clamp-2 break-all" title={command.args.join(' ')}>{command.args.join(' ')}</span>{command.errorMessage && <span className="mt-1 block text-bad">{command.errorMessage}</span>}</td>
              <td className={cn('px-5 py-2 font-mono', command.exitCode ? 'text-bad' : 'text-ink-3')}>{command.exitCode ?? '–'}</td>
              <td className="px-5 py-2 font-mono text-ink-3">{formatDuration(command.durationMs)}</td>
              <td className="px-5 py-2 whitespace-nowrap text-ink-3">{timeAgo(command.ts)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
