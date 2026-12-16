import { useEffect, useState } from 'react'
import { FileCode, RotateCcw } from 'lucide-react'
import { applyBoundaryType, applyField, SECTION_LABELS, validateField, type SetupField, type SetupItem } from '@/lib/foam/deriveSetup'
import type { SetupState } from '@/hooks/useSetup'
import { useEditorStore } from '@/store/useEditorStore'
import { useProjectStore } from '@/store/useProjectStore'
import { useWorkbenchStore } from '@/store/useWorkbenchStore'
import { Block, Button, ChangedMark, Notice, Readout, Spinner } from '@/components/ui/primitives'
import { Select } from '@/components/ui/select'
import { cn } from '@/lib/cn'
import { Frame } from './Frame'

function FieldLabel({ field, changed }: { field: SetupField; changed: boolean }) {
  return (
    <span className="flex min-w-0 items-baseline gap-1.5 text-[13px] font-medium" title={`${field.file}${field.path ? ` · ${field.path.join(' › ')}` : ''}`}>
      <span className="truncate">{field.label}</span>
      {field.symbol && <span className="font-mono text-[12px] font-normal text-ink-3">{field.symbol}</span>}
      {changed && <span className="self-center"><ChangedMark /></span>}
    </span>
  )
}

function FieldRow({ field, changed, disabled, onCommit }: { field: SetupField; changed: boolean; disabled: boolean; onCommit: (field: SetupField, value: string) => void }) {
  const [draft, setDraft] = useState(field.value)
  const [focused, setFocused] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { if (!focused) { setDraft(field.value); setError(null) } }, [field.value, focused])

  const commit = () => {
    setFocused(false)
    if (draft === field.value) { setError(null); return }
    const problem = validateField(field, draft)
    if (problem) { setError(problem); return }
    setError(null)
    onCommit(field, draft)
  }

  return (
    <div className="py-2">
      <div className="mb-1.5 flex items-baseline justify-between gap-2">
        <FieldLabel field={field} changed={changed} />
        {field.unit && <span className="shrink-0 font-mono text-[11.5px] text-ink-3">{field.unit}</span>}
      </div>
      {field.control === 'readonly' ? (
        <div className="t-mono truncate bg-wash px-2.5 py-2 text-[12.5px] text-ink-2" title="Edit this value in the file">{field.value}</div>
      ) : field.control === 'enum' ? (
        <Select title={field.label} value={field.value} disabled={disabled} onChange={(value) => { if (value !== field.value) onCommit(field, value) }}>
          {(field.options ?? []).map((option) => <option key={option} value={option}>{option}</option>)}
        </Select>
      ) : (
        <input
          type="text" spellCheck={false} disabled={disabled} aria-label={field.label} aria-invalid={!!error}
          className={cn('field-input font-mono text-[13px]', field.control === 'number' && 'tabular-nums')}
          value={draft}
          onFocus={() => setFocused(true)}
          onChange={(event) => { setDraft(event.target.value); if (error) setError(validateField(field, event.target.value)) }}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') { event.currentTarget.blur() }
            if (event.key === 'Escape') { setDraft(field.value); setError(null); setFocused(false); event.currentTarget.blur() }
          }}
        />
      )}
      {error && <p className="mt-1 text-[12px] leading-snug text-bad" role="alert">{error}</p>}
      {!error && field.hint && <p className="mt-1 text-[12px] leading-snug text-ink-3">{field.hint}</p>}
    </div>
  )
}

