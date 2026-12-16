import { useEffect, useState } from 'react'
import { useCaseModelStore } from '@/store/useCaseModelStore'
import { reynoldsNumber, scenarioById, validateCaseModel, type CaseModel } from '@/lib/caseModel'
import { useProjectStore } from '@/store/useProjectStore'
import { Block, Loading, Notice, Readout, Segmented, formatNumber } from '@/components/ui/primitives'
import { DemoChip } from '@/components/ui/PreviewBadge'
import { cn } from '@/lib/cn'
import { Frame } from './Frame'

type Patch = (draft: CaseModel) => void

/** A Case Model value: label and unit above a mono input; commits on blur or Enter, Escape reverts. */
function ValueField({ label, unit, hint, value, issue, text, onCommit }: {
  label: string
  unit?: string
  hint?: string
  value: number | string
  issue?: string
  text?: boolean
  onCommit: (value: string) => void
}) {
  const shown = typeof value === 'number' ? formatNumber(value) : value
  const [draft, setDraft] = useState(shown)
  const [focused, setFocused] = useState(false)
  useEffect(() => { if (!focused) setDraft(shown) }, [shown, focused])
  const commit = () => { setFocused(false); if (draft !== shown) onCommit(draft) }
  return (
    <div className="py-2">
      <div className="mb-1.5 flex items-baseline justify-between gap-2">
        <span className="truncate text-[13px] font-medium">{label}</span>
        {unit && <span className="shrink-0 font-mono text-[11.5px] text-ink-3">{unit}</span>}
      </div>
      <input
        type="text" spellCheck={false} aria-label={label} aria-invalid={!!issue}
        className={cn('field-input text-[13px]', !text && 'font-mono tabular-nums')}
        value={draft}
        onFocus={() => setFocused(true)}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
          if (e.key === 'Escape') { setDraft(shown); setFocused(false); e.currentTarget.blur() }
        }}
      />
      {issue ? <p className="mt-1 text-[12.5px] text-bad">{issue}</p> : hint && <p className="mt-1 text-[12.5px] text-ink-3">{hint}</p>}
    </div>
  )
}

function regime(re: number): string {
  if (!Number.isFinite(re)) return '—'
  if (re < 2000) return 'Laminar'
  if (re < 4000) return 'Transitional'
  return 'Turbulent'
}

const toNumber = (text: string) => (text.trim() === '' ? NaN : Number(text))

/** The Case Model as forms in the Inspector, with its saved JSON beside it. */
export function CaseModelView() {
  const projectId = useProjectStore((s) => s.project?.id ?? null)
  const { model, state, error, load, set } = useCaseModelStore()

  useEffect(() => { if (projectId) void load(projectId) }, [projectId, load])

  if (!model) {
    return state === 'error'
      ? <main className="min-w-0 flex-1 p-8"><Notice tone="error">{error}</Notice></main>
      : <main className="min-w-0 flex-1"><Loading label="Loading the Case Model" /></main>
  }

  const update = (patch: Patch) => { const next = structuredClone(model); patch(next); set(next) }
  const issues = validateCaseModel(model)
  const issueAt = (path: string) => issues.find((i) => i.path === path)?.message
  const re = reynoldsNumber(model)
  const steady = model.physics.timeMode === 'steady'
  const footer = state === 'saving' ? 'Saving project.json' : state === 'saved' ? 'Saved · project.json' : state === 'error' ? `Not saved · ${error}` : 'project.json'

  return (
    <>
      <Frame eyebrow={scenarioById(model.scenario)?.title ?? 'Simulation'} title="Case Model" footer={footer}>
        <Block label="Flow regime">
          <Readout label="Reynolds number" value={Number.isFinite(re) ? Math.round(re).toLocaleString() : '—'} />
          <Readout label="Regime" value={regime(re)} />
          {re >= 4000 && model.physics.turbulence === 'laminar' && (
            <Notice tone="warning" className="mt-2">Flow this fast is turbulent. Choose k-ω SST below.</Notice>
          )}
        </Block>

        <Block label="Fluid">
          <ValueField label="Name" text value={model.fluid.name} onCommit={(v) => update((d) => { d.fluid.name = v })} />
          <ValueField label="Density" unit="kg/m³" value={model.fluid.density} issue={issueAt('fluid.density')} onCommit={(v) => update((d) => { d.fluid.density = toNumber(v) })} />
          <ValueField label="Kinematic viscosity" unit="m²/s" hint="Air 1.5e-5, water 1e-6" value={model.fluid.kinematicViscosity} issue={issueAt('fluid.kinematicViscosity')} onCommit={(v) => update((d) => { d.fluid.kinematicViscosity = toNumber(v) })} />
        </Block>

        <Block label="Flow">
          <ValueField label={model.scenario === 'teaching-cavity' ? 'Lid speed' : 'Inlet speed'} unit="m/s" value={model.flow.speed} issue={issueAt('flow.speed')} onCommit={(v) => update((d) => { d.flow.speed = toNumber(v) })} />
          <ValueField
            label="Reference length" unit="m" value={model.flow.referenceLength} issue={issueAt('flow.referenceLength')}
            hint={model.scenario === 'pipe-flow' ? 'Pipe diameter' : model.scenario === 'teaching-cavity' ? 'Cavity width' : 'Length of the part'}
            onCommit={(v) => update((d) => { d.flow.referenceLength = toNumber(v) })}
          />
        </Block>

        <Block label="Physics">
          <div className="grid gap-3">
            <Segmented label="Turbulence" value={model.physics.turbulence} onChange={(v) => update((d) => { d.physics.turbulence = v })}
              options={[{ value: 'laminar', label: 'Laminar' }, { value: 'kOmegaSST', label: 'k-ω SST' }]} />
            <Segmented label="Time" value={model.physics.timeMode} onChange={(v) => update((d) => { d.physics.timeMode = v })}
              options={[{ value: 'steady', label: 'Steady' }, { value: 'transient', label: 'Transient' }]} />
          </div>
        </Block>

        <Block label="Mesh and run">
          <Segmented label="Mesh fineness" value={model.mesh.fineness} onChange={(v) => update((d) => { d.mesh.fineness = v })}
            options={[{ value: 'coarse', label: 'Coarse' }, { value: 'medium', label: 'Medium' }, { value: 'fine', label: 'Fine' }]} />
          <ValueField label={steady ? 'Iterations' : 'End time'} unit={steady ? '' : 's'} value={model.run.endTime} issue={issueAt('run.endTime')} onCommit={(v) => update((d) => { d.run.endTime = toNumber(v) })} />
        </Block>

        <Block label="Geometry">
          <Readout label="Domain" value={model.geometry.domain === 'wind-tunnel' ? 'Wind tunnel' : model.geometry.domain === 'pipe-interior' ? 'Pipe interior' : 'Box'} />
          <Readout label="Parts" value={model.geometry.parts.length} />
        </Block>
      </Frame>

      <main className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-11 shrink-0 items-center gap-3 border-b px-4">
          <span className="font-mono text-[12.5px]">project.json</span>
          <span className="hidden truncate text-[12.5px] text-ink-3 xl:inline">Read-only. Edit with the forms.</span>
          <div className="flex-1" />
          <DemoChip>Not compiled until phase 3</DemoChip>
        </div>
        <pre className="min-h-0 flex-1 overflow-auto bg-wash px-5 py-4 font-mono text-[12.5px] leading-[1.65] text-ink-2">{JSON.stringify(model, null, 2)}</pre>
      </main>
    </>
  )
}
