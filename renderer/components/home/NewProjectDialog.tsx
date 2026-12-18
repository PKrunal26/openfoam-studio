import { useRef, useState } from 'react'
import { ArrowRight } from 'lucide-react'
import * as api from '@/lib/api'
import { navigate } from '@/lib/router'
import { useDialogFocus } from '@/hooks/useDialogFocus'
import { EXAMPLES, createArgs, projectName, type StartChoice } from '@/lib/newProject'
import { Button, Notice, Spinner } from '@/components/ui/primitives'

/**
 * The one place a project starts: describe the flow (the assistant writes the
 * case as soon as it opens) or open a bundled example that runs as-is.
 */
export function NewProjectDialog({ open, onClose, assistantReady }: { open: boolean; onClose: () => void; assistantReady: boolean }) {
  const [description, setDescription] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState<StartChoice | null>(null)
  const [error, setError] = useState<string | null>(null)
  const dialog = useRef<HTMLDivElement>(null)
  const close = () => { if (busy) return; setError(null); onClose() }
  useDialogFocus(dialog, open, close)
  if (!open) return null

  const create = async (choice: StartChoice) => {
    if (busy) return
    setBusy(choice); setError(null)
    try {
      const args = createArgs(choice, choice === 'describe' ? name : '', description)
      const project = await api.createProject(args.name, args.prompt, undefined, args.scenario)
      setDescription(''); setName('')
      onClose()
      navigate({ name: 'project', id: project.id })
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally { setBusy(null) }
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) close() }}>
      <div ref={dialog} role="dialog" aria-modal="true" aria-labelledby="new-project-title" className="pop w-full max-w-[600px]">
        <form
          className="p-6"
          onSubmit={(e) => { e.preventDefault(); void create('describe') }}
        >
          <h2 id="new-project-title" className="t-title text-[20px]">New simulation</h2>
          <label className="mt-5 grid gap-1.5">
            <span className="text-[13px] text-ink-2">What do you want to simulate?</span>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void create('describe') } }}
              placeholder="Water at 2 m/s through a 90° pipe bend, 50 mm diameter, turbulent, steady"
              rows={4}
              className="field-input h-auto resize-none py-2.5 text-[14px] leading-relaxed"
            />
            <span className="text-[12.5px] text-ink-3">
              {assistantReady
                ? 'Fluid, speed, size and what you want to learn are enough. The assistant asks for anything missing.'
                : 'The assistant is off until setup is finished, so this is saved as the project description.'}
            </span>
          </label>
          <label className="mt-4 grid gap-1.5">
            <span className="text-[13px] text-ink-2">Name <span className="text-ink-4">Optional</span></span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={projectName('', description) === 'Untitled simulation' ? 'Untitled simulation' : projectName('', description)}
              className="field-input text-[14px]"
            />
          </label>
          {error && <Notice tone="error" className="mt-4">{error}</Notice>}
          <div className="mt-6 flex items-center justify-end gap-2">
            <span className="mr-auto hidden font-mono text-[11.5px] text-ink-4 sm:inline">⌘ Enter to create</span>
            <Button type="button" disabled={!!busy} onClick={close}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={!!busy}>
              {busy === 'describe' ? <><Spinner size={14} /> Creating</> : 'Create'}
            </Button>
          </div>
        </form>

        <div className="border-t bg-wash px-6 py-4">
          <p className="text-[12.5px] text-ink-3">Or open an example that runs as-is</p>
          <ul className="mt-2.5 grid gap-2 sm:grid-cols-2">
            {EXAMPLES.map((example) => (
              <li key={example.id}>
                <button
                  type="button"
                  disabled={!!busy}
                  onClick={() => void create(example.id)}
                  className="group flex w-full items-start gap-3 border border-line-strong bg-paper px-3 py-2.5 text-left transition-colors hover:border-primary focus-visible:border-primary focus-visible:outline-none disabled:opacity-60"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13.5px] font-medium">{example.title}</span>
                    <span className="mt-0.5 block text-[12.5px] leading-snug text-ink-3">{example.summary}</span>
                  </span>
                  <span className="mt-0.5 shrink-0 text-ink-3 group-hover:text-primary">
                    {busy === example.id ? <Spinner size={14} /> : <ArrowRight size={15} />}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  )
}
