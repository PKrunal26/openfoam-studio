import { useState, useRef, useEffect } from 'react'
import { ArrowUp, Square } from 'lucide-react'
import { Button, Segmented } from '@/components/ui/primitives'

interface Props {
  onSubmit: (prompt: string, intent: 'question' | 'edit') => void
  onCancel?: () => void
  streaming?: boolean
  disabled?: boolean
  placeholder?: string
}

export function ChatInput({ onSubmit, onCancel, streaming, placeholder, disabled }: Props) {
  const [value, setValue] = useState('')
  const [intent, setIntent] = useState<'question' | 'edit'>('edit')
  const ref = useRef<HTMLTextAreaElement>(null)

  // Grow with the text up to about seven lines.
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`
  }, [value])

  const submit = () => {
    if (streaming || disabled) return
    const trimmed = value.trim()
    if (!trimmed) return
    onSubmit(trimmed, intent)
    setValue('')
  }

  return (
    <div className="space-y-2">
      <Segmented
        label="What the assistant may do" size="sm" value={intent} onChange={setIntent}
        options={[
          { value: 'edit', label: 'Change the case', title: 'The assistant may write case files. Each change is a recoverable revision.' },
          { value: 'question', label: 'Ask a question', title: 'The assistant reads saved files and changes nothing.' },
        ]}
      />
      <div className="border border-line-strong bg-paper transition-colors focus-within:border-primary hover:border-ink focus-within:hover:border-primary">
        <textarea
          ref={ref}
          aria-label="Message to the simulation assistant"
          disabled={disabled}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit() } }}
          rows={2}
          placeholder={intent === 'question' ? 'Ask about the saved case' : placeholder ?? 'Describe the simulation'}
          className="block w-full resize-none bg-transparent px-3 pt-2.5 pb-1 text-[13.5px] leading-relaxed text-ink outline-none placeholder:text-ink-4 disabled:cursor-not-allowed scrollbar-hidden"
        />
        <div className="flex items-center justify-between gap-2 py-1.5 pl-3 pr-1.5">
          <span className="truncate text-[11.5px] text-ink-4">{intent === 'question' ? 'Reads saved files, changes nothing' : 'Shift+Enter for a new line'}</span>
          {streaming ? (
            <Button size="xs" variant="outline" onClick={onCancel}><Square size={11} className="fill-current" /> Stop</Button>
          ) : (
            <Button size="xs" variant="primary" onClick={submit} disabled={disabled || !value.trim()}><ArrowUp size={13} /> Send</Button>
          )}
        </div>
      </div>
    </div>
  )
}
