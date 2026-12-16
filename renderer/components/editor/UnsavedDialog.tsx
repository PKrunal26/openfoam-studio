import { useRef, useState } from 'react'
import { useEditorStore } from '@/store/useEditorStore'
import { useDialogFocus } from '@/hooks/useDialogFocus'
import { Button, Notice, Spinner } from '@/components/ui/primitives'

export function UnsavedDialog() {
  const pending = useEditorStore((s) => s.pending)
  const settle = useEditorStore((s) => s.settlePending)
  const ref = useRef<HTMLDivElement>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useDialogFocus(ref, !!pending, () => { if (!busy) void settle('cancel') })
  if (!pending) return null
  const choose = async (decision: 'save' | 'discard' | 'cancel') => {
    setBusy(true); setError(null)
    try { await settle(decision) } catch (err) { setError(err instanceof Error ? err.message : String(err)) }
    finally { setBusy(false) }
  }
  const files = pending.ids.map((id) => id.replace(/^case:/, ''))
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4">
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby="unsaved-title" className="pop w-full max-w-md p-6">
        <p className="t-eyebrow">Unsaved edits</p>
        <h2 id="unsaved-title" className="t-title mt-2 text-[20px]">Save your changes?</h2>
        <p className="mt-3 text-[13.5px] leading-relaxed text-ink-2">{files.length === 1 ? 'One file has' : `${files.length} files have`} edits that are not on disk yet. Save them before continuing, or discard them.</p>
        <ul className="mt-3 grid gap-0.5 font-mono text-[12px] text-ink-3">{files.map((file) => <li key={file}>{file}</li>)}</ul>
        {error && <Notice tone="error" className="mt-4">{error}</Notice>}
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="ghost" disabled={busy} onClick={() => void choose('cancel')}>Cancel</Button>
          <Button variant="danger" disabled={busy} onClick={() => void choose('discard')}>Discard</Button>
          <Button variant="primary" disabled={busy} onClick={() => void choose('save')}>{busy ? <><Spinner size={14} /> Saving</> : 'Save and continue'}</Button>
        </div>
      </div>
    </div>
  )
}
