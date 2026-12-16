import { useEngine } from '@/hooks/useEngine'
import { Tag } from '@/components/ui/primitives'

/** "Preview P0 · Demo engine": which milestone this build is and whether results are real. */
export function PreviewBadge({ className }: { className?: string }) {
  const engine = useEngine()
  if (!engine) return null
  return (
    <span className={className}>
      <Tag tone={engine.simulated ? 'warn' : 'ok'} title={engine.detail}>Preview {engine.preview} · {engine.label}</Tag>
    </span>
  )
}

/** Marks placeholder or recorded content, so nobody mistakes it for a result. */
export function DemoChip({ children = 'Preview data' }: { children?: string }) {
  return <Tag tone="warn">{children}</Tag>
}
