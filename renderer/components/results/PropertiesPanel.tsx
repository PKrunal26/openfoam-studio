import { useResultsStore, type PipelineItem } from '@/store/useResultsStore'
import { Select } from '@/components/ui/select'
import { Block, Segmented, Slider } from '@/components/ui/primitives'
import { COLORMAPS } from '@/lib/vtk/colormaps'
import { VECTOR_MAGNITUDE, type ComponentSelector } from '@/lib/vtk/fieldStats'
import type { FieldInfo } from '@/lib/vtk/resultsData'
import type { RepresentationMode } from '@/lib/vtk/ResultsEngine'
import type { DomainBounds, Vec3 } from '@/hooks/useResultsViewer'
import { cn } from '@/lib/cn'

const REPRESENTATIONS: { id: RepresentationMode; label: string }[] = [
  { id: 'surface', label: 'Surface' },
  { id: 'surfaceEdges', label: 'Surface with edges' },
  { id: 'wireframe', label: 'Wireframe' },
  { id: 'points', label: 'Points' },
]

const COMPONENTS: { value: ComponentSelector; label: string }[] = [
  { value: VECTOR_MAGNITUDE, label: 'Magnitude' },
  { value: 0, label: 'X' },
  { value: 1, label: 'Y' },
  { value: 2, label: 'Z' },
]

type RangeMode = PipelineItem['rangeMode']
const RANGE_MODES: { value: RangeMode; label: string; title: string }[] = [
  { value: 'auto', label: 'This step', title: 'Fit the colour scale to the current time step' },
  { value: 'allTime', label: 'Whole run', title: 'One scale for every time step, so frames can be compared' },
  { value: 'manual', label: 'Manual', title: 'Type the range' },
]

// Gradient previews mirroring the vtk.js colormap presets.
const COLORMAP_GRADIENT: Record<string, string> = {
  coolwarm: 'linear-gradient(90deg,#3b4cc0,#7b9ff9,#e0dbd8,#f49a7b,#b40426)',
  viridis: 'linear-gradient(90deg,#440154,#3b528b,#21918c,#5ec962,#fde725)',
  rainbow: 'linear-gradient(90deg,#000080,#0000ff,#00ffff,#7fff7f,#ffff00,#ff0000,#800000)',
  grayscale: 'linear-gradient(90deg,#000,#fff)',
}

const numberCls = 'field-input h-8 min-w-0 px-2 font-mono text-[12.5px] tabular-nums'

function Labeled({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block py-1">
      <span className="mb-1 block text-[13px] text-ink">{label}</span>
      {children}
    </label>
  )
}

// ── Plane controls (slice + clip) ────────────────────────────────────────────

const AXIS_NORMALS: Record<string, Vec3> = { X: [1, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1] }

function originForOffset(bounds: DomainBounds, normal: Vec3, t: number): Vec3 {
  const len = Math.hypot(normal[0], normal[1], normal[2]) || 1
  const n: Vec3 = [normal[0] / len, normal[1] / len, normal[2] / len]
  // extent of the bbox projected on the normal
  const ext =
    Math.abs((bounds.max[0] - bounds.min[0]) * n[0]) +
    Math.abs((bounds.max[1] - bounds.min[1]) * n[1]) +
    Math.abs((bounds.max[2] - bounds.min[2]) * n[2])
  const d = (t - 0.5) * ext
  return [bounds.center[0] + d * n[0], bounds.center[1] + d * n[1], bounds.center[2] + d * n[2]]
}

