import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { Box, RefreshCw, RotateCcw } from 'lucide-react'
import '@kitware/vtk.js/Rendering/Profiles/Geometry'
import vtkGenericRenderWindow from '@kitware/vtk.js/Rendering/Misc/GenericRenderWindow'
import vtkXMLPolyDataReader from '@kitware/vtk.js/IO/XML/XMLPolyDataReader'
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-expect-error — vtk.js legacy reader is JS-only, no .d.ts shipped
import vtkLegacyPolyDataReader from '@kitware/vtk.js/IO/Legacy/PolyDataReader'
import vtkActor from '@kitware/vtk.js/Rendering/Core/Actor'
import vtkMapper from '@kitware/vtk.js/Rendering/Core/Mapper'
import vtkPolyData from '@kitware/vtk.js/Common/DataModel/PolyData'
import { backendFetch } from '@/lib/backendFetch'
import { getVtkManifest, vtkFileUrl, type VtkFile } from '@/lib/api'
import { useProjectStore } from '@/store/useProjectStore'
import { useWorkbenchStore } from '@/store/useWorkbenchStore'
import { ViewerErrorBoundary, ViewerUnavailable } from '@/components/ui/ViewerErrorBoundary'
import { Button, EmptyState, IconButton, Readout, Spinner } from '@/components/ui/primitives'
import { attachContextLossListeners, getRenderingCanvas, hasUsable3DContext } from '@/lib/vtk/webgl'
import { patchLabel, patchMatches, unwrittenPatches, type SetupItem } from '@/lib/foam/deriveSetup'
import { parseLegacyVtk } from '@/lib/vtk/legacyVtkParser'
import { extractExternalSurface } from '@/lib/vtk/surfaceExtract'
import { uncoveredFaces, type FaceSet } from '@/lib/vtk/uncoveredFaces'
import type { SetupState } from '@/hooks/useSetup'
import { cn } from '@/lib/cn'
import { Frame } from './Frame'

type Rgb = [number, number, number]

type LoadState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'empty' }
  | { kind: 'ready'; timeStep: number | null }
  | { kind: 'error'; message: string }

export interface MeshPatch { name: string; color: string }

// Viridis-family hues that hold up on the wash background.
const PATCH_PALETTE = ['#31688e', '#35b779', '#fde725', '#443a83', '#21918c', '#90d743', '#3b528b', '#b5de2b']
/** A 2D case's empty sides fill the view: a pale fill keeps the cell edges readable. */
const EMPTY_FACE_COLOR = '#dfe9e6'
const WASH: Rgb = [0xf4 / 255, 0xf7 / 255, 0xf7 / 255]
const DIMMED: Rgb = [0.78, 0.82, 0.82]

function hexToRgb(hex: string): Rgb {
  const n = parseInt(hex.slice(1), 16)
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}

function patchNameFromFile(relPath: string): string {
  const base = relPath.split('/').pop() ?? relPath
  // Strip the extension and the `_<time>` suffix foamToVTK adds; with
  // -useTimeName the suffix can be fractional ("movingWall_0.5").
  return base.replace(/\.[^.]+$/, '').replace(/_[\d.eE+-]+$/, '')
}

/** `keys`: the boundary keys this actor answers to when highlighted. */
interface LoadedPatch { name: string; keys: string[]; hex: string; color: Rgb; actor: ReturnType<typeof vtkActor.newInstance> }

/** Largest legacy internal mesh parsed for the faces patch files leave out. */
const INTERNAL_MESH_LIMIT = 32 * 1024 * 1024

/**
 * Fit the mesh with a margin so walls at the edge of the view stay visible.
 * vtk.js resetCamera fits the vertical view angle only, so a long domain in a
 * narrow viewport would run off both sides: zoom out by the aspect too, as the
 * Results engine does.
 */
function fitCamera(grw: ReturnType<typeof vtkGenericRenderWindow.newInstance>) {
  const renderer = grw.getRenderer()
  renderer.resetCamera()
  const [width, height] = grw.getApiSpecificRenderWindow().getSize()
  const aspect = width > 0 && height > 0 ? width / height : 1
  renderer.getActiveCamera().zoom(0.82 * Math.min(1, aspect))
}

/**
 * The case's boundary patches from the earliest converted time (the mesh).
 * `highlight` is a boundary key (plain or quoted regex): matching patches keep
 * their colour, the rest fade.
 */
/** The sidebar's Generate mesh action, offered again wherever the mesh is missing. */
export const MeshActionContext = createContext<{ label: string; enabled: boolean; reason?: string; run: () => void } | null>(null)

