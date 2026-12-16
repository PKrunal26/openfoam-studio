import type { ButtonHTMLAttributes, CSSProperties, ReactNode } from 'react'
import { LoaderCircle } from 'lucide-react'
import { cn } from '@/lib/cn'

// Shared controls in the Classroom design language: square, flat, hairline borders.

// ── Identity ─────────────────────────────────────────────────────────────────

const VIRIDIS = ['var(--v0)', 'var(--v1)', 'var(--v2)', 'var(--v3)', 'var(--v4)']

/** Viridis step for a 0..1 position, in the five flat brand steps. */
export function viridisStep(fraction: number): string {
  return VIRIDIS[Math.min(4, Math.max(0, Math.floor(fraction * 4.999)))]!
}

/** The five-step viridis band: the one recurring brand device. */
export function ViridisBand({ className, reverse }: { className?: string; reverse?: boolean }) {
  const colors = reverse ? [...VIRIDIS].reverse() : VIRIDIS
  return (
    <div className={cn('flex', className)} aria-hidden>
      {colors.map((color) => <span key={color} className="h-full flex-1" style={{ background: color }} />)}
    </div>
  )
}

/** Logo mark: a streamline bending around an obstacle, drawn in blocks. */
export function Mark({ size = 28 }: { size?: number }) {
  const cells: [number, number, string][] = [
    [0, 0, 'var(--v0)'], [1, 0, 'var(--v0)'],
    [1, 1, 'var(--v1)'], [2, 1, 'var(--v1)'],
    [2, 2, 'var(--v2)'], [3, 2, 'var(--v2)'],
    [1, 3, 'var(--v3)'], [2, 3, 'var(--v3)'],
  ]
  return (
    <svg width={size} height={size} viewBox="0 0 4 4" shapeRendering="crispEdges" aria-hidden>
      {cells.map(([x, y, fill]) => <rect key={`${x}${y}`} x={x} y={y} width="1" height="1" fill={fill} />)}
    </svg>
  )
}

export function Wordmark({ size = 'md' }: { size?: 'md' | 'lg' }) {
  return (
    <span className="flex items-center gap-2.5">
      <Mark size={size === 'lg' ? 34 : 26} />
      <span className={cn('t-title whitespace-nowrap', size === 'lg' ? 'text-[21px]' : 'text-[16.5px]')}>OpenFOAM Studio</span>
    </span>
  )
}

// ── Buttons ──────────────────────────────────────────────────────────────────

type Variant = 'primary' | 'ink' | 'outline' | 'ghost' | 'danger'

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-primary text-white hover:bg-primary-hover disabled:bg-wash-2 disabled:text-ink-4',
  ink: 'bg-ink text-white hover:bg-[#263238] disabled:bg-wash-2 disabled:text-ink-4',
  outline: 'bg-paper text-ink border border-line-strong hover:border-ink disabled:text-ink-4 disabled:hover:border-line-strong',
  ghost: 'text-ink-2 hover:bg-wash hover:text-ink disabled:text-ink-4 disabled:hover:bg-transparent',
  danger: 'bg-paper text-bad border border-line-strong hover:border-bad disabled:text-ink-4',
}

export function Button({ variant = 'outline', size = 'md', className, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant
  size?: 'xs' | 'sm' | 'md' | 'lg'
}) {
  return (
    <button
      type="button"
      {...rest}
      className={cn(
        'inline-flex shrink-0 items-center justify-center gap-2 rounded-lg font-medium whitespace-nowrap transition-colors',
        size === 'xs' ? 'h-7 px-2.5 text-[12.5px]' : size === 'sm' ? 'h-8 px-3 text-[13px]' : size === 'lg' ? 'h-11 px-5 text-[15px]' : 'h-9 px-3.5 text-[13.5px]',
        VARIANTS[variant], className,
      )}
    >
      {children}
    </button>
  )
}

export function IconButton({ label, active, className, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; active?: boolean }) {
  return (
    <button
      type="button" aria-label={label} title={label} {...rest}
      className={cn(
        'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md transition-colors disabled:opacity-40',
        active ? 'bg-ink text-white' : 'text-ink-2 hover:bg-wash hover:text-ink', className,
      )}
    >
      {children}
    </button>
  )
}

export function Spinner({ size = 16, className }: { size?: number; className?: string }) {
  return <LoaderCircle size={size} className={cn('ofs-spin', className)} aria-hidden />
}

// ── Small labels ─────────────────────────────────────────────────────────────

export type Tone = 'neutral' | 'primary' | 'ok' | 'warn' | 'bad' | 'ink'

export function Tag({ tone = 'neutral', children, title }: { tone?: Tone; children: ReactNode; title?: string }) {
  const tones: Record<Tone, string> = {
    neutral: 'bg-wash text-ink-2',
    primary: 'bg-primary-tint text-primary-ink',
    ok: 'bg-ok-tint text-[#1c6b39]',
    warn: 'bg-warn-tint text-warn',
    bad: 'bg-bad-tint text-bad',
    ink: 'bg-ink text-white',
  }
  return <span title={title} className={cn('inline-flex h-5 items-center px-1.5 font-mono text-[10.5px] font-medium tracking-[0.06em] whitespace-nowrap uppercase', tones[tone])}>{children}</span>
}

export function Notice({ tone, children, className }: { tone: 'warning' | 'error' | 'info'; children: ReactNode; className?: string }) {
  const style = tone === 'warning' ? 'border-warn bg-warn-tint text-[#6f4705]' : tone === 'error' ? 'border-bad bg-bad-tint text-[#8c241c]' : 'border-v2 bg-primary-tint text-primary-ink'
  return <div className={cn('border-l-[3px] px-3 py-2 text-[13px] leading-snug', style, className)} role={tone === 'error' ? 'alert' : 'note'}>{children}</div>
}

