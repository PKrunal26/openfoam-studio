import { useEffect, useState } from 'react'
import { useCaseModelStore } from '@/store/useCaseModelStore'
import { applyQuickEdit, reynoldsNumber, scenarioById, validateCaseModel, type CaseModel } from '@/lib/caseModel'
import { useProjectStore } from '@/store/useProjectStore'
import { Block, Button, Loading, Notice, Readout, Segmented, formatNumber } from '@/components/ui/primitives'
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

/** Plain-language changes, applied without an AI key; anything not understood is listed back. */
function QuickEdit({ model, onApply }: { model: CaseModel; onApply: (next: CaseModel) => void }) {
  const [text, setText] = useState('')
  const [result, setResult] = useState<{ changes: string[]; unknown: string[] } | null>(null)
  const submit = () => {
    if (!text.trim()) return
    const out = applyQuickEdit(model, text)
    if (out.changes.length) onApply(out.model)
    setResult({ changes: out.changes, unknown: out.unknown })
    if (!out.unknown.length) setText('')
  }
  return (
    <div className="shrink-0 border-b px-4 py-3">
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); submit() }}>
        <input
          className="field-input h-8 min-w-0 flex-1 text-[13px]" aria-label="Quick edit" spellCheck={false}
          placeholder="Type a change: speed 20 m/s, water, finer mesh, add a car, heat the body to 80 °C"
          value={text} onChange={(e) => setText(e.target.value)}
        />
        <Button size="sm" type="submit" disabled={!text.trim()}>Apply</Button>
      </form>
      {result && (
        <p className="mt-1.5 text-[12.5px] text-ink-3">
          {result.changes.length > 0 && <span className="text-ink-2">{result.changes.join(' · ')}</span>}
          {result.changes.length > 0 && result.unknown.length > 0 && ' · '}
          {result.unknown.length > 0 && <span className="text-bad">Not understood: {result.unknown.join(', ')}. Ask the Assistant.</span>}
        </p>
      )}
    </div>
  )
}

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
          {re >= 4000 && model.physics.turbulence === 'laminar' && model.scenario !== 'dam-break' && (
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

        {model.geometry.domain !== 'box' && (
          <Block label="Heat and dye">
            <Segmented label="Carried by the flow" value={model.physics.scalar?.kind ?? 'off'}
              onChange={(v) => update((d) => {
                if (v === 'off') delete d.physics.scalar
                else d.physics.scalar = v === 'heat' ? { kind: 'heat', ambient: 20, source: 60 } : { kind: 'dye', ambient: 0, source: 1 }
              })}
              options={[{ value: 'off', label: 'Off' }, { value: 'heat', label: 'Heat' }, { value: 'dye', label: 'Dye' }]} />
            {model.physics.scalar?.kind === 'heat' && (
              <>
                <ValueField label="Incoming temperature" unit="°C" value={model.physics.scalar.ambient} onCommit={(v) => update((d) => { if (d.physics.scalar) d.physics.scalar.ambient = toNumber(v) })} />
                <ValueField label="Parts held at" unit="°C" value={model.physics.scalar.source} onCommit={(v) => update((d) => { if (d.physics.scalar) d.physics.scalar.source = toNumber(v) })} />
              </>
            )}
            {model.physics.scalar && (
              <p className="mt-1 text-[12.5px] leading-snug text-ink-3">
                {model.physics.scalar.kind === 'heat' ? 'Temperature is carried and spread by the flow; it does not make warm air rise.' : 'The parts release dye at concentration 1; colour Fields by dye to see where it goes.'}
              </p>
            )}
          </Block>
        )}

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
          {model.geometry.domain !== 'box' && <span className="shrink-0 text-[12.5px] text-ink-3">Compiled into OpenFOAM files when saved and on every run</span>}
        </div>
        <QuickEdit model={model} onApply={set} />
        <pre className="min-h-0 flex-1 overflow-auto bg-wash px-5 py-4 font-mono text-[12.5px] leading-[1.65] text-ink-2">{JSON.stringify(model, null, 2)}</pre>
      </main>
    </>
  )
}
