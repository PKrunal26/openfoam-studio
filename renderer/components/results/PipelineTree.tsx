import { Eye, EyeOff, Trash2, Layers, Square, Scissors, Wind, Mountain, MoveRight, Slice } from 'lucide-react'
import { Button } from '@/components/ui/primitives'
import { cn } from '@/lib/cn'
import { useResultsStore, type PipelineItem } from '@/store/useResultsStore'

export type DerivedType = 'slice' | 'clip' | 'glyphs' | 'streamlines' | 'iso'

const ADD_OPTIONS: { type: DerivedType; label: string; hint: string; Icon: React.ComponentType<{ size?: number; className?: string }> }[] = [
  { type: 'slice', label: 'Slice', hint: 'A plane cut through the field', Icon: Slice },
  { type: 'clip', label: 'Clip', hint: 'Remove one side of a plane', Icon: Scissors },
  { type: 'glyphs', label: 'Vector glyphs', hint: 'Arrows along the flow', Icon: MoveRight },
  { type: 'streamlines', label: 'Streamlines', hint: 'Paths traced through the velocity', Icon: Wind },
  { type: 'iso', label: 'Iso-surface', hint: 'Where a field equals one value', Icon: Mountain },
]

// Mesh and boundary patches are intrinsic to the case: only derived objects
// (slices, streamlines, ...) can be deleted from the pipeline.
const DELETABLE = new Set(['slice', 'clip', 'glyphs', 'streamlines', 'iso'])

function TreeRow({ item }: { item: PipelineItem }) {
  const selectedId = useResultsStore((s) => s.selectedId)
  const select = useResultsStore((s) => s.select)
  const updateItem = useResultsStore((s) => s.updateItem)
  const removeItem = useResultsStore((s) => s.removeItem)
  const selected = item.id === selectedId

  return (
    <li className={cn('group relative flex h-8 items-center', selected ? 'bg-primary-tint' : 'hover:bg-wash')}>
      {selected && <span className="absolute inset-y-0 left-0 w-[3px] bg-primary" />}
      <button
        type="button" title={item.visible ? 'Hide' : 'Show'} aria-label={item.visible ? `Hide ${item.label}` : `Show ${item.label}`}
        onClick={() => updateItem(item.id, { visible: !item.visible })}
        className={cn('flex h-8 w-8 shrink-0 items-center justify-center hover:text-ink', item.visible ? 'text-ink-2' : 'text-ink-4')}
      >
        {item.visible ? <Eye size={14} /> : <EyeOff size={14} />}
      </button>
      <button type="button" onClick={() => select(item.id)} aria-current={selected ? 'true' : undefined} className={cn('flex h-full min-w-0 flex-1 items-center gap-2 pr-2 text-left text-[13px]', selected && 'font-medium', !item.visible && 'text-ink-3')}>
        {item.type === 'mesh' ? <Layers size={13} className="shrink-0 text-ink-3" /> : <Square size={13} className="shrink-0 text-ink-3" />}
        <span className="min-w-0 flex-1 truncate">{item.label}</span>
        {item.field && <span className="shrink-0 font-mono text-[11px] font-normal text-ink-3">{item.field}</span>}
      </button>
      {DELETABLE.has(item.type) && (
        <button type="button" title="Delete" aria-label={`Delete ${item.label}`} onClick={() => removeItem(item.id)} className="mr-1 hidden h-7 w-7 items-center justify-center text-ink-3 hover:text-bad group-hover:flex">
          <Trash2 size={13} />
        </button>
      )}
    </li>
  )
}

/**
 * The objects drawn in the viewport, then the filters that add more. The
 * filters stay on screen (not behind a menu) so slices and streamlines are
 * found; they are disabled until the results have loaded.
 */
export function PipelineTree({ onAdd }: { onAdd?: (type: DerivedType) => void }) {
  const items = useResultsStore((s) => s.items)
  const mesh = items.filter((i) => i.type === 'mesh')
  const patches = items.filter((i) => i.type === 'patch')
  const derived = items.filter((i) => i.type !== 'mesh' && i.type !== 'patch')

  return (
    <div>
      <h3 className="t-eyebrow mb-1.5">Pipeline</h3>
      <ul className="-mx-5">{mesh.map((i) => <TreeRow key={i.id} item={i} />)}</ul>
      {patches.length > 0 && (
        <>
          <h4 className="pb-1 pt-3 text-[12px] text-ink-3">Boundaries</h4>
          <ul className="-mx-5">{patches.map((i) => <TreeRow key={i.id} item={i} />)}</ul>
        </>
      )}
      {derived.length > 0 && (
        <>
          <h4 className="pb-1 pt-3 text-[12px] text-ink-3">Objects</h4>
          <ul className="-mx-5">{derived.map((i) => <TreeRow key={i.id} item={i} />)}</ul>
        </>
      )}
      <h4 className="pb-1.5 pt-4 text-[12px] text-ink-3">Add to the view</h4>
      <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Add to the view">
        {ADD_OPTIONS.map(({ type, label, hint, Icon }) => (
          <Button
            key={type} size="xs" className="justify-start font-normal"
            disabled={!onAdd} title={onAdd ? hint : 'Available once the results have loaded'}
            onClick={() => onAdd?.(type)}
          >
            <Icon size={13} className="shrink-0 text-ink-3" />{label}
          </Button>
        ))}
      </div>
    </div>
  )
}
