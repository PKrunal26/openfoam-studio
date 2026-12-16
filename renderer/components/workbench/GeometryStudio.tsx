import { useEffect, useMemo, useState } from 'react'
import { Box, Circle, Cylinder, Focus, Maximize, Trash2 } from 'lucide-react'
import { LIBRARY, addLibraryItem, addPart, removePart, updatePart, windTunnel, type GeometryPart, type PartKind, type Vec3 } from '@/lib/caseModel'
import { useCaseModelStore } from '@/store/useCaseModelStore'
import { useProjectStore } from '@/store/useProjectStore'
import { Block, Button, IconButton, Loading, Notice, Readout, Segmented, Switch, formatNumber } from '@/components/ui/primitives'
import { cn } from '@/lib/cn'
import { Frame } from './Frame'
import { ShapeViewport, type FrameRequest, type TransformMode } from './ShapeViewport'

const KIND_ICON: Record<string, typeof Box> = { box: Box, cylinder: Cylinder, sphere: Circle }
const AXES = ['x', 'y', 'z'] as const

/** One number in a vector row; commits on blur or Enter so typing "0." is not rejected. */
function AxisInput({ axis, value, onCommit, positive }: { axis: string; value: number; onCommit: (v: number) => void; positive?: boolean }) {
  const [text, setText] = useState(formatNumber(value))
  useEffect(() => setText(formatNumber(value)), [value])
  const commit = () => {
    const n = Number(text)
    if (text.trim() === '' || !Number.isFinite(n) || (positive && n <= 0)) { setText(formatNumber(value)); return }
    if (n !== value) onCommit(n)
  }
  return (
    <label className="flex min-w-0 flex-1 items-center border border-line-strong focus-within:border-primary">
      <span className="w-5 shrink-0 text-center font-mono text-[11px] text-ink-3">{axis}</span>
      <input
        value={text} inputMode="decimal" aria-label={axis}
        className="h-8 min-w-0 flex-1 bg-transparent pr-2 text-right font-mono text-[12.5px] tabular-nums outline-none"
        onChange={(e) => setText(e.target.value)} onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
      />
    </label>
  )
}

function VectorRow({ label, unit, value, onCommit, positive }: { label: string; unit: string; value: Vec3; onCommit: (v: Vec3) => void; positive?: boolean }) {
  return (
    <div className="py-1.5">
      <div className="mb-1 flex items-baseline justify-between text-[13px]"><span>{label}</span><span className="font-mono text-[11px] text-ink-3">{unit}</span></div>
      <div className="flex gap-1.5">
        {AXES.map((axis, i) => (
          <AxisInput key={axis} axis={axis} value={value[i]} positive={positive}
            onCommit={(n) => { const next = [...value] as Vec3; next[i] = n; onCommit(next) }} />
        ))}
      </div>
    </div>
  )
}