function PlaneControls({ item, bounds, update }: { item: PipelineItem; bounds: DomainBounds | null; update: (params: Record<string, unknown>) => void }) {
  const params = (item.params ?? {}) as { origin?: Vec3; normal?: Vec3; offsetT?: number }
  const normal = params.normal ?? [0, 0, 1]
  const offsetT = params.offsetT ?? 0.5
  const axis = Object.entries(AXIS_NORMALS).find(([, n]) => n[0] === normal[0] && n[1] === normal[1] && n[2] === normal[2])?.[0] ?? 'custom'

  const setNormal = (n: Vec3) => { if (bounds) update({ normal: n, origin: originForOffset(bounds, n, offsetT), offsetT }) }
  const setOffset = (t: number) => { if (bounds) update({ normal, origin: originForOffset(bounds, normal, t), offsetT: t }) }

  return (
    <Block label="Plane">
      <Segmented
        label="Plane normal" value={axis}
        options={[...Object.keys(AXIS_NORMALS).map((key) => ({ value: key, label: key })), { value: 'custom', label: 'Custom' }]}
        onChange={(key) => { const n = AXIS_NORMALS[key]; if (n) setNormal(n) }}
      />
      <div className="mt-2 grid grid-cols-3 gap-1.5">
        {([0, 1, 2] as const).map((i) => (
          <input
            key={i} type="number" step="any" title={`Normal ${'XYZ'[i]}`} aria-label={`Normal ${'XYZ'[i]}`} className={numberCls} value={normal[i]}
            onChange={(e) => { const n = [...normal] as Vec3; n[i] = Number(e.target.value); setNormal(n) }}
          />
        ))}
      </div>
      <div className="mt-2">
        <Slider label="Position" value={offsetT} min={0} max={1} step={0.01} onChange={setOffset} format={(v) => `${Math.round(v * 100)}%`} />
      </div>
    </Block>
  )
}

function NumberRow({ label, value, onChange, step = 'any', min }: { label: string; value: number; onChange: (v: number) => void; step?: string; min?: number }) {
  return (
    <Labeled label={label}>
      <input type="number" step={step} min={min} className={cn(numberCls, 'w-full')} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </Labeled>
  )
}

function Vec3Row({ label, value, onChange }: { label: string; value: Vec3; onChange: (v: Vec3) => void }) {
  return (
    <div className="py-1">
      <p className="mb-1 text-[13px] text-ink">{label}</p>
      <div className="grid grid-cols-3 gap-1.5">
        {([0, 1, 2] as const).map((i) => (
          <input
            key={i} type="number" step="any" aria-label={`${label} ${'xyz'[i]}`} className={numberCls} value={value[i]}
            onChange={(e) => { const v = [...value] as Vec3; v[i] = Number(e.target.value); onChange(v) }}
          />
        ))}
      </div>
    </div>
  )
}

