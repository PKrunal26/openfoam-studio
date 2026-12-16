import { DemoChip } from '@/components/ui/PreviewBadge'
import { pad2 } from '@/components/ui/primitives'

const LESSONS = [
  { title: 'Your first flow: the lid-driven cavity', minutes: 10, summary: 'Set up, mesh, run and read the classic benchmark, step by step.' },
  { title: 'Why the mesh matters', minutes: 8, summary: 'Run one case on three meshes and watch the answer settle.' },
  { title: 'Reading a residual plot', minutes: 6, summary: 'What converging, stalling and diverging look like, and what to do.' },
  { title: 'Drag on a cylinder', minutes: 15, summary: 'Build a cylinder in the Shape builder and compare drag with published data.' },
  { title: 'Laminar or turbulent?', minutes: 7, summary: 'Use the Reynolds number to choose a turbulence model with confidence.' },
]

/** Placeholder for guided lessons (phase 5). The titles are the plan; the lessons are not written yet. */
export function LearnView() {
  return (
    <main className="min-w-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-[760px] px-8 pb-16 pt-10">
        <div className="flex items-center gap-3"><p className="t-eyebrow">Learn</p><DemoChip>Coming in phase 5</DemoChip></div>
        <h2 className="t-title mt-2 text-[28px]">Guided lessons</h2>
        <p className="mt-2 max-w-[560px] text-[14.5px] leading-relaxed text-ink-2">Short lessons that build a real case with you and explain each setting as you go.</p>
        <ol className="mt-8 border-t">
          {LESSONS.map((lesson, index) => (
            <li key={lesson.title} className="flex items-baseline gap-5 border-b py-4">
              <span className="w-6 shrink-0 font-mono text-[12px] text-ink-3">{pad2(index + 1)}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-medium">{lesson.title}</span>
                <span className="mt-0.5 block text-[13.5px] text-ink-2">{lesson.summary}</span>
              </span>
              <span className="shrink-0 font-mono text-[12px] text-ink-3">{lesson.minutes} min</span>
            </li>
          ))}
        </ol>
      </div>
    </main>
  )
}