/** Square marker that flags a value differing from what is saved on disk. */
export function ChangedMark({ title = 'Unsaved change' }: { title?: string }) {
  return <span className="h-2 w-2 shrink-0 bg-v4 outline outline-1 outline-[#c9b700]" title={title} aria-label={title} />
}

/** Group heading inside a panel: mono eyebrow over content. */
export function Block({ label, action, children, className }: { label: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn('mt-6 first:mt-0', className)}>
      <div className="mb-2.5 flex items-baseline justify-between gap-2">
        <h3 className="t-eyebrow">{label}</h3>
        {action}
      </div>
      {children}
    </section>
  )
}

/** Label/value row with a hairline under it. */
export function Readout({ label, value, unit }: { label: ReactNode; value: ReactNode; unit?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b py-2 text-[13.5px] last:border-b-0">
      <span className="min-w-0 truncate text-ink-2">{label}</span>
      <span className="t-mono shrink-0 text-ink">{value}{unit && <span className="ml-1 text-ink-3">{unit}</span>}</span>
    </div>
  )
}

// ── Form controls ────────────────────────────────────────────────────────────

/** A short row of mutually exclusive choices. */
export function Segmented<T extends string | number>({ value, options, onChange, label, size = 'md' }: {
  value: T
  options: { value: T; label: string; title?: string }[]
  onChange: (value: T) => void
  label: string
  size?: 'sm' | 'md'
}) {
  return (
    <div className="flex border border-line-strong" role="radiogroup" aria-label={label}>
      {options.map((option, index) => (
        <button
          key={String(option.value)} type="button" role="radio" aria-checked={option.value === value} title={option.title}
          className={cn(
            'min-w-0 px-2 whitespace-nowrap transition-colors', size === 'sm' ? 'h-7 text-[12px]' : 'h-8 text-[13px]',
            index > 0 && 'border-l border-line-strong', option.value === value ? 'bg-ink font-medium text-white' : 'bg-paper text-ink-2 hover:bg-wash',
          )}
          style={{ flex: `${Math.max(3, option.label.length)} 1 0` }}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

/** A labelled range input with its current value read out on the label row. */
export function Slider({ label, value, min, max, step = 1, onChange, format, disabled }: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  onChange: (value: number) => void
  format?: (value: number) => string
  disabled?: boolean
}) {
  const fraction = max > min ? (value - min) / (max - min) : 0
  return (
    <div className={cn('py-1', disabled && 'pointer-events-none opacity-45')}>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[13px] text-ink">{label}</span>
        <span className="t-mono text-[12px] text-ink-3">{format ? format(value) : value}</span>
      </div>
      <input
        type="range" min={min} max={max} step={step} value={value} aria-label={label} disabled={disabled}
        className="ofs-slider mt-1 w-full"
        style={{ '--pct': `${fraction * 100}%` } as CSSProperties}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </div>
  )
}

export function Switch({ checked, onChange, label, hint, disabled }: { checked: boolean; onChange: (value: boolean) => void; label: string; hint?: string; disabled?: boolean }) {
  return (
    <div className={cn(disabled && 'opacity-45')}>
      <label className={cn('flex h-9 cursor-pointer items-center justify-between gap-3 text-[13.5px]', disabled && 'cursor-not-allowed')}>
        <span>{label}</span>
        <button
          type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)}
          className={cn('relative h-[18px] w-8 shrink-0 transition-colors', checked ? 'bg-primary' : 'bg-line-strong')}
        >
          <span className={cn('absolute top-[3px] h-3 w-3 bg-white transition-[left]', checked ? 'left-[17px]' : 'left-[3px]')} />
        </button>
      </label>
      {hint && <p className="-mt-1 mb-1.5 pr-11 text-[12.5px] leading-snug text-ink-3">{hint}</p>}
    </div>
  )
}

// ── Empty and loading states ─────────────────────────────────────────────────

export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
      <p className="t-title text-[18px]">{title}</p>
      {children && <div className="max-w-[440px] text-[13.5px] leading-relaxed text-ink-3">{children}</div>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  )
}

export function Loading({ label }: { label: string }) {
  return <div className="flex h-full items-center justify-center gap-3 text-[13.5px] text-ink-3"><Spinner size={16} /> {label}</div>
}

// ── Formatting ───────────────────────────────────────────────────────────────

export function formatNumber(value: number, digits = 4): string {
  if (!Number.isFinite(value)) return '–'
  if (value === 0) return '0'
  const magnitude = Math.abs(value)
  if (magnitude >= 1e5 || magnitude < 1e-3) return value.toExponential(Math.max(0, digits - 1)).replace(/\.?0+e/, 'e').replace('e+', 'e')
  return String(Number(value.toPrecision(digits)))
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.max(0, Math.round(ms))} ms`
  const seconds = ms / 1000
  if (seconds < 60) return `${seconds < 10 ? seconds.toFixed(1) : Math.round(seconds)} s`
  return `${Math.floor(seconds / 60)} min ${Math.round(seconds % 60)} s`
}

export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return ''
  const seconds = Math.max(0, (Date.now() - Date.parse(iso)) / 1000)
  if (seconds < 60) return 'just now'
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} h ago`
  return `${Math.floor(seconds / 86400)} d ago`
}

/** Two-digit index, as printed on cards and run labels. */
export function pad2(n: number): string {
  return String(n).padStart(2, '0')
}
