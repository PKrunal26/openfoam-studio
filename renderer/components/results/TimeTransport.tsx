import { Pause, Play, StepBack, StepForward } from 'lucide-react'
import { useResultsStore } from '@/store/useResultsStore'
import { Select } from '@/components/ui/select'

const SPEEDS = [0.5, 1, 2, 5, 10]

function formatTime(t: number): string {
  // Times can be fractional (0.5 s) or tiny (1e-05 s): keep them readable.
  if (t !== 0 && (Math.abs(t) < 0.001 || Math.abs(t) >= 100000)) return t.toExponential(2)
  return String(Math.round(t * 1e6) / 1e6)
}

const stepCls = 'flex h-9 w-9 items-center justify-center text-ink-2 hover:bg-wash hover:text-ink disabled:opacity-30'

/** Floating time bar over the bottom of the viewport. */
export function TimeTransport({ times }: { times: number[] }) {
  const timeIndex = useResultsStore((s) => s.timeIndex)
  const playing = useResultsStore((s) => s.playing)
  const speed = useResultsStore((s) => s.speed)
  const setTimeIndex = useResultsStore((s) => s.setTimeIndex)
  const setPlaying = useResultsStore((s) => s.setPlaying)
  const setSpeed = useResultsStore((s) => s.setSpeed)

  const max = times.length - 1
  const index = Math.min(timeIndex, Math.max(max, 0))
  if (times.length < 2) return null

  return (
    <div className="pop pointer-events-auto flex w-[min(640px,calc(100%-2rem))] items-center gap-1 p-1">
      <button type="button" title={playing ? 'Pause' : 'Play'} aria-label={playing ? 'Pause' : 'Play'} className="flex h-9 w-11 shrink-0 items-center justify-center bg-primary text-white hover:bg-primary-hover" onClick={() => setPlaying(!playing)}>
        {playing ? <Pause size={16} className="fill-current" /> : <Play size={16} />}
      </button>
      <button type="button" title="Previous step" aria-label="Previous step" className={stepCls} disabled={index === 0} onClick={() => setTimeIndex(Math.max(0, index - 1))}><StepBack size={16} /></button>
      <button type="button" title="Next step" aria-label="Next step" className={stepCls} disabled={index >= max} onClick={() => setTimeIndex(Math.min(max, index + 1))}><StepForward size={16} /></button>
      <input
        aria-label="Saved result time" type="range" min={0} max={Math.max(max, 0)} step={1} value={index}
        onChange={(e) => setTimeIndex(Number(e.target.value))}
        className="ofs-slider mx-2 min-w-0 flex-1"
        style={{ ['--pct' as string]: `${max > 0 ? (index / max) * 100 : 0}%` }}
      />
      <span className="shrink-0 px-2 font-mono text-[12.5px] whitespace-nowrap tabular-nums text-ink">
        t = {formatTime(times[index]!)} s <span className="ml-2 text-ink-3">{index + 1}/{times.length}</span>
      </span>
      <Select title="Playback speed (steps per second)" size="sm" className="w-[68px] shrink-0" value={String(speed)} onChange={(v) => setSpeed(Number(v))}>
        {SPEEDS.map((s) => <option key={s} value={String(s)}>{s}×</option>)}
      </Select>
    </div>
  )
}
