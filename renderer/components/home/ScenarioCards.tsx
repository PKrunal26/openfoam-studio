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
  if (id === 'dam-break') {
    return (
      <svg viewBox="0 0 240 120" className="h-full w-full" aria-hidden>
        <path d="M60 14 V 112 H 180 V 14" fill="none" className="stroke-ink" strokeWidth={3} />
        <path d="M62 110 V 52 H 92 C 100 70, 118 96, 150 104 C 162 107, 172 106, 178 104 V 110 Z" className="fill-primary/25" />
        <path d="M92 52 C 100 70, 118 96, 150 104 C 162 107, 172 106, 178 104" fill="none" className="stroke-primary" strokeWidth={2} />
        <rect x="114" y="98" width="8" height="12" className="fill-ink" />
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

/** Scenario starters, laid out like the project cards: wash picture, mono eyebrow, title. */
export function ScenarioCards({ busyId, onPick }: { busyId: ScenarioId | null; onPick: (id: ScenarioId) => void }) {
  return (
    <ul className="grid gap-x-8 gap-y-10 sm:grid-cols-2 xl:grid-cols-4">
      {SCENARIOS.map((scenario, index) => (
        <li key={scenario.id}>
          <button
            type="button"
            disabled={busyId !== null}
            onClick={() => onPick(scenario.id)}
            className="group relative flex w-full flex-col text-left outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-4 disabled:opacity-60"
          >
            <span className="relative block aspect-[16/7] w-full overflow-hidden bg-wash p-4">
              <Art id={scenario.id} />
              <span className="absolute left-0 top-0 bg-paper px-2.5 py-1.5 font-mono text-[12px] font-medium">{String(index + 1).padStart(2, '0')}</span>
              <span className="absolute bottom-0 right-0 flex h-9 w-9 translate-y-full items-center justify-center bg-ink text-white transition-transform group-hover:translate-y-0" aria-hidden>
                {busyId === scenario.id ? <Spinner size={15} /> : <ArrowRight size={17} />}
              </span>
              <span className="absolute inset-x-0 bottom-0 h-[3px] origin-left scale-x-0 bg-primary transition-transform duration-300 group-hover:scale-x-100" aria-hidden />
            </span>
            <span className="mt-4 flex items-center gap-3">
              <span className="t-eyebrow truncate">{scenario.defaults.physics.turbulence === "laminar" ? "Laminar" : "Turbulent"} · {scenario.defaults.physics.timeMode}</span>
              <span className="h-px flex-1 bg-line" />
            </span>
            <span className="t-title mt-2 block text-[21px] decoration-primary decoration-2 underline-offset-4 group-hover:underline">{scenario.title}</span>
            <span className="mt-1.5 block text-[13.5px] leading-relaxed text-ink-2">{scenario.summary}</span>
            <span className="mt-1 block text-[12.5px] text-ink-3">{scenario.example}</span>
          </button>
        </li>
      ))}
    </ul>
  )
}