export function GeometryViewport({ highlight, reloadKey, onPatches, boundaryKeys }: {
  highlight?: string | null
  reloadKey?: string | number
  onPatches?: (patches: MeshPatch[]) => void
  /** The case's boundary keys; names the faces no patch file covers. */
  boundaryKeys?: string[]
}) {
  return (
    <ViewerErrorBoundary>
      <GeometryViewportInner highlight={highlight} reloadKey={reloadKey} onPatches={onPatches} boundaryKeys={boundaryKeys} />
    </ViewerErrorBoundary>
  )
}

function GeometryViewportInner({ highlight, reloadKey, onPatches, boundaryKeys }: {
  highlight?: string | null
  reloadKey?: string | number
  onPatches?: (patches: MeshPatch[]) => void
  boundaryKeys?: string[]
}) {
  const project = useProjectStore((s) => s.project)
  const meshAction = useContext(MeshActionContext)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const grwRef = useRef<ReturnType<typeof vtkGenericRenderWindow.newInstance> | null>(null)
  const loadedRef = useRef<LoadedPatch[]>([])
  const onPatchesRef = useRef(onPatches)
  onPatchesRef.current = onPatches
  const keysSignature = (boundaryKeys ?? []).join('\n')
  const [state, setState] = useState<LoadState>({ kind: 'idle' })
  const [patchCount, setPatchCount] = useState(0)
  const [reloadTick, setReloadTick] = useState(0)
  const [reinitTick, setReinitTick] = useState(0)
  const [contextLost, setContextLost] = useState(false)

  const retryContext = () => {
    setContextLost(false)
    setReinitTick((t) => t + 1)
    setReloadTick((t) => t + 1)
  }

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const grw = vtkGenericRenderWindow.newInstance({ background: [...WASH] })
    grw.setContainer(container)
    grw.resize()
    grwRef.current = grw
    const detach = attachContextLossListeners(getRenderingCanvas(grw), {
      onLost: () => setContextLost(true),
      onRestored: () => {
        setContextLost(false)
        setReinitTick((t) => t + 1)
        setReloadTick((t) => t + 1)
      },
    })
    if (!hasUsable3DContext(grw)) setContextLost(true)
    return () => {
      detach()
      loadedRef.current.forEach((p) => p.actor.delete())
      loadedRef.current = []
      grw.delete()
      grwRef.current = null
    }
  }, [reinitTick])

  useEffect(() => {
    if (!project) return
    let cancelled = false
    const grw = grwRef.current
    if (!grw) return

    const load = async () => {
      setState({ kind: 'loading' })
      const renderer = grw.getRenderer()
      loadedRef.current.forEach((p) => { renderer.removeActor(p.actor); p.actor.delete() })
      loadedRef.current = []

      let manifest: VtkFile[] = []
      try {
        manifest = (await getVtkManifest(project.id)).files
      } catch (err) {
        if (!cancelled) setState({ kind: 'error', message: err instanceof Error ? err.message : String(err) })
        return
      }

      // Boundary patches of the earliest time are the mesh; internal cells are
      // not renderable here, but the patches cover the surface.
      const patchFiles = manifest.filter((f) => f.kind === 'patch')
      if (patchFiles.length === 0) {
        if (cancelled) return
        if (manifest.some((f) => f.kind === 'internalMesh' && f.ext === '.vtk')) {
          setState({ kind: 'error', message: 'This mesh was written as legacy ASCII without boundary patches. Run the case again to regenerate it.' })
        } else if (manifest.some((f) => f.kind === 'internalMesh')) {
          setState({ kind: 'error', message: 'The internal mesh is there but no boundary patches were written. Run the case again.' })
        } else {
          setState({ kind: 'empty' })
        }
        onPatchesRef.current?.([])
        return
      }
      const minStep = patchFiles.reduce<number | null>((acc, f) => (f.time == null ? acc : acc == null ? f.time : Math.min(acc, f.time)), null)
      const meshPatches = patchFiles.filter((f) => f.time === minStep || (minStep == null && f.time == null))

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const addActor = (polyData: any, name: string, keys: string[], hex = PATCH_PALETTE[loadedRef.current.length % PATCH_PALETTE.length]!) => {
        const mapper = vtkMapper.newInstance()
        mapper.setInputData(polyData)
        const actor = vtkActor.newInstance()
        actor.setMapper(mapper)
        const color = hexToRgb(hex)
        const prop = actor.getProperty()
        prop.setColor(...color)
        prop.setEdgeVisibility(true)
        prop.setEdgeColor(0.05, 0.08, 0.09)
        prop.setLineWidth(1)
        renderer.addActor(actor)
        loadedRef.current.push({ name, keys, hex, color, actor })
      }
      const covered: FaceSet[] = []

      for (const file of meshPatches) {
        try {
          const res = await backendFetch(vtkFileUrl(project.id, file.relPath))
          if (!res.ok) throw new Error(`${res.status} ${res.statusText}`)
          if (cancelled) return
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          let polyData: any
          if (file.ext === '.vtp') {
            const buf = await res.arrayBuffer()
            if (cancelled) return
            const reader = vtkXMLPolyDataReader.newInstance()
            reader.parseAsArrayBuffer(buf)
            polyData = reader.getOutputData(0)
          } else {
            const text = await res.text()
            if (cancelled) return
            const reader = vtkLegacyPolyDataReader.newInstance()
            reader.parseAsText(text)
            polyData = reader.getOutputData(0)
          }
          const name = patchNameFromFile(file.relPath)
          addActor(polyData, name, [name])
          covered.push({ points: polyData.getPoints().getData(), polys: polyData.getPolys().getData() })
        } catch (err) {
          // Skip a broken patch: partial geometry is still useful.
          // eslint-disable-next-line no-console
          console.warn(`Failed to load VTK patch ${file.relPath}:`, err)
        }
      }
      if (cancelled) return
      if (loadedRef.current.length === 0) { setState({ kind: 'empty' }); onPatchesRef.current?.([]); return }

      // foamToVTK writes no file for `empty` patches, so a 2D case would show
      // edge-on. Add the outer faces no patch file covers, from the internal mesh.
      const internal = manifest.find((f) => f.kind === 'internalMesh' && f.ext === '.vtk' && f.time === minStep && f.size <= INTERNAL_MESH_LIMIT)
      if (internal) {
        try {
          const res = await backendFetch(vtkFileUrl(project.id, internal.relPath))
          if (!res.ok) throw new Error(`${res.status} ${res.statusText}`)
          const text = await res.text()
          if (cancelled) return
          const grid = parseLegacyVtk(text)
          if (grid.cells) {
            const rest = uncoveredFaces({ points: grid.points, polys: extractExternalSurface(grid.points, grid.cells).polys }, covered)
            if (rest.numFaces > 0) {
              const keys = unwrittenPatches(keysSignature ? keysSignature.split('\n') : [], loadedRef.current.map((p) => p.name))
              const polyData = vtkPolyData.newInstance()
              polyData.getPoints().setData(grid.points, 3)
              polyData.getPolys().setData(rest.polys)
              addActor(polyData, keys.length ? keys.join('|') : 'emptyFaces', keys, EMPTY_FACE_COLOR)
            }
          }
        } catch (err) {
          // Patches alone still show the mesh, just not a 2D case's cells.
          // eslint-disable-next-line no-console
          console.warn(`Failed to add the faces of ${internal.relPath}:`, err)
        }
        if (cancelled) return
      }

      fitCamera(grw)
      try {
        grw.getRenderWindow().render()
      } catch (err) {
        // Transient WebGL context loss throws here; show the fallback instead.
        // eslint-disable-next-line no-console
        console.error('vtk.js render failed (WebGL context likely lost):', err)
        if (!cancelled) setContextLost(true)
        return
      }
      setPatchCount(loadedRef.current.length)
      onPatchesRef.current?.(loadedRef.current.map((p) => ({ name: p.name, color: p.hex })))
      setState({ kind: 'ready', timeStep: minStep })
    }

    void load()
    return () => { cancelled = true }
  }, [project, reloadTick, reloadKey, keysSignature])

  // Highlight: matching patches keep their colour, everything else fades.
  useEffect(() => {
    const grw = grwRef.current
    if (!grw || state.kind !== 'ready') return
    for (const patch of loadedRef.current) {
      const lit = !highlight || [patch.name, ...patch.keys].some((key) => patchMatches(highlight, key))
      const prop = patch.actor.getProperty()
      prop.setColor(...(lit ? patch.color : DIMMED))
      prop.setOpacity(lit ? 1 : 0.28)
      prop.setEdgeColor(...((lit ? [0.05, 0.08, 0.09] : [0.6, 0.65, 0.66]) as Rgb))
    }
    try { grw.getRenderWindow().render() } catch { setContextLost(true) }
  }, [highlight, state.kind, patchCount])

  useEffect(() => {
    if (!containerRef.current) return
    const observer = new ResizeObserver(() => grwRef.current?.resize())
    observer.observe(containerRef.current)
    return () => observer.disconnect()
  }, [])

  return (
    <div className="relative h-full w-full bg-wash">
      <div ref={containerRef} className="absolute inset-0" />
      {state.kind === 'loading' && <div className="pointer-events-none absolute inset-0 flex items-center justify-center gap-3 text-[13.5px] text-ink-3"><Spinner /> Loading the mesh</div>}
      {state.kind === 'empty' && (
        <div className="absolute inset-0">
          <EmptyState
            title="No mesh yet"
            action={meshAction && (
              <Button variant="primary" disabled={!meshAction.enabled} title={meshAction.reason} onClick={meshAction.run}><Box size={14} /> {meshAction.label}</Button>
            )}
          >
            Generate the mesh to see the geometry and its boundary patches, without solving. Running the case meshes it too.
          </EmptyState>
        </div>
      )}
      {state.kind === 'error' && (
        <div className="absolute inset-0"><EmptyState title="The mesh could not be shown">{state.message}</EmptyState></div>
      )}
      {state.kind === 'ready' && (
        <div className="pop absolute right-3 top-3 z-10 flex items-center p-0.5" role="toolbar" aria-label="Viewport tools">
          <IconButton label="Reset camera" onClick={() => { const grw = grwRef.current; if (!grw) return; fitCamera(grw); grw.getRenderWindow().render() }}><RotateCcw size={15} /></IconButton>
          <IconButton label="Reload the mesh" onClick={() => setReloadTick((t) => t + 1)}><RefreshCw size={15} /></IconButton>
        </div>
      )}
      {contextLost && <ViewerUnavailable onRetry={retryContext} />}
    </div>
  )
}

