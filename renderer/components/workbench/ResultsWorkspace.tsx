import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Camera, Columns2, Crosshair, Moon, RotateCcw, Sun, X } from 'lucide-react'
import * as api from '@/lib/api'
import { cn } from '@/lib/cn'
import { toThumbnail } from '@/lib/thumbnail'
import { useProjectStore } from '@/store/useProjectStore'
import { latestSolvedRun, useWorkbenchStore } from '@/store/useWorkbenchStore'
import { useResultsStore } from '@/store/useResultsStore'
import { useResultsViewer } from '@/hooks/useResultsViewer'
import { VECTOR_MAGNITUDE, type ComponentSelector } from '@/lib/vtk/fieldStats'
import type { CameraPreset } from '@/lib/vtk/ResultsEngine'
import { ViewerErrorBoundary, ViewerUnavailable } from '@/components/ui/ViewerErrorBoundary'
import { Select } from '@/components/ui/select'
import { Block, Button, EmptyState, IconButton, Notice, Spinner } from '@/components/ui/primitives'
import { PipelineTree } from '@/components/results/PipelineTree'
import { PropertiesPanel } from '@/components/results/PropertiesPanel'
import { TimeTransport } from '@/components/results/TimeTransport'
import { Frame } from './Frame'

const SNAP_VIEWS: { preset: CameraPreset; label: string }[] = [
  { preset: '+X', label: '+X' }, { preset: '-X', label: '−X' },
  { preset: '+Y', label: '+Y' }, { preset: '-Y', label: '−Y' },
  { preset: '+Z', label: '+Z' }, { preset: '-Z', label: '−Z' },
  { preset: 'iso', label: 'Iso' },
]

const capturedThumbnails = new Set<string>()

function formatValue(v: number): string {
  if (v === 0) return '0'
  const a = Math.abs(v)
  if (a < 0.001 || a >= 100000) return v.toExponential(3)
  return String(Math.round(v * 1e5) / 1e5)
}

/**
 * Fields view of a run: the pipeline and properties fill the Inspector column,
 * the viewport fills the main area with its tools floating over it.
 */
export function ResultsWorkspace({ header, title }: { header: ReactNode; title: string }) {
  return (
    <ViewerErrorBoundary>
      <ResultsWorkspaceInner header={header} title={title} />
    </ViewerErrorBoundary>
  )
}

