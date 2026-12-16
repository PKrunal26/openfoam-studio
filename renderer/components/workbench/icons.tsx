import {
  ArrowRightFromLine, ArrowRightToLine, Atom, Box, Check, Droplet, FlipHorizontal2, Flag, Grid3x3, Minus, MoveRight,
  Sigma, Square, SquareDashed, Timer, Wind, X,
} from 'lucide-react'
import type { RunRecord } from '@/lib/api'
import type { ItemIcon as ItemIconName } from '@/lib/foam/deriveSetup'
import { Spinner } from '@/components/ui/primitives'
import { cn } from '@/lib/cn'

export function ItemIcon({ icon, size = 15 }: { icon?: ItemIconName; size?: number }) {
  const props = { size, strokeWidth: 1.75, 'aria-hidden': true }
  switch (icon) {
    case 'inlet': return <ArrowRightToLine {...props} />
    case 'outlet': return <ArrowRightFromLine {...props} />
    case 'movingWall': return <MoveRight {...props} />
    case 'wall': return <Square {...props} />
    case 'open': return <Wind {...props} />
    case 'empty': return <SquareDashed {...props} />
    case 'symmetry': return <FlipHorizontal2 {...props} />
    case 'fluid': return <Droplet {...props} />
    case 'model': return <Atom {...props} />
    case 'initial': return <Flag {...props} />
    case 'numerics': return <Sigma {...props} />
    case 'control': return <Timer {...props} />
    case 'mesh': return <Grid3x3 {...props} />
    default: return <Box {...props} />
  }
}

export type RunState = RunRecord['status'] | 'idle'

/** Square status marker: the run state at a glance. */
export function StatusBlock({ status, size = 16 }: { status: RunState; size?: number }) {
  const box = { width: size, height: size }
  if (status === 'running') return <span className="flex shrink-0 items-center justify-center text-primary" style={box}><Spinner size={size - 2} /></span>
  const ok = status === 'success' || status === 'reference'
  const bad = status === 'failed' || status === 'exhausted'
  const tone = ok ? 'bg-ok text-white' : bad ? 'bg-bad text-white' : 'bg-wash-2 text-ink-3'
  const Icon = ok ? Check : bad ? X : Minus
  return <span className={cn('flex shrink-0 items-center justify-center', tone)} style={box} aria-hidden><Icon size={size * 0.7} strokeWidth={3} /></span>
}

export function statusText(status: RunState): string {
  return {
    success: 'Finished', reference: 'Reference data', failed: 'Failed', exhausted: 'Recovery exhausted',
    running: 'Running', aborted: 'Stopped', idle: 'Not run',
  }[status]
}

export function statusTone(status: RunState): 'ok' | 'bad' | 'primary' | 'neutral' {
  return status === 'success' || status === 'reference' ? 'ok' : status === 'failed' || status === 'exhausted' ? 'bad' : status === 'running' ? 'primary' : 'neutral'
}
