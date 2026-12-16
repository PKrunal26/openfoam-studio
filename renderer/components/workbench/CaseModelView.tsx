import { useEffect, useRef, useState, type ReactNode } from 'react'
import * as api from '@/lib/api'
import { reynoldsNumber, scenarioById, validateCaseModel, type CaseModel, type CaseModelIssue } from '@/lib/caseModel'
import { useProjectStore } from '@/store/useProjectStore'
import { Loading, Notice, Spinner } from '@/components/ui/primitives'
import { DemoChip } from '@/components/ui/PreviewBadge'

type Patch = (draft: CaseModel) => void

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-7">
      <h3 className="t-eyebrow mb-2 px-1">{title}</h3>
      <div className="divide-y overflow-hidden rounded-2xl border bg-paper">{children}</div>
    </section>
  )
}

function Row({ label, hint, issue, children }: { label: string; hint?: string; issue?: string; children: ReactNode }) {
  return (
    <label className="flex items-center gap-4 px-4 py-3">
      <span className="min-w-0 flex-1">
        <span className="block text-[14px]">{label}</span>
        {issue ? <span className="block text-[12.5px] text-bad">{issue}</span> : hint && <span className="block text-[12.5px] text-ink-3">{hint}</span>}
      </span>
      {children}
    </label>
  )
}

function NumberInput({ value, unit, onChange, invalid }: { value: number; unit: string; onChange: (v: number) => void; invalid?: boolean }) {
  const [text, setText] = useState(String(value))
  useEffect(() => { if (Number(text) !== value) setText(String(value)) }, [value]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <span className="flex items-center gap-2">
      <input
        inputMode="decimal" value={text} aria-invalid={invalid}
        className="field-input h-9 w-[120px] text-right tabular-nums"
        onChange={(e) => { setText(e.target.value); const n = Number(e.target.value); if (e.target.value.trim() !== '' && Number.isFinite(n)) onChange(n) }}
      />
      <span className="w-[44px] text-[13px] text-ink-3">{unit}</span>
    </span>
  )
}

function Choice<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <span className="flex rounded-lg bg-wash p-0.5">
      {options.map(([id, label]) => (
        <button key={id} type="button" onClick={() => onChange(id)}
          className={`rounded-md px-3 py-1.5 text-[13px] transition-colors ${value === id ? 'bg-paper font-medium text-ink shadow-[0_1px_3px_rgb(0_0_0/0.12)]' : 'text-ink-3 hover:text-ink'}`}>
          {label}
        </button>
      ))}
    </span>
  )
}

function regime(re: number): string {
  if (re < 2000) return 'Laminar regime'
  if (re < 4000) return 'Transitional regime'
  return 'Turbulent regime'
}

