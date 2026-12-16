import { useEngine } from '@/hooks/useEngine'
import { cn } from '@/lib/cn'

/** "Preview P0 · Demo engine": says which milestone this is and whether results are real. */
export function PreviewBadge({ className }: { className?: string }) {
  const engine = useEngine()
  if (!engine) return null
  return (
    <span
      className={cn('inline-flex items-center gap-2 whitespace-nowrap rounded-full bg-wash px-3 py-1 text-[12px] font-medium text-ink-2', className)}
      title={engine.detail}
    >
      <span className={cn('h-2 w-2 rounded-full', engine.simulated ? 'bg-[#ff9f0a]' : 'bg-ok')} aria-hidden />
      Preview {engine.preview} · {engine.label}
    </span>
  )
}

/** Marks content that is placeholder or recorded, so nobody mistakes it for a result. */
export function DemoChip({ children = 'Demo data', className }: { children?: string; className?: string }) {
  return <span className={cn('inline-flex items-center rounded-full bg-[#fff4e5] px-2.5 py-0.5 text-[11.5px] font-medium text-[#9a4d00]', className)}>{children}</span>
}