export function SetupInspector({ itemId, setup }: { itemId: string; setup: SetupState }) {
  const project = useProjectStore((s) => s.project)
  const executionAllowed = useProjectStore((s) => s.executionAllowed)
  const select = useWorkbenchStore((s) => s.select)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const item: SetupItem | undefined = setup.sections.flatMap((section) => section.items).find((candidate) => candidate.id === itemId)

  useEffect(() => setSaveError(null), [itemId])

  if (!item || !project) {
    return (
      <Frame eyebrow="Setup" title="Not in this case">
        <p className="text-[13.5px] text-ink-3">{setup.loading ? 'Reading the case files.' : 'This setting is no longer in the case files. Choose another item on the left.'}</p>
      </Frame>
    )
  }

  const dirty = item.files.filter((file) => setup.dirtyFiles.has(file))
  const readOnly = !!project.example || saving

  const onCommit = (field: SetupField, value: string) => {
    const text = setup.current[field.file]
    const saved = setup.saved[field.file]
    if (text == null || saved == null) return
    const path = field.path
    const next = path && path.length === 3 && path[0] === 'boundaryField' && path[2] === 'type'
      ? applyBoundaryType(text, path[1]!, value)
      : applyField(text, field, value)
    useEditorStore.getState().setBuffer(project.id, field.file, next, saved)
  }

  const onSave = async () => {
    setSaving(true); setSaveError(null)
    try {
      for (const file of dirty) await useEditorStore.getState().saveTab(project.id, `case:${file}`)
      await useProjectStore.getState().refreshFiles()
    } catch (err) { setSaveError(err instanceof Error ? err.message : String(err)) }
    finally { setSaving(false) }
  }
  const onRevert = () => {
    for (const file of dirty) useEditorStore.getState().setBuffer(project.id, file, setup.saved[file] ?? '', setup.saved[file] ?? '')
  }

  return (
    <Frame
      eyebrow={SECTION_LABELS[item.section]}
      title={item.label}
      footer={(
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          {item.files.map((file) => (
            <button key={file} type="button" className="flex items-center gap-1.5 hover:text-ink" title={`Open ${file}`} onClick={() => select({ kind: 'files', path: file })}>
              <FileCode size={12} /> {file}
            </button>
          ))}
        </div>
      )}
    >
      {dirty.length > 0 && (
        <div className="mb-5 bg-warn-tint px-3 py-2.5 text-[13px] text-[#6f4705]">
          <p>Unsaved changes</p>
          <p className="mt-0.5 truncate font-mono text-[11.5px] opacity-80" title={dirty.join(', ')}>{dirty.join(', ')}</p>
          <div className="mt-2 flex justify-end gap-1.5">
            <Button size="xs" variant="ghost" onClick={onRevert} disabled={saving} title="Discard these edits"><RotateCcw size={12} /> Revert</Button>
            <Button size="xs" variant="ink" onClick={() => void onSave()} disabled={saving}>{saving ? <Spinner size={12} /> : null} Save</Button>
          </div>
        </div>
      )}
      {saveError && <Notice tone="error" className="mb-4">{saveError}</Notice>}
      {project.example && <Notice tone="info" className="mb-4">Reference data: settings are shown read-only.</Notice>}
      {!executionAllowed && !project.example && <Notice tone="info" className="mb-4">Inspect mode. Edits are saved, but running needs setup to finish.</Notice>}
      {item.notes?.map((note) => <Notice key={note} tone="info" className="mb-4">{note}</Notice>)}

      {item.summary && item.summary.length > 0 && (
        <Block label="Summary">
          {item.summary.map((row) => <Readout key={row.label} label={row.label} value={row.value} />)}
        </Block>
      )}

      {item.groups.map((group) => (
        <Block key={group.id} label={group.label} action={group.sublabel && <span className="truncate text-[12px] text-ink-3">{group.sublabel}</span>}>
          <div className="-my-2">
            {group.fields.map((field) => (
              <FieldRow key={field.id} field={field} changed={setup.changed.has(field.id)} disabled={readOnly} onCommit={onCommit} />
            ))}
          </div>
        </Block>
      ))}
      {item.groups.length === 0 && <p className="text-[13.5px] text-ink-3">Nothing editable here. Open the file to see it.</p>}
    </Frame>
  )
}
