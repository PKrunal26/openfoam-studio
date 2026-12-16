import type { ReactNode } from 'react'
import { PanelLeftClose, PanelLeftOpen, X } from 'lucide-react'
import { useWorkbenchStore } from '@/store/useWorkbenchStore'

const SHORTCUT = typeof navigator !== 'undefined' && /Mac/.test(navigator.platform) ? '⌘\\' : 'Ctrl+\\'

/**
 * The Inspector column: eyebrow, title, scrolling body, optional mono footer.
 * It collapses to a 40 px rail (button, or ⌘\ / Ctrl+\); the choice is kept across projects.
 */
export function Frame({ eyebrow, title, onClose, action, children, footer, width = 312 }: {
  eyebrow: string
  title: string
  onClose?: () => void
  action?: ReactNode
  children: ReactNode
  footer?: ReactNode
  width?: number
}) {
  const open = useWorkbenchStore((s) => s.inspectorOpen)
  const toggle = useWorkbenchStore((s) => s.toggleInspector)

  if (!open) {
    return (
      <aside className="flex h-full w-10 shrink-0 flex-col items-center border-r bg-paper pt-3" aria-label={`${title} (collapsed)`}>
        <button type="button" aria-label={`Show ${title}`} title={`Show ${title} (${SHORTCUT})`} onClick={toggle}
          className="flex h-8 w-8 items-center justify-center text-ink-3 hover:bg-wash hover:text-ink">
          <PanelLeftOpen size={16} />
        </button>
        <button type="button" onClick={toggle} title={`Show ${title}`}
          className="mt-3 min-h-0 flex-1 px-2 text-ink-3 hover:text-ink [writing-mode:vertical-rl]">
          <span className="t-eyebrow">{title}</span>
        </button>
      </aside>
    )
  }

  return (
    <aside className="flex h-full shrink-0 flex-col border-r bg-paper" style={{ width }} aria-label={title}>
      <header className="flex shrink-0 items-start gap-2 px-5 pb-4 pt-5">
        <div className="min-w-0 flex-1">
          <p className="t-eyebrow truncate">{eyebrow}</p>
          <h2 className="t-title mt-1.5 truncate text-[20px]" title={title}>{title}</h2>
        </div>
        {action}
        {onClose && (
          <button type="button" aria-label="Close" title="Close" className="-mt-1 flex h-8 w-8 items-center justify-center text-ink-3 hover:bg-wash hover:text-ink" onClick={onClose}>
            <X size={17} />
          </button>
        )}
        <button type="button" aria-label={`Hide ${title}`} title={`Hide this panel (${SHORTCUT})`} onClick={toggle}
          className="-mr-1.5 -mt-1 flex h-8 w-8 items-center justify-center text-ink-3 hover:bg-wash hover:text-ink">
          <PanelLeftClose size={16} />
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-6">{children}</div>
      {footer && <footer className="shrink-0 border-t px-5 py-2.5 font-mono text-[11px] text-ink-3">{footer}</footer>}
    </aside>
  )
}
