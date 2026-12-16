/**
 * The VTK.wasm runtime: real VTK, compiled to WebAssembly, running in the tab.
 *
 * vtk.js is a renderer — it draws what it is given but ships almost no filters,
 * and none that work on an unstructured grid. VTK.wasm is the C++ library
 * itself, so the Results view can contour, cut, tube and glyph the mesh the
 * solver actually produced, at whatever settings the student picks, without a
 * round trip to the server.
 *
 * It costs an 85 MB module (13 MB over the wire, served gzipped from our own
 * origin and cached by the browser), so it is loaded lazily — the first time
 * something needs a filter, not on page load — and every caller must cope with
 * it being unavailable: an old browser, a blocked fetch or a failed compile all
 * end here with `null`, and the viewer falls back to what it can draw itself.
 */
import { loadAsync, type StandaloneSession } from '@kitware/vtk-wasm'

/** Served by the classroom (and by vite in development) from public/vtk-wasm. */
const RUNTIME_URL = '/vtk-wasm'

export type VtkObject = Record<string, any>
export interface WasmSession {
  /** `vtk.vtkContourFilter()` and friends. */
  readonly vtk: Record<string, (properties?: Record<string, unknown>) => VtkObject>
  /**
   * Normalise whatever a C++ call handed back into something callable.
   *
   * Most methods resolve to a proxy already; a few hand back a bare `{ Id }`
   * that has no methods on it until it is re-wrapped. Everything read out of
   * a pipeline goes through here, so neither case has to be guessed at the
   * call site.
   */
  readonly wrap: (handle: unknown) => VtkObject | null
  /** Marshalling between our typed arrays and VTK's own. */
  readonly arrays: {
    toVTKAoSArray: (values: ArrayBufferView, numberOfComponents?: number, name?: string) => VtkObject
    copyFromHeap: <T>(pointer: unknown, length: number, constructor: new (buffer: ArrayBufferLike, byteOffset: number, length: number) => T) => T
  }
}

export type LoadState = 'idle' | 'loading' | 'ready' | 'failed'

let state: LoadState = 'idle'
let ready: WasmSession | null = null
let pending: Promise<WasmSession | null> | null = null
const listeners = new Set<(state: LoadState) => void>()

function announce(next: LoadState): void {
  state = next
  for (const listener of listeners) listener(next)
}

/** Follow the runtime's progress, for the one line of UI that reports it. */
export function onLoadState(listener: (state: LoadState) => void): () => void {
  listeners.add(listener)
  listener(state)
  return () => listeners.delete(listener)
}

export function loadState(): LoadState { return state }

/**
 * Give up on the runtime after a filter failed in it.
 *
 * The filters run inside a build of VTK whose object marshalling is not
 * entirely reliable here, and a failure mid-pipeline leaves the session in a
 * state worth abandoning rather than retrying on every redraw. The viewer
 * keeps drawing what it can draw itself, and the panel says so.
 */
export function abandonSession(reason: unknown): void {
  if (state === 'failed') return
  console.warn('VTK.wasm filter failed; falling back to the built-in overlays.', reason)
  ready = null
  pending = null
  announce('failed')
}

/**
 * The shared session, loading it on first use.
 *
 * One session for the whole tab: the module is large, and VTK objects can only
 * be passed between filters that belong to the same session anyway.
 */
export function wasmSession(): Promise<WasmSession | null> {
  if (pending) return pending
  announce('loading')
  pending = (async () => {
    try {
      const runtime = await loadAsync({ url: RUNTIME_URL, urlIsGzip: false })
      const session: StandaloneSession = runtime.createStandaloneSession()
      const vtk = session.vtk as unknown as WasmSession['vtk'] & { getVtkObject: (h: unknown) => VtkObject }
      ready = {
        vtk,
        wrap: (handle: unknown) => {
          if (handle === null || handle === undefined) return null
          try { return vtk.getVtkObject(handle) } catch { return handle as VtkObject }
        },
        arrays: session.typedArrayInterface as unknown as WasmSession['arrays'],
      }
      announce('ready')
      return ready
    } catch (error) {
      console.warn('VTK.wasm could not be loaded; falling back to the built-in overlays.', error)
      announce('failed')
      return null
    }
  })()
  return pending
}

/** The session if it is already loaded, for code that must not wait on it. */
export function wasmSessionNow(): WasmSession | null { return ready }
