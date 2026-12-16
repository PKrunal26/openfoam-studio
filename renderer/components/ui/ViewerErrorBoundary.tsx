import { Component, type ReactNode } from 'react'
import { AlertTriangle, RotateCcw } from 'lucide-react'

/**
 * Fallback shown when a vtk.js viewer can't render — either a thrown render
 * error caught by the boundary, or a proactively-detected lost WebGL context.
 * Kept as a plain presentational component so the proactive path (context-loss
 * detection in the hooks) can render the exact same UI without throwing.
 */
export function ViewerUnavailable({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-wash p-6 text-center">
      <div className="max-w-xs space-y-2">
        <AlertTriangle className="mx-auto h-6 w-6 text-warn" />
        <p className="t-title text-[16px]">3D rendering is unavailable</p>
        <p className="text-[13px] leading-relaxed text-ink-3">
          The WebGL context was lost. Retry, and if it keeps happening, restart the app to recover the GPU process.
        </p>
        <button
          type="button"
          onClick={onRetry}
          className="mx-auto !mt-4 flex h-8 items-center gap-1.5 border border-line-strong bg-paper px-3 text-[13px] hover:border-ink"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Retry
        </button>
      </div>
    </div>
  )
}

interface Props {
  children: ReactNode
  /** Invoked when the user clicks Retry, after the boundary resets its state. */
  onRetry?: () => void
}

interface State {
  hasError: boolean
}

/**
 * Catches render/runtime errors from a vtk.js viewer subtree (notably the
 * `new Proxy(null)` TypeError from GenericRenderWindow when the WebGL context
 * is gone) so a viewer crash degrades to a fallback instead of unmounting the
 * whole app to a black screen.
 */
export class ViewerErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false }

  static getDerivedStateFromError(): State {
    return { hasError: true }
  }

  componentDidCatch(error: unknown) {
    // eslint-disable-next-line no-console
    console.error('3D viewer error boundary caught:', error)
  }

  private reset = () => {
    this.setState({ hasError: false })
    this.props.onRetry?.()
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="relative h-full w-full">
          <ViewerUnavailable onRetry={this.reset} />
        </div>
      )
    }
    return this.props.children
  }
}