/** Geometry Studio: build the body from simple parts inside a wind tunnel. */
export function GeometryStudio() {
  const projectId = useProjectStore((s) => s.project?.id ?? null)
  const { model, state, error, load, set } = useCaseModelStore()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [mode, setMode] = useState<TransformMode>('translate')
  const [frame, setFrame] = useState<FrameRequest>({ target: 'parts', nonce: 0 })

  useEffect(() => { if (projectId) void load(projectId) }, [projectId, load])

  const parts = model?.geometry.parts ?? []
  const selected = parts.find((p) => p.id === selectedId) ?? null
  const isTunnel = model?.geometry.domain === 'wind-tunnel'
  const tunnel = useMemo(() => (model && isTunnel ? windTunnel(model) : null), [model, isTunnel])
  const length = tunnel?.length ?? model?.flow.referenceLength ?? 1

  const add = (kind: PartKind) => {
    if (!model) return
    const result = addPart(model, kind)
    set(result.model)
    setSelectedId(result.part.id)
  }
  const addItem = (itemId: string) => {
    if (!model) return
    const result = addLibraryItem(model, itemId)
    set(result.model)
    setSelectedId(result.ids[0] ?? null)
    setFrame((f) => ({ target: 'parts', nonce: f.nonce + 1 }))
  }
  const patch = (id: string, change: Partial<Omit<GeometryPart, 'id'>>) => { if (model) set(updatePart(model, id, change)) }
  const remove = (id: string) => {
    if (!model) return
    set(removePart(model, id))
    if (selectedId === id) setSelectedId(null)
  }

  // W / E / R pick the gizmo, Delete removes, Escape clears; never while typing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement
      if (target.closest('input, textarea, [contenteditable="true"], .monaco-editor')) return
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const key = e.key.toLowerCase()
      if (key === 'w') setMode('translate')
      else if (key === 'e') setMode('rotate')
      else if (key === 'r') setMode('scale')
      else if (key === 'escape') setSelectedId(null)
      else if ((key === 'delete' || key === 'backspace') && selectedId) { e.preventDefault(); remove(selectedId) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (!model) {
    return state === 'error'
      ? <main className="min-w-0 flex-1 p-8"><Notice tone="error">{error}</Notice></main>
      : <main className="min-w-0 flex-1"><Loading label="Loading the shapes" /></main>
  }

  const tunnelSize = tunnel ? tunnel.max.map((m, i) => m - tunnel.min[i]) : null
  const saveText = state === 'saving' ? 'Saving' : state === 'saved' ? 'Saved to project.json' : state === 'error' ? `Not saved: ${error}` : 'project.json'

  return (
    <>
      <Frame eyebrow="Geometry" title="Shape builder" footer={saveText}>
        <Block label="Add a shape">
          <div className="grid grid-cols-3 gap-1.5">
            <Button size="sm" onClick={() => add('box')}><Box size={14} /> Box</Button>
            <Button size="sm" onClick={() => add('cylinder')}><Cylinder size={14} /> Cylinder</Button>
            <Button size="sm" onClick={() => add('sphere')}><Circle size={14} /> Sphere</Button>
          </div>
        </Block>

        <Block label="Parts library">
          <div className="grid grid-cols-2 gap-1.5">
            {LIBRARY.map((item) => (
              <Button key={item.id} size="sm" title={item.summary} onClick={() => addItem(item.id)}>{item.title}</Button>
            ))}
          </div>
          <p className="mt-2 text-[12.5px] leading-snug text-ink-3">Built from simple parts, sized to the reference length. Edit or delete any piece below.</p>
        </Block>

        <Block label="Parts" action={<span className="font-mono text-[11px] text-ink-4">{parts.length}</span>}>
          {parts.length === 0 ? (
            <p className="text-[13px] leading-relaxed text-ink-3">No shapes yet. Add one above; it lands on the ground in the middle of the tunnel.</p>
          ) : (
            <ul className="-mx-5">
              {parts.map((part) => {
                const Icon = KIND_ICON[part.kind] ?? Box
                const isSelected = part.id === selectedId
                return (
                  <li key={part.id} className={cn('group flex h-9 items-center', isSelected ? 'bg-primary-tint' : 'hover:bg-wash')}>
                    <button type="button" onClick={() => setSelectedId(part.id)} aria-current={isSelected || undefined}
                      className={cn('flex h-full min-w-0 flex-1 items-center gap-2.5 pl-5 text-left text-[13px]', isSelected && 'font-medium')}>
                      <Icon size={14} className={isSelected ? 'text-primary-ink' : 'text-ink-3'} />
                      <span className="min-w-0 flex-1 truncate">{part.name}</span>
                      {part.hole && <span className="font-mono text-[11px] text-bad">hole</span>}
                    </button>
                    <IconButton label={`Delete ${part.name}`} className="mr-3 opacity-0 group-hover:opacity-100 focus-visible:opacity-100" onClick={() => remove(part.id)}><Trash2 size={14} /></IconButton>
                  </li>
                )
              })}
            </ul>
          )}
        </Block>

        {selected && (
          <Block label="Selected part">
            <input
              className="field-input h-8 text-[13.5px]" aria-label="Part name" value={selected.name}
              onChange={(e) => patch(selected.id, { name: e.target.value })}
            />
            <VectorRow label="Position" unit="m" value={selected.position} onCommit={(v) => patch(selected.id, { position: v })} />
            <VectorRow label="Size" unit="m" positive value={selected.size} onCommit={(v) => patch(selected.id, { size: v })} />
            <VectorRow label="Turn" unit="deg" value={selected.rotation ?? [0, 0, 0]} onCommit={(v) => patch(selected.id, { rotation: v })} />
            <Switch label="Cut as a hole" hint="Removes material where it overlaps solid parts." checked={selected.hole} onChange={(hole) => patch(selected.id, { hole })} />
          </Block>
        )}

        {tunnel && tunnelSize && (
          <Block label="Wind tunnel">
            <Readout label="Body length" value={formatNumber(tunnel.length)} unit="m" />
            <Readout label="Tunnel" value={tunnelSize.map((v) => formatNumber(v, 3)).join(' × ')} unit="m" />
            <p className="mt-2 text-[12.5px] leading-snug text-ink-3">Sized from the shapes: 3 body lengths ahead, 8 behind, 3 to each side and above. Air enters on the left face.</p>
          </Block>
        )}
        {!isTunnel && (
          <Notice tone="info" className="mt-6">This scenario's flow domain ({model.geometry.domain === 'pipe-interior' ? 'pipe interior' : 'box'}) is not drawn yet. Shapes are saved with the project.</Notice>
        )}
        <p className="mt-6 text-[12.5px] leading-snug text-ink-3">Run simulation meshes these shapes with snappyHexMesh and solves with simpleFoam. Holes are drawn but not cut yet.</p>
      </Frame>

      <main className="relative min-w-0 flex-1">
        <ShapeViewport
          parts={parts} tunnel={tunnel} length={length} selectedId={selectedId} mode={mode} frame={frame}
          onSelect={setSelectedId}
          onChange={(id, change) => patch(id, change)}
        />
        <div className="pop absolute left-3 top-3 z-10 flex items-center gap-1 p-1">
          <div className="w-[210px]">
            <Segmented label="Gizmo" size="sm" value={mode} onChange={setMode} options={[
              { value: 'translate', label: 'Move', title: 'Move (W)' },
              { value: 'rotate', label: 'Turn', title: 'Turn (E)' },
              { value: 'scale', label: 'Size', title: 'Size (R)' },
            ]} />
          </div>
          <IconButton label="Fit the shapes" onClick={() => setFrame((f) => ({ target: 'parts', nonce: f.nonce + 1 }))}><Focus size={15} /></IconButton>
          {tunnel && <IconButton label="Fit the tunnel" onClick={() => setFrame((f) => ({ target: 'tunnel', nonce: f.nonce + 1 }))}><Maximize size={15} /></IconButton>}
        </div>
        {parts.length === 0 && (
          <div className="pointer-events-none absolute inset-x-0 bottom-6 flex justify-center">
            <span className="pop px-3 py-2 text-[13px] text-ink-2">Add a box, cylinder or sphere from the left to start.</span>
          </div>
        )}
        <span className="pointer-events-none absolute bottom-3 right-3 font-mono text-[11px] text-ink-3">Drag to orbit · right-drag to pan · W E R gizmo · Delete removes</span>
      </main>
    </>
  )
}
