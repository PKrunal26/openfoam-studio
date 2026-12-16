import { ArrowRight } from 'lucide-react'
import { SCENARIOS, type ScenarioId } from '@/lib/caseModel'
import { Spinner } from '@/components/ui/primitives'

/** Small line drawings, one per scenario, in the page's blue. */
function Art({ id }: { id: ScenarioId }) {
  const flow = 'stroke-primary/45'
  if (id === 'external-aero') {
    return (
      <svg viewBox="0 0 240 120" className="h-full w-full" aria-hidden>
        {[22, 38, 54, 70, 86, 102].map((y, i) => {
          const bend = 18 - Math.abs(y - 62) * 0.35
          return <path key={y} className={flow} fill="none" strokeWidth={1.6} strokeLinecap="round"
            d={`M8 ${y} C 70 ${y}, 90 ${y - (y < 62 ? bend : -bend)}, 120 ${y - (y < 62 ? bend : -bend)} S 180 ${y + (i % 2 ? 3 : -3)}, 232 ${y}`} />
        })}
        <path d="M78 72 C 86 52, 112 44, 140 46 C 160 47, 172 56, 178 68 L 182 74 L 74 74 Z" className="fill-ink" />
        <circle cx="100" cy="76" r="8" className="fill-ink" /><circle cx="160" cy="76" r="8" className="fill-ink" />
        <circle cx="100" cy="76" r="3.5" className="fill-paper" /><circle cx="160" cy="76" r="3.5" className="fill-paper" />
      </svg>
    )
  }
  if (id === 'pipe-flow') {
    return (
      <svg viewBox="0 0 240 120" className="h-full w-full" aria-hidden>
        <path d="M14 34 H 120 A 46 46 0 0 1 166 80 V 116" fill="none" className="stroke-ink" strokeWidth={30} />
        <path d="M14 34 H 120 A 46 46 0 0 1 166 80 V 116" fill="none" className="stroke-paper" strokeWidth={24} />
        {[-7, 0, 7].map((o) => <path key={o} d={`M22 ${34 + o} H 120 A ${46 - o} ${46 - o} 0 0 1 ${166 - o} 80 V 112`} fill="none" className="stroke-primary/55" strokeWidth={1.6} strokeDasharray="6 7" />)}
        <path d="M30 34 l -8 -5 v 10 z" className="fill-primary" />
      </svg>
    )
  }
  return (
    <svg viewBox="0 0 240 120" className="h-full w-full" aria-hidden>
      <rect x="72" y="18" width="96" height="96" rx="3" fill="none" className="stroke-ink" strokeWidth={3} />
      <path d="M78 12 H 162" className="stroke-primary" strokeWidth={3} strokeLinecap="round" />
      <path d="M150 12 l 10 0 m -6 -4 l 6 4 l -6 4" fill="none" className="stroke-primary" strokeWidth={2} strokeLinecap="round" />
      {[34, 24, 14].map((r) => <ellipse key={r} cx="124" cy="58" rx={r} ry={r * 0.85} fill="none" className="stroke-primary/50" strokeWidth={1.6} />)}
    </svg>
  )
}

export function ScenarioCards({ busyId, onPick }: { busyId: ScenarioId | null; onPick: (id: ScenarioId) => void }) {
  return (
    <ul className="grid gap-4 md:grid-cols-3">
      {SCENARIOS.map((scenario) => (
        <li key={scenario.id}>
          <button
            type="button"
            disabled={busyId !== null}
            onClick={() => onPick(scenario.id)}
            className="group flex h-full w-full flex-col rounded-[22px] border bg-paper p-6 text-left shadow-[0_1px_2px_rgb(0_0_0/0.04)] transition-all hover:-translate-y-0.5 hover:shadow-[0_18px_40px_-18px_rgb(0_0_0/0.25)] disabled:opacity-60"
          >
            <div className="h-[110px] rounded-2xl bg-wash p-3"><Art id={scenario.id} /></div>
            <h3 className="t-title mt-5 text-[19px]">{scenario.title}</h3>
            <p className="mt-1.5 text-[14px] leading-snug text-ink-2">{scenario.summary}</p>
            <p className="mt-2 text-[12.5px] text-ink-3">{scenario.example}</p>
            <span className="mt-auto flex items-center gap-1.5 pt-5 text-[14px] font-medium text-primary">
              {busyId === scenario.id ? <><Spinner size={14} /> Creating</> : <>Start <ArrowRight size={15} className="transition-transform group-hover:translate-x-0.5" /></>}
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
}
