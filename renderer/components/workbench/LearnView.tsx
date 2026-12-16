import { useState } from 'react'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import { LESSONS, lessonById, type Lesson, type LessonScreen } from '../../../core/lessons/lessons'
import { applyQuickEdit, scenarioById } from '@/lib/caseModel'
import * as api from '@/lib/api'
import { navigate } from '@/lib/router'
import { useProjectStore } from '@/store/useProjectStore'
import { useWorkbenchStore } from '@/store/useWorkbenchStore'
import { Button, Notice, Spinner, pad2 } from '@/components/ui/primitives'

const LESSON_KEY = 'ofs.lesson'
const savedLesson = () => { try { return globalThis.localStorage?.getItem(LESSON_KEY) ?? null } catch { return null } }
const saveLesson = (id: string | null) => { try { if (id) localStorage.setItem(LESSON_KEY, id); else localStorage.removeItem(LESSON_KEY) } catch { /* private mode */ } }

const SCREEN_LABEL: Record<LessonScreen, string> = { model: 'Case Model', shapes: 'Shape builder', geometry: 'Mesh and patches', files: 'Case files', run: 'Latest run' }

/** Guided lessons: each starts a project from a scenario and walks through the workbench. */
export function LearnView() {
  const [openId, setOpenId] = useState<string | null>(() => { const id = savedLesson(); return id && lessonById(id) ? id : null })
  const lesson = openId ? lessonById(openId) : undefined
  const open = (id: string | null) => { setOpenId(id); saveLesson(id) }

  return (
    <main className="min-w-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-[760px] px-8 pb-16 pt-10">
        {lesson ? <LessonDetail lesson={lesson} onBack={() => open(null)} /> : (
          <>
            <p className="t-eyebrow">Learn</p>
            <h2 className="t-title mt-2 text-[28px]">Guided lessons</h2>
            <p className="mt-2 max-w-[560px] text-[14.5px] leading-relaxed text-ink-2">Short lessons that build a real case with you and explain each setting as you go.</p>
            <ol className="mt-8 border-t">
              {LESSONS.map((l, index) => (
                <li key={l.id} className="border-b">
                  <button type="button" onClick={() => open(l.id)} className="group flex w-full items-baseline gap-5 py-4 text-left hover:bg-wash">
                    <span className="w-6 shrink-0 font-mono text-[12px] text-ink-3">{pad2(index + 1)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] font-medium">{l.title}</span>
                      <span className="mt-0.5 block text-[13.5px] text-ink-2">{l.summary}</span>
                    </span>
                    <span className="shrink-0 font-mono text-[12px] text-ink-3">{l.minutes} min</span>
                    <ArrowRight size={14} className="shrink-0 self-center text-ink-3 group-hover:text-ink" />
                  </button>
                </li>
              ))}
            </ol>
          </>
        )}
      </div>
    </main>
  )
}

function LessonDetail({ lesson, onBack }: { lesson: Lesson; onBack: () => void }) {
  const project = useProjectStore((s) => s.project)
  const runs = useWorkbenchStore((s) => s.runs)
  const select = useWorkbenchStore((s) => s.select)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<Set<number>>(new Set())

  const start = async () => {
    setBusy(true); setError(null)
    try {
      const created = await api.createProject(lesson.title, '', undefined, lesson.scenario)
      if (lesson.setup) {
        const { model } = await api.getCaseModel(created.id)
        await api.saveCaseModel(created.id, applyQuickEdit(model, lesson.setup).model)
      }
      navigate({ name: 'project', id: created.id })
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally { setBusy(false) }
  }

  const go = (screen: LessonScreen) => {
    if (screen === 'model') select({ kind: 'model' })
    else if (screen === 'shapes') select({ kind: 'shapes' })
    else if (screen === 'geometry') select({ kind: 'geometry' })
    else if (screen === 'files') select({ kind: 'files' })
    else if (runs[0]) select({ kind: 'run', runId: runs[0].id, view: 'fields' })
  }

  return (
    <>
      <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 text-[13px] text-ink-3 hover:text-ink"><ArrowLeft size={14} /> All lessons</button>
      <p className="t-eyebrow mt-6">{scenarioById(lesson.scenario)?.title} · {lesson.minutes} min</p>
      <h2 className="t-title mt-2 text-[28px]">{lesson.title}</h2>
      <p className="mt-2 max-w-[560px] text-[14.5px] leading-relaxed text-ink-2">{lesson.summary}</p>
      <div className="mt-5 flex items-center gap-3">
        <Button variant="primary" onClick={() => void start()} disabled={busy}>{busy && <Spinner size={14} />} New project for this lesson</Button>
        {project && <span className="text-[12.5px] text-ink-3">or follow along in {project.name}</span>}
      </div>
      {error && <Notice tone="error" className="mt-4">{error}</Notice>}
      <ol className="mt-8 border-t">
        {lesson.steps.map((step, index) => (
          <li key={step.title} className="flex gap-5 border-b py-4">
            <label className="flex w-6 shrink-0 cursor-pointer justify-center pt-1">
              <input type="checkbox" aria-label={`Done: ${step.title}`} checked={done.has(index)} className="accent-[var(--color-primary)]"
                onChange={() => setDone((d) => { const n = new Set(d); if (n.has(index)) n.delete(index); else n.add(index); return n })} />
            </label>
            <div className="min-w-0 flex-1">
              <p className="text-[15px] font-medium">{step.title}</p>
              <p className="mt-1 text-[13.5px] leading-relaxed text-ink-2">{step.body}</p>
            </div>
            {step.screen && (
              <Button size="sm" className="shrink-0 self-start" onClick={() => go(step.screen!)} disabled={step.screen === 'run' && !runs[0]}
                title={step.screen === 'run' && !runs[0] ? 'Run the simulation first' : undefined}>
                {SCREEN_LABEL[step.screen]}
              </Button>
            )}
          </li>
        ))}
      </ol>
    </>
  )
}