function ResultsWorkspaceInner({ header, title }: { header: ReactNode; title: string }) {
  const executionAllowed = useProjectStore((s) => s.executionAllowed)
  const project = useProjectStore((s) => s.project)
  const background = useResultsStore((s) => s.background)
  const toggleBackground = useResultsStore((s) => s.toggleBackground)
  const compareEnabled = useResultsStore((s) => s.compareEnabled)
  const compareField = useResultsStore((s) => s.compareField)
  const compareComponent = useResultsStore((s) => s.compareComponent)
  const setCompareEnabled = useResultsStore((s) => s.setCompareEnabled)
  const setCompareField = useResultsStore((s) => s.setCompareField)
  const viewer = useResultsViewer(project)
  const [screenshotError, setScreenshotError] = useState<string | null>(null)
  const [probeMode, setProbeMode] = useState(false)
  const viewportRef = useRef<HTMLDivElement | null>(null)
  const pointerDown = useRef<{ x: number; y: number } | null>(null)
  const runs = useWorkbenchStore((s) => s.runs)

  // The newest solved run becomes the project-grid thumbnail, once per session.
  const shownRunId = viewer.provenance?.runId
  // Thumbnail only from solved fields, never a mesh-only run.
  const newestSolved = latestSolvedRun(runs)?.id
  useEffect(() => {
    if (!project || viewer.status !== 'ready' || !shownRunId || shownRunId !== newestSolved) return
    const key = `${project.id}:${shownRunId}`
    if (capturedThumbnails.has(key)) return
    // Give the engine a moment to draw the first frame and the legend.
    const timer = setTimeout(() => {
      capturedThumbnails.add(key)
      void viewer.engine.screenshot()
        .then(toThumbnail)
        .then((dataUrl) => api.putThumbnail(project.id, dataUrl))
        .catch(() => capturedThumbnails.delete(key))
    }, 1500)
    return () => clearTimeout(timer)
  }, [project, viewer.status, viewer.engine, shownRunId, newestSolved])

  if (!project) return null
  const canConvert = !viewer.converting && executionAllowed && !project.example
  const compareInfo = viewer.fields.find((f) => f.name === compareField)
  // The time bar gets its own strip so it never covers the colour legend.
  const hasTransport = viewer.status === 'ready' && viewer.times.length > 1

  const takeScreenshot = async () => {
    setScreenshotError(null)
    try {
      const dataUrl = await viewer.engine.screenshot()
      const a = document.createElement('a')
      a.href = dataUrl
      a.download = `${project.name}-${Date.now()}.png`
      a.click()
    } catch (err) {
      setScreenshotError(err instanceof Error ? err.message : 'Screenshot could not be saved. Wait for the viewer to finish loading, then retry.')
    }
  }

  const toggleCompare = () => {
    if (!compareEnabled && !compareField) {
      setCompareField(viewer.fields.find((f) => f.name === 'p')?.name ?? viewer.fields[0]?.name ?? null)
    }
    setCompareEnabled(!compareEnabled)
  }

  const provenance = viewer.provenance
  const footer = project.example
    ? 'Bundled reference data'
    : provenance
      ? <span className="flex gap-3"><span>run {provenance.runId?.slice(0, 8) ?? 'unrecorded'}</span><span>inputs {provenance.inputRevision?.slice(0, 8) ?? 'n/a'}</span>{viewer.status === 'ready' && <span>{viewer.times.length} {viewer.times.length === 1 ? 'time' : 'times'}</span>}</span>
      : viewer.status === 'ready' ? `${viewer.times.length} saved ${viewer.times.length === 1 ? 'time' : 'times'}` : undefined

  return (
    <>
      <Frame eyebrow="Results" title={title} footer={footer}>
        <div className="space-y-2.5">
          {project.example && <Notice tone="info">Bundled reference data. Nothing here was run or validated from your inputs.</Notice>}
          {provenance?.stale && <Notice tone="warning">The inputs have changed since this result was produced.</Notice>}
          {viewer.errorMessage && viewer.status !== 'error' && <Notice tone="error">{viewer.errorMessage}</Notice>}
          {screenshotError && <Notice tone="error">{screenshotError}</Notice>}
          {viewer.status === 'ready' && !viewer.hasTimeSeries && (
            <div className="border bg-wash px-3 py-2.5 text-[12.5px] text-ink-2">
              <p>Only one saved time is converted.</p>
              <Button size="xs" className="mt-2" disabled={!canConvert} onClick={viewer.convert}>
                {viewer.converting ? <><Spinner size={12} /> Converting</> : 'Convert every time step'}
              </Button>
            </div>
          )}
        </div>
        <div className={cn((project.example || provenance?.stale || viewer.errorMessage || screenshotError || (viewer.status === 'ready' && !viewer.hasTimeSeries)) && 'mt-5')}>
          <PipelineTree onAdd={viewer.status === 'ready' ? viewer.addDerivedItem : undefined} />
        </div>
        <PropertiesPanel fields={viewer.fields} bounds={viewer.bounds} />
        {compareEnabled && (
          <div className="mt-6 border-t pt-5">
            <Block label="Compare · right view" action={<button type="button" className="text-[12px] text-ink-3 hover:text-ink" onClick={() => setCompareEnabled(false)}>Close</button>}>
              <div className="flex gap-2">
                <Select title="Field in the right view" className="min-w-0 flex-1" value={compareField ?? ''} onChange={(v) => setCompareField(v || null)}>
                  {viewer.fields.map((f) => <option key={f.name} value={f.name}>{f.name}</option>)}
                </Select>
                {(compareInfo?.numComponents ?? 1) > 1 && (
                  <Select title="Component" className="w-[120px]" value={String(compareComponent)} onChange={(v) => setCompareField(compareField, Number(v) as ComponentSelector)}>
                    <option value={String(VECTOR_MAGNITUDE)}>Magnitude</option>
                    <option value="0">X</option>
                    <option value="1">Y</option>
                    <option value="2">Z</option>
                  </Select>
                )}
              </div>
            </Block>
          </div>
        )}
      </Frame>

      <main className="flex min-w-0 flex-1 flex-col bg-wash">
        {header}
        <div className="relative flex min-h-0 flex-1">
          <div
            ref={viewportRef}
            className={cn('relative min-w-0 flex-1', probeMode && 'cursor-crosshair')}
            onPointerDown={(e) => { pointerDown.current = { x: e.clientX, y: e.clientY } }}
            onPointerUp={(e) => {
              const start = pointerDown.current
              pointerDown.current = null
              if (!probeMode || !start || !viewportRef.current) return
              // A drag is camera movement, not a probe.
              if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 4) return
              viewer.probeAt(e.clientX, e.clientY, viewportRef.current)
            }}
          >
            <div ref={viewer.containerRef} className={cn('absolute inset-x-0 top-0', hasTransport ? 'bottom-[60px]' : 'bottom-0')} />

            {probeMode && viewer.probe && (
              <div className="pop ofs-pop-in absolute left-3 top-3 z-10 min-w-[200px] px-3 py-2.5">
                <div className="mb-1.5 flex items-center justify-between gap-3">
                  <span className="t-eyebrow">Probe</span>
                  <button type="button" title="Clear probe" aria-label="Clear probe" onClick={viewer.clearProbe} className="-mr-1 flex h-6 w-6 items-center justify-center text-ink-3 hover:text-ink"><X size={13} /></button>
                </div>
                <p className="mb-1.5 font-mono text-[11.5px] text-ink-3">({viewer.probe.position.map(formatValue).join(', ')})</p>
                <table className="font-mono text-[12px]">
                  <tbody>
                    {Object.entries(viewer.probe.values).map(([name, vals]) => (
                      <tr key={name}>
                        <td className="pr-3 text-ink">{name}</td>
                        <td className="tabular-nums text-ink-2">{vals.length > 1 ? `(${vals.map(formatValue).join(', ')}) |${formatValue(Math.hypot(...vals))}|` : formatValue(vals[0]!)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {probeMode && !viewer.probe && viewer.status === 'ready' && (
              <p className="pop pointer-events-none absolute left-3 top-3 z-10 px-3 py-2 text-[12.5px] text-ink-2">Click the model to read field values.</p>
            )}

            {viewer.status === 'loading' && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center gap-3 text-[13.5px] text-ink-3"><Spinner /> Loading results</div>
            )}
            {viewer.status === 'empty' && (
              <div className="absolute inset-0">
                <EmptyState
                  title="No field data yet"
                  action={
                    <Button variant="primary" disabled={!canConvert} onClick={viewer.convert}>
                      {viewer.converting ? <><Spinner size={14} /> Converting</> : 'Convert results'}
                    </Button>
                  }
                >
                  Run the case, or convert an already solved case with foamToVTK.
                  {viewer.converting && viewer.convertLog.length > 0 && <span className="mt-2 block truncate font-mono text-[11.5px] text-ink-4">{viewer.convertLog[viewer.convertLog.length - 1]}</span>}
                </EmptyState>
              </div>
            )}
            {viewer.status === 'error' && !viewer.contextLost && (
              <div className="absolute inset-0">
                <EmptyState title="Results could not be loaded" action={<Button onClick={viewer.reload}>Try again</Button>}>{viewer.errorMessage}</EmptyState>
              </div>
            )}
            {viewer.contextLost && <ViewerUnavailable onRetry={viewer.retryContext} />}
          </div>

          {compareEnabled && (
            <div className="relative min-w-0 flex-1 border-l">
              <div ref={viewer.compareContainerRef} className={cn('absolute inset-x-0 top-0', hasTransport ? 'bottom-[60px]' : 'bottom-0')} />
              <span className="pop pointer-events-none absolute bottom-3 left-3 px-2 py-1 font-mono text-[11.5px] text-ink-2">{compareField ?? 'No field'}</span>
            </div>
          )}

          {viewer.status === 'ready' && (
            <div className="pop absolute right-3 top-3 z-10 flex items-center p-0.5" role="toolbar" aria-label="Viewport tools">
              {SNAP_VIEWS.map(({ preset, label }) => (
                <button key={preset} type="button" title={`View along ${preset}`} className="flex h-8 min-w-8 items-center justify-center px-1.5 font-mono text-[11.5px] text-ink-2 hover:bg-wash hover:text-ink" onClick={() => viewer.engine.setCameraPreset(preset)}>
                  {label}
                </button>
              ))}
              <span className="mx-1 h-5 w-px bg-line" />
              <IconButton label="Reset camera" onClick={() => viewer.engine.resetCamera()}><RotateCcw size={15} /></IconButton>
              <IconButton label={background === 'dark' ? 'Light background' : 'Dark background'} onClick={toggleBackground}>{background === 'dark' ? <Sun size={15} /> : <Moon size={15} />}</IconButton>
              <IconButton label="Probe: click a point to read field values" active={probeMode} onClick={() => { if (probeMode) viewer.clearProbe(); setProbeMode((m) => !m) }}><Crosshair size={15} /></IconButton>
              <IconButton label="Compare two fields side by side" active={compareEnabled} onClick={toggleCompare}><Columns2 size={15} /></IconButton>
              <IconButton label="Save a screenshot (PNG)" onClick={() => void takeScreenshot()}><Camera size={15} /></IconButton>
            </div>
          )}

          {viewer.status === 'ready' && (
            <div className="pointer-events-none absolute inset-x-0 bottom-2.5 z-10 flex justify-center">
              <TimeTransport times={viewer.times} />
            </div>
          )}
        </div>
      </main>
    </>
  )
}