function boundaryItems(setup: SetupState): SetupItem[] {
  return setup.sections.find((section) => section.node === 'boundaryConditions')?.items ?? []
}

/** The case's boundary keys, as the field files spell them. */
export function boundaryKeys(setup: SetupState): string[] {
  return boundaryItems(setup).map((item) => item.id.slice(3))
}

/** Setup item (if any) whose boundary key covers this mesh patch. */
export function boundaryItemFor(setup: SetupState, patch: string): SetupItem | undefined {
  return boundaryItems(setup).find((item) => patchMatches(item.id.slice(3), patch))
}

/** Geometry selection: patch list in the Inspector, the mesh in the main area. */
export function GeometryWorkspace({ setup, reloadKey }: { setup: SetupState; reloadKey?: string | number }) {
  const select = useWorkbenchStore((s) => s.select)
  const [patches, setPatches] = useState<MeshPatch[]>([])
  const [hover, setHover] = useState<string | null>(null)
  const mesh = useMemo(() => setup.sections.find((section) => section.node === 'mesh')?.items[0], [setup.sections])
  const keys = useMemo(() => boundaryKeys(setup), [setup])

  return (
    <>
      <Frame eyebrow="Geometry" title="Mesh and patches" footer={mesh ? mesh.files[0] : undefined}>
        {mesh?.summary && (
          <div className="mb-6">
            {mesh.summary.map((entry) => <Readout key={entry.label} label={entry.label} value={entry.value} />)}
          </div>
        )}
        <h3 className="t-eyebrow mb-1.5">Patches</h3>
        {patches.length === 0 ? (
          <p className="text-[13px] leading-relaxed text-ink-3">Patches are listed once the mesh has been generated.</p>
        ) : (
          <ul className="-mx-5">
            {patches.map((patch) => {
              const item = boundaryItemFor(setup, patch.name)
              return (
                <li key={patch.name}>
                  <button
                    type="button"
                    disabled={!item}
                    title={item ? `Open the boundary conditions for ${patch.name}` : undefined}
                    onMouseEnter={() => setHover(patch.name)}
                    onMouseLeave={() => setHover(null)}
                    onFocus={() => setHover(patch.name)}
                    onBlur={() => setHover(null)}
                    onClick={() => item && select({ kind: 'setup', itemId: item.id })}
                    className={cn('flex h-9 w-full items-center gap-2.5 px-5 text-left text-[13px]', item && 'hover:bg-wash')}
                  >
                    <span className="h-3 w-3 shrink-0 shadow-[inset_0_0_0_1px_rgba(0,0,0,0.14)]" style={{ background: patch.color }} />
                    <span className="min-w-0 flex-1 truncate">{patchLabel(patch.name)}</span>
                    <span className="shrink-0 font-mono text-[11.5px] text-ink-3">{patch.name}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </Frame>
      <main className="min-w-0 flex-1">
        <GeometryViewport highlight={hover} reloadKey={reloadKey} onPatches={setPatches} boundaryKeys={keys} />
      </main>
    </>
  )
}
