import { Wrench } from 'lucide-react'
import { useRunsStore, type DiagnosisResult } from '@/store/useRunsStore'
import { useProjectStore } from '@/store/useProjectStore'
import { useEditorStore, isDirty } from '@/store/useEditorStore'
import { useWorkbenchStore } from '@/store/useWorkbenchStore'
import { Button, Spinner } from '@/components/ui/primitives'

const SPECIAL_FIXES = new Set(['ADD_UFINAL', 'HALVE_DELTA_T'])

export function DiagnosisDiffBlock({ diagnosis }: { diagnosis: DiagnosisResult }) {
  const project = useProjectStore((s) => s.project)
  const executionAllowed = useProjectStore((s) => s.executionAllowed)
  const dirty = useEditorStore((s) => s.tabs.some(isDirty))
  const select = useWorkbenchStore((s) => s.select)
  const applying = useRunsStore((s) => s.applying)
  const status = useRunsStore((s) => s.status)
  const applyFix = useRunsStore((s) => s.applyFix)

  const onApply = () => {
    if (!project || dirty || !executionAllowed) return
    applyFix(project.id, diagnosis.fix).catch(() => {})
  }

  // A successful re-run clears the diagnosis and unmounts this block.
  const busy = applying || status === 'running'

  return (
    <section className="border-l-[3px] border-warn bg-warn-tint px-3.5 py-3" aria-label="Run diagnosis">
      <p className="t-eyebrow !text-[#6f4705]">Diagnosis · {diagnosis.errorClass}</p>
      <p className="mt-1.5 text-[13.5px] leading-relaxed text-ink">{diagnosis.description}</p>

      {diagnosis.fix.length > 0 && <>
      <ul className="mt-3 grid gap-2">
        {diagnosis.fix.map((f, i) => (
          <li key={i} className="border border-line bg-paper px-3 py-2">
            <button type="button" onClick={() => select({ kind: 'files', path: f.file })} className="font-mono text-[12px] text-ink hover:text-primary-ink hover:underline">{f.file}</button>
            <p className="mt-0.5 text-[12.5px] leading-snug text-ink-3">{f.description}</p>
            {SPECIAL_FIXES.has(f.oldValue) ? (
              <p className="mt-1 text-[12px] text-ink-3">Applied by the backend when you re-run.</p>
            ) : f.oldValue !== f.newValue && (
              <pre className="mt-1.5 grid gap-0.5 overflow-x-auto bg-wash px-2 py-1.5 font-mono text-[11.5px]">
                <span className="text-bad">- {f.oldValue}</span>
                <span className="text-[#1c6b39]">+ {f.newValue}</span>
              </pre>
            )}
          </li>
        ))}
      </ul>

      {dirty && <p className="mt-2.5 text-[12.5px] text-[#6f4705]">Save or discard your edits before applying recovery changes.</p>}
      <p className="mt-2.5 text-[12.5px] leading-snug text-ink-3">Review every change and what it means physically before re-running.</p>
      <div className="mt-3 flex justify-end">
        <Button variant="primary" size="sm" onClick={onApply} disabled={busy || dirty || !executionAllowed}>
          {busy ? <Spinner size={13} /> : <Wrench size={13} />}
          {busy ? 'Applying and re-running' : 'Apply fix and re-run'}
        </Button>
      </div>
      </>}
    </section>
  )
}
