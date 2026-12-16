import { useEffect, useState } from 'react'
import { Spinner } from '@/components/ui/primitives'

interface Props {
  status: string
  thinking: string
  elapsed: number
  error?: string | null
}

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`

/**
 * The assistant's live status. It mounts when a request starts, so its own
 * clock always moves: a long model turn can be silent for minutes, and a
 * ticking time plus the latest activity is how the user tells "working" from
 * "stuck".
 */
export function ThinkingBlock({ status, thinking, elapsed, error }: Props) {
  const [started] = useState(() => Date.now())
  const [now, setNow] = useState(started)
  useEffect(() => {
    if (error) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [error])
  const seconds = Math.max(elapsed, Math.floor((now - started) / 1000))
  return (
    <div className={error ? 'border-l-[3px] border-bad bg-bad-tint px-3 py-2' : 'border-l-[3px] border-primary bg-primary-tint px-3 py-2'} role="status" aria-live="polite">
      <div className="flex items-center gap-2 text-[13px]">
        {error ? <span className="h-2 w-2 shrink-0 bg-bad" /> : <Spinner size={13} className="text-primary-ink" />}
        <span className={error ? 'font-medium text-bad' : 'min-w-0 truncate font-medium text-primary-ink'} title={status}>{status}</span>
        {!error && <span className="ml-auto shrink-0 font-mono text-[11px] tabular-nums text-ink-3" aria-label={`${seconds} seconds elapsed`}>{clock(seconds)}</span>}
      </div>
      {thinking && !error && <p className="mt-1 text-[12.5px] leading-relaxed text-ink-2">{thinking}</p>}
      {!error && seconds >= 45 && (
        <p className="mt-1 text-[12px] leading-relaxed text-ink-3">Still working. A new case often takes a few minutes; Stop cancels without changing your files.</p>
      )}
      {error && <p className="mt-1 text-[12.5px] text-[#8c241c]">{error}</p>}
    </div>
  )
}
