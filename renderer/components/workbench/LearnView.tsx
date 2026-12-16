import { BookOpen, Clock } from 'lucide-react'
import { DemoChip } from '@/components/ui/PreviewBadge'

const LESSONS = [
  { title: 'Your first flow: the lid-driven cavity', minutes: 10, summary: 'Set up, mesh, run and read the classic benchmark, step by step.', phase: 'P5' },
  { title: 'Why the mesh matters', minutes: 8, summary: 'Run one case on three meshes and watch the answer settle.', phase: 'P5' },
  { title: 'Reading a residual plot', minutes: 6, summary: 'What converging, stalling and diverging look like, and what to do.', phase: 'P5' },
  { title: 'Drag on a cylinder', minutes: 15, summary: 'Build a cylinder in the Geometry Studio and compare drag with published data.', phase: 'P5' },
  { title: 'Laminar or turbulent?', minutes: 7, summary: 'Use the Reynolds number to choose a turbulence model with confidence.', phase: 'P5' },
]

/** Placeholder for guided tutorials (phase 5). Titles are real plans; the lessons are not written yet. */
export function LearnView() {
  return (
    <main className="min-w-0 flex-1 overflow-y-auto bg-wash px-8 pb-16 pt-8">
      <div className="mx-auto max-w-[720px]">
        <div className="flex items-center gap-3"><p className="t-eyebrow">Learn</p><DemoChip>Coming in phase 5</DemoChip></div>
        <h2 className="t-display mt-1 text-[32px]">Learn CFD by doing it.</h2>
        <p className="mt-2 text-[15px] leading-relaxed text-ink-2">Short guided lessons that build a real case with you, explaining each setting as you go.</p>
        <ul className="mt-7 grid gap-3">
          {LESSONS.map((lesson) => (
            <li key={lesson.title} className="flex items-start gap-4 rounded-2xl border bg-paper p-5 opacity-90">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary-tint text-primary"><BookOpen size={18} /></span>
              <span className="min-w-0 flex-1">
                <span className="block text-[15.5px] font-semibold">{lesson.title}</span>
                <span className="mt-0.5 block text-[13.5px] text-ink-2">{lesson.summary}</span>
              </span>
              <span className="flex shrink-0 items-center gap-1 text-[12.5px] text-ink-3"><Clock size={13} /> {lesson.minutes} min</span>
            </li>
          ))}
        </ul>
      </div>
    </main>
  )
}