export function PropertiesPanel({ fields, bounds }: { fields: FieldInfo[]; bounds: DomainBounds | null }) {
  const items = useResultsStore((s) => s.items)
  const selectedId = useResultsStore((s) => s.selectedId)
  const updateItem = useResultsStore((s) => s.updateItem)
  const item = items.find((i) => i.id === selectedId)

  if (!item) return <p className="mt-6 text-[13px] text-ink-3">Select a pipeline item to edit how it is drawn.</p>

  const fieldInfo = fields.find((f) => f.name === item.field)
  const isVector = (fieldInfo?.numComponents ?? 1) > 1
  const params = (item.params ?? {}) as Record<string, unknown>
  const updateParams = (patch: Record<string, unknown>) => updateItem(item.id, { params: { ...item.params, ...patch } })
  // Streamlines and glyphs are always colored by |U|.
  const fixedUColoring = item.type === 'streamlines' || item.type === 'glyphs'

  return (
    <div className="mt-6 border-t pt-5">
      <p className="t-eyebrow">Properties</p>
      <h3 className="t-title mt-1 truncate text-[16px]">{item.label}</h3>

      {(item.type === 'slice' || item.type === 'clip') && <div className="mt-5"><PlaneControls item={item} bounds={bounds} update={updateParams} /></div>}

      {item.type === 'glyphs' && (
        <Block label="Glyphs" className="mt-5">
          <NumberRow label="Every Nth point" step="1" min={1} value={(params.stride as number) ?? 2} onChange={(v) => updateParams({ stride: Math.max(1, Math.round(v)) })} />
          <NumberRow label="Scale" value={(params.scale as number) ?? 1} onChange={(v) => updateParams({ scale: v })} />
        </Block>
      )}

      {item.type === 'streamlines' && (
        <Block label="Seeding" className="mt-5">
          <NumberRow label="Seeds" step="1" min={1} value={(params.seeds as number) ?? 10} onChange={(v) => updateParams({ seeds: Math.max(1, Math.round(v)) })} />
          <Vec3Row label="Rake start" value={(params.p0 as Vec3) ?? [0, 0, 0]} onChange={(v) => updateParams({ p0: v })} />
          <Vec3Row label="Rake end" value={(params.p1 as Vec3) ?? [0, 0, 0]} onChange={(v) => updateParams({ p1: v })} />
        </Block>
      )}

      {item.type === 'iso' && (
        <Block label="Iso value" className="mt-5">
          <Slider
            label="Value" value={(params.value as number) ?? 0.5} min={(params.valueMin as number) ?? 0} max={(params.valueMax as number) ?? 1}
            step={(((params.valueMax as number) ?? 1) - ((params.valueMin as number) ?? 0)) / 200 || 0.005}
            onChange={(v) => updateParams({ value: v })} format={(v) => v.toPrecision(4)}
          />
          <input type="number" step="any" aria-label="Iso value" className={cn(numberCls, 'mt-1 w-full')} value={(params.value as number) ?? 0.5} onChange={(e) => updateParams({ value: Number(e.target.value) })} />
        </Block>
      )}

      <Block label="Field" className="mt-5">
        {fixedUColoring ? (
          <p className="text-[13px] text-ink-3">Coloured by velocity magnitude.</p>
        ) : (
          <>
            <Select title="Colour by" value={item.field ?? ''} onChange={(v) => updateItem(item.id, { field: v || null })}>
              <option value="">Solid colour</option>
              {fields.map((f) => <option key={f.name} value={f.name}>{f.name}</option>)}
            </Select>
            {item.field && isVector && (
              <div className="mt-2">
                <Segmented label="Component" value={item.component} options={COMPONENTS} onChange={(component) => updateItem(item.id, { component })} />
              </div>
            )}
          </>
        )}
      </Block>

      {item.field && (
        <Block label="Colour">
          <div className="grid grid-cols-4 gap-1.5" role="radiogroup" aria-label="Colormap">
            {COLORMAPS.map((c) => (
              <button
                key={c.id} type="button" role="radio" aria-checked={item.colormap === c.id} title={c.label}
                className={cn('h-8 outline-offset-1', item.colormap === c.id ? 'outline outline-2 outline-ink' : 'hover:outline hover:outline-1 hover:outline-line-strong')}
                style={{ background: COLORMAP_GRADIENT[c.id] ?? COLORMAP_GRADIENT.coolwarm }}
                onClick={() => updateItem(item.id, { colormap: c.id })}
              />
            ))}
          </div>
          <p className="mt-1.5 text-[12.5px] text-ink-3">{COLORMAPS.find((c) => c.id === item.colormap)?.label}</p>
          <div className="mt-3">
            <Segmented label="Colour range" value={item.rangeMode} options={RANGE_MODES} onChange={(mode) => updateItem(item.id, { rangeMode: mode })} />
          </div>
          {item.rangeMode === 'manual' && (
            <div className="mt-2 flex items-center gap-2">
              <input type="number" step="any" aria-label="Range minimum" className={cn(numberCls, 'w-full')} value={item.manualRange[0]} onChange={(e) => updateItem(item.id, { manualRange: [Number(e.target.value), item.manualRange[1]] })} />
              <span className="font-mono text-[11px] text-ink-3">to</span>
              <input type="number" step="any" aria-label="Range maximum" className={cn(numberCls, 'w-full')} value={item.manualRange[1]} onChange={(e) => updateItem(item.id, { manualRange: [item.manualRange[0], Number(e.target.value)] })} />
            </div>
          )}
        </Block>
      )}

      <Block label="Display">
        {item.type !== 'glyphs' && item.type !== 'streamlines' && (
          <Labeled label="Representation">
            <Select title="Representation" value={item.representation} onChange={(v) => updateItem(item.id, { representation: v as RepresentationMode })}>
              {REPRESENTATIONS.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
            </Select>
          </Labeled>
        )}
        <Slider label="Opacity" value={item.opacity} min={0} max={1} step={0.05} onChange={(v) => updateItem(item.id, { opacity: v })} format={(v) => `${Math.round(v * 100)}%`} />
      </Block>
    </div>
  )
}