/** The Case Model as a form, beside its live JSON. Edits save automatically. */
export function CaseModelView() {
  const projectId = useProjectStore((s) => s.project?.id ?? null)
  const [model, setModel] = useState<CaseModel | null>(null)
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [error, setError] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (!projectId) return
    let live = true
    setModel(null); setError(null)
    api.getCaseModel(projectId).then((r) => { if (live) setModel(r.model) }).catch((e) => { if (live) setError(e instanceof Error ? e.message : String(e)) })
    return () => { live = false; if (timer.current) clearTimeout(timer.current) }
  }, [projectId])

  const update = (patch: Patch) => {
    if (!model || !projectId) return
    const next = structuredClone(model)
    patch(next)
    setModel(next)
    setState('saving')
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      api.saveCaseModel(projectId, next).then(() => setState('saved')).catch((e) => { setState('error'); setError(e instanceof Error ? e.message : String(e)) })
    }, 450)
  }

  if (error && !model) return <main className="min-w-0 flex-1 p-8"><Notice tone="error">{error}</Notice></main>
  if (!model) return <main className="min-w-0 flex-1"><Loading label="Loading the Case Model" /></main>

  const issues: CaseModelIssue[] = validateCaseModel(model)
  const issueAt = (path: string) => issues.find((i) => i.path === path)?.message
  const re = reynoldsNumber(model)
  const scenario = scenarioById(model.scenario)
  const mismatch = re >= 4000 && model.physics.turbulence === 'laminar'

  return (
    <main className="flex min-w-0 flex-1 overflow-hidden bg-wash">
      <div className="min-w-0 flex-1 overflow-y-auto px-8 pb-16 pt-8">
        <div className="mx-auto max-w-[640px]">
          <div className="flex items-center gap-3">
            <p className="t-eyebrow">{scenario?.title ?? model.scenario}</p>
            <span className="text-[12px] text-ink-3">
              {state === 'saving' ? <span className="inline-flex items-center gap-1.5"><Spinner size={11} /> Saving</span> : state === 'saved' ? 'Saved' : state === 'error' ? <span className="text-bad">Not saved</span> : ''}
            </span>
          </div>
          <h2 className="t-display mt-1 text-[32px]">Case Model</h2>
          <p className="mt-2 text-[15px] leading-relaxed text-ink-2">Everything about this simulation in one place. Every screen reads and edits it; OpenFOAM's files are generated from it.</p>
          <Notice tone="info" className="mt-5 rounded-xl text-[13px]">Preview P0: the Case Model is saved with the project, but runs still use the demo engine's recorded cavity case. The case compiler connects them in phase 3.</Notice>

          <div className="mt-6 flex items-center gap-5 rounded-2xl bg-gradient-to-br from-[#2997ff] to-[#0060d0] px-6 py-5 text-white">
            <div>
              <div className="text-[12.5px] font-medium text-white/80">Reynolds number</div>
              <div className="t-display text-[34px] tabular-nums">{Number.isFinite(re) ? Math.round(re).toLocaleString() : '—'}</div>
            </div>
            <div className="text-[13.5px] leading-snug text-white/90">
              <div className="font-semibold text-white">{Number.isFinite(re) ? regime(re) : 'Fix the inputs below'}</div>
              Speed × length ÷ viscosity
              {mismatch && <div className="mt-1 rounded-md bg-white/20 px-2 py-0.5 text-[12.5px]">Flow this fast is turbulent; consider k-ω SST.</div>}
            </div>
          </div>

          <Section title="Fluid">
            <Row label="Name"><input className="field-input h-9 w-[220px]" value={model.fluid.name} onChange={(e) => update((d) => { d.fluid.name = e.target.value })} /></Row>
            <Row label="Density" issue={issueAt('fluid.density')}><NumberInput value={model.fluid.density} unit="kg/m³" invalid={!!issueAt('fluid.density')} onChange={(v) => update((d) => { d.fluid.density = v })} /></Row>
            <Row label="Kinematic viscosity" hint="Air ≈ 1.5e-5, water ≈ 1e-6" issue={issueAt('fluid.kinematicViscosity')}><NumberInput value={model.fluid.kinematicViscosity} unit="m²/s" invalid={!!issueAt('fluid.kinematicViscosity')} onChange={(v) => update((d) => { d.fluid.kinematicViscosity = v })} /></Row>
          </Section>

          <Section title="Flow">
            <Row label={model.scenario === 'teaching-cavity' ? 'Lid speed' : 'Inlet speed'} issue={issueAt('flow.speed')}><NumberInput value={model.flow.speed} unit="m/s" invalid={!!issueAt('flow.speed')} onChange={(v) => update((d) => { d.flow.speed = v })} /></Row>
            <Row label="Reference length" hint={model.scenario === 'pipe-flow' ? 'Pipe diameter' : model.scenario === 'teaching-cavity' ? 'Cavity width' : 'Length of the part'} issue={issueAt('flow.referenceLength')}><NumberInput value={model.flow.referenceLength} unit="m" invalid={!!issueAt('flow.referenceLength')} onChange={(v) => update((d) => { d.flow.referenceLength = v })} /></Row>
          </Section>

          <Section title="Physics">
            <Row label="Turbulence"><Choice value={model.physics.turbulence} options={[['laminar', 'Laminar'], ['kOmegaSST', 'k-ω SST']]} onChange={(v) => update((d) => { d.physics.turbulence = v })} /></Row>
            <Row label="Time"><Choice value={model.physics.timeMode} options={[['steady', 'Steady'], ['transient', 'Transient']]} onChange={(v) => update((d) => { d.physics.timeMode = v })} /></Row>
          </Section>

          <Section title="Mesh and run">
            <Row label="Mesh fineness" hint="Finer is more accurate and slower"><Choice value={model.mesh.fineness} options={[['coarse', 'Coarse'], ['medium', 'Medium'], ['fine', 'Fine']]} onChange={(v) => update((d) => { d.mesh.fineness = v })} /></Row>
            <Row label={model.physics.timeMode === 'steady' ? 'Iterations' : 'End time'} issue={issueAt('run.endTime')}><NumberInput value={model.run.endTime} unit={model.physics.timeMode === 'steady' ? 'its' : 's'} invalid={!!issueAt('run.endTime')} onChange={(v) => update((d) => { d.run.endTime = v })} /></Row>
          </Section>

          <Section title="Geometry">
            <Row label="Domain" hint="Built in the Geometry Studio (phase 1)"><span className="text-[13.5px] text-ink-2">{model.geometry.domain === 'wind-tunnel' ? 'Wind tunnel' : model.geometry.domain === 'pipe-interior' ? 'Pipe interior' : 'Box'}</span></Row>
            <Row label="Parts"><span className="text-[13.5px] text-ink-3">{model.geometry.parts.length ? `${model.geometry.parts.length} parts` : 'None yet'}</span></Row>
          </Section>
        </div>
      </div>

      <aside className="hidden w-[380px] shrink-0 flex-col border-l bg-paper xl:flex">
        <div className="flex items-center justify-between border-b px-5 py-3">
          <span className="text-[13px] font-semibold">project.json</span>
          <DemoChip>Live</DemoChip>
        </div>
        <pre className="min-h-0 flex-1 overflow-auto px-5 py-4 font-mono text-[12px] leading-[1.6] text-ink-2">{JSON.stringify(model, null, 2)}</pre>
      </aside>
    </main>
  )
}
