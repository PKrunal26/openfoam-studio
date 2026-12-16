import { useEffect, useRef, type RefObject } from 'react'

/**
 * Focus management for a modal: focus its first control, trap Tab, close on
 * Escape, and restore focus on close. Keys are read at the document so they
 * still work after focus falls to <body> (a clicked button that disables itself
 * while saving drops focus there); only the topmost open modal reacts.
 */
export function useDialogFocus(ref: RefObject<HTMLElement | null>, open: boolean, onClose?: () => void) {
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    if (!open) return
    const previous = document.activeElement as HTMLElement | null
    const dialog = ref.current
    const selector = 'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex="0"]'
    dialog?.querySelector<HTMLElement>(selector)?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (!dialog) return
      const modals = document.querySelectorAll('[aria-modal="true"]')
      const top = modals[modals.length - 1]
      if (top && top !== dialog && !top.contains(dialog)) return
      if (e.key === 'Escape' && closeRef.current) { e.preventDefault(); e.stopPropagation(); closeRef.current(); return }
      if (e.key !== 'Tab') return
      const nodes = Array.from(dialog.querySelectorAll<HTMLElement>(selector)).filter((el) => el.getClientRects().length > 0)
      const first = nodes[0], last = nodes[nodes.length - 1]
      if (!first) { e.preventDefault(); return }
      if (!dialog.contains(document.activeElement)) { e.preventDefault(); (e.shiftKey ? last : first)?.focus(); return }
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus() }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('keydown', onKey); previous?.focus() }
  }, [open, ref])
}
