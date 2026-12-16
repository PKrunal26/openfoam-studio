/**
 * Moving a mesh into VTK.wasm and pulling the result back out.
 *
 * Every call into a VTK object is asynchronous. The binding dispatches C++
 * methods through JSPI, so a method returns a Promise even when the C++ it
 * wraps returns immediately — which is why nothing here is synchronous, and
 * why a filter never blocks the frame it was started from.
 *
 * Both sides keep their data in flat typed arrays, so nothing here parses or
 * copies more than it has to: the session's marshalling interface hands VTK a
 * copy of our arrays, and the output is read back through a zero-copy view and
 * snapshotted once.
 *
 * Cells go in as tetrahedra. The binding exposes only the single-cell-type
 * `SetCells`, OpenFOAM meshes are mixed, and the viewer already keeps a tet
 * decomposition for its own slicing — so one uniform cell type serves both and
 * costs nothing extra. Contouring and cutting on tets is exact: the fields are
 * linear inside a tet.
 */
import type { VtkObject, WasmSession } from './session.js'

/** VTK cell type 10. */
const VTK_TETRA = 10
/** vtkType.h data types, for reading an array back out of the heap. */
const VTK_UNSIGNED_CHAR = 3
const VTK_INT = 6
const VTK_FLOAT = 10
const VTK_DOUBLE = 11
const VTK_ID_TYPE = 12
const VTK_LONG_LONG = 16

/** Geometry in the layout the vtk.js renderer draws from. */
export interface MeshGeometry {
  points: Float32Array
  /** vtk cell array: [count, i0, …] */
  polys?: Uint32Array
  lines?: Uint32Array
  /** One value per point, when the filter produced any. */
  scalars?: Float32Array
}

/** The named point arrays a grid carries, so filters can pick one to work on. */
export interface GridFields {
  /** field name → values, interleaved by component */
  arrays: Record<string, { values: Float32Array; numComponents: number }>
}

/**
 * A mesh living in the wasm session.
 *
 * `release()` drops the C++ objects. VTK is reference counted and the proxies
 * hold a reference each, so a grid that is never released leaks the whole mesh.
 */
export interface WasmGrid {
  readonly grid: VtkObject
  readonly numPoints: number
  /** Make `name` the array that scalar filters work on. */
  useScalars(name: string, component: number): Promise<boolean>
  /** Make `name` the array that vector filters work on. */
  useVectors(name: string): Promise<boolean>
  release(): Promise<void>
}

/** |v| for a vector array, or the component, as a new array VTK can own. */
export function component(values: Float32Array, numComponents: number, index: number): Float32Array {
  if (numComponents === 1) return values
  const count = values.length / numComponents
  const out = new Float32Array(count)
  if (index < 0) {
    for (let i = 0; i < count; i++) {
      let sum = 0
      for (let c = 0; c < numComponents; c++) { const v = values[i * numComponents + c] ?? 0; sum += v * v }
      out[i] = Math.sqrt(sum)
    }
    return out
  }
  for (let i = 0; i < count; i++) out[i] = values[i * numComponents + index] ?? 0
  return out
}

/** Hands a mesh to VTK: points, tetrahedra and every point field. */
export async function buildGrid(
  session: WasmSession,
  points: Float32Array,
  tets: Uint32Array,
  fields: GridFields,
): Promise<WasmGrid> {
  const { vtk, arrays } = session
  const held: VtkObject[] = []
  const keep = <T extends VtkObject>(object: T): T => { held.push(object); return object }

  const grid = keep(vtk['vtkUnstructuredGrid']!())
  const vtkPoints = keep(vtk['vtkPoints']!())
  await vtkPoints['SetData'](keep(arrays.toVTKAoSArray(points, 3, 'Points')))
  await grid['SetPoints'](vtkPoints)

  // vtkCellArray wants signed offsets and connectivity.
  const numCells = Math.floor(tets.length / 4)
  const offsets = new Int32Array(numCells + 1)
  for (let i = 0; i <= numCells; i++) offsets[i] = i * 4
  const connectivity = new Int32Array(tets)
  const cells = keep(vtk['vtkCellArray']!())
  await cells['SetData'](keep(arrays.toVTKAoSArray(offsets, 1, 'Offsets')), keep(arrays.toVTKAoSArray(connectivity, 1, 'Connectivity')))
  await grid['SetCells'](VTK_TETRA, cells)

  const pointData = session.wrap(await grid['GetPointData']())
  if (!pointData) throw new Error('the grid has no point data')
  const added = new Map<string, { vector: VtkObject | null; numComponents: number; values: Float32Array }>()
  for (const [name, field] of Object.entries(fields.arrays)) {
    const vector = field.numComponents === 3
      ? keep(arrays.toVTKAoSArray(field.values, 3, name))
      : null
    if (vector) await pointData['AddArray'](vector)
    added.set(name, { vector, numComponents: field.numComponents, values: field.values })
  }

  // Scalars are set per request: a vector field has four readings (magnitude
  // and three components) and only one of them is active at a time.
  let activeScalars: VtkObject | null = null

  return {
    grid,
    numPoints: points.length / 3,
    async useScalars(name, index) {
      const field = added.get(name)
      if (!field) return false
      const values = component(field.values, field.numComponents, index)
      const array = arrays.toVTKAoSArray(values, 1, `${name}:scalars`)
      if (activeScalars) held.splice(held.indexOf(activeScalars), 1)
      activeScalars = array
      held.push(array)
      await pointData['SetScalars'](array)
      return true
    },
    async useVectors(name) {
      const field = added.get(name)
      if (!field?.vector) return false
      await pointData['SetVectors'](field.vector)
      return true
    },
    async release() {
      for (const object of held.reverse()) { try { await object['$delete']?.() } catch { /* already gone */ } }
      held.length = 0
    },
  }
}


/**
 * Copies a VTK array's values out of the wasm heap.
 *
 * The session's own `toJSTypedArray` reads the array's type synchronously,
 * which this build cannot answer — every call into C++ resolves a Promise — so
 * the type, the length and the pointer are fetched first and the copy is made
 * from the heap directly.
 */
async function readArray(session: WasmSession, array: VtkObject): Promise<Float64Array> {
  const [dataType, length, byteSize] = await Promise.all([
    array['GetDataType']() as Promise<number>,
    array['GetNumberOfValues']() as Promise<number>,
    array['GetDataTypeSize']() as Promise<number>,
  ])
  if (!length) return new Float64Array(0)
  const pointer = await array['GetPointer'](0)
  const view = (() => {
    switch (dataType) {
      case VTK_FLOAT: return session.arrays.copyFromHeap(pointer, length, Float32Array)
      case VTK_DOUBLE: return session.arrays.copyFromHeap(pointer, length, Float64Array)
      case VTK_UNSIGNED_CHAR: return session.arrays.copyFromHeap(pointer, length, Uint8Array)
      case VTK_INT: return session.arrays.copyFromHeap(pointer, length, Int32Array)
      case VTK_LONG_LONG: return session.arrays.copyFromHeap(pointer, length, BigInt64Array)
      case VTK_ID_TYPE:
        return byteSize === 8
          ? session.arrays.copyFromHeap(pointer, length, BigInt64Array)
          : session.arrays.copyFromHeap(pointer, length, Int32Array)
      default: throw new Error(`Unsupported VTK data type ${dataType}`)
    }
  })()
  const out = new Float64Array(length)
  for (let i = 0; i < length; i++) out[i] = Number((view as unknown as ArrayLike<number | bigint>)[i])
  return out
}

/**
 * VTK stores cells as an offsets/connectivity pair; vtk.js wants them run
 * together as [count, ids…]. Pure, and the shape is easy to get wrong, so it
 * is exported for its own tests.
 */
export function packCells(offsets: ArrayLike<number>, connectivity: ArrayLike<number>): Uint32Array | undefined {
  const numCells = offsets.length - 1
  if (numCells <= 0) return undefined
  const out = new Uint32Array(numCells + connectivity.length)
  let cursor = 0
  for (let cell = 0; cell < numCells; cell++) {
    const start = offsets[cell]!
    const end = offsets[cell + 1]!
    out[cursor++] = end - start
    for (let i = start; i < end; i++) out[cursor++] = connectivity[i]!
  }
  return out
}

/** The inverse: [count, ids…] back into the pair VTK takes. */
export function unpackCells(cells: ArrayLike<number>): { offsets: Int32Array; connectivity: Int32Array } {
  let numCells = 0
  for (let cursor = 0; cursor < cells.length;) { numCells++; cursor += (cells[cursor] ?? 0) + 1 }
  const offsets = new Int32Array(numCells + 1)
  const connectivity = new Int32Array(cells.length - numCells)
  let cursor = 0
  let write = 0
  for (let cell = 0; cell < numCells; cell++) {
    const length = cells[cursor++] ?? 0
    offsets[cell] = write
    for (let i = 0; i < length; i++) connectivity[write++] = cells[cursor++] ?? 0
  }
  offsets[numCells] = write
  return { offsets, connectivity }
}

/** Reads a cell array out of the session and packs it for the renderer. */
async function cellArray(session: WasmSession, cells: VtkObject | null): Promise<Uint32Array | undefined> {
  if (!cells) return undefined
  const offsetsArray = session.wrap(await cells['GetOffsetsArray']())
  const connectivityArray = session.wrap(await cells['GetConnectivityArray']())
  if (!offsetsArray || !connectivityArray) return undefined
  const offsets = await readArray(session, offsetsArray)
  const connectivity = await readArray(session, connectivityArray)
  return packCells(offsets, connectivity)
}

/** Copies a filter's polydata output into plain arrays. */
export async function readPolyData(session: WasmSession, output: VtkObject): Promise<MeshGeometry> {
  const empty: MeshGeometry = { points: new Float32Array(0) }
  const points = session.wrap(await output['GetPoints']())
  if (!points) return empty
  const data = session.wrap(await points['GetData']())
  if (!data) return empty
  const view = await readArray(session, data)
  if (!view.length) return empty

  const geometry: MeshGeometry = { points: Float32Array.from(view) }
  const polys = await cellArray(session, session.wrap(await output['GetPolys']()))
  if (polys) geometry.polys = polys
  const lines = await cellArray(session, session.wrap(await output['GetLines']()))
  if (lines) geometry.lines = lines

  const pointData = session.wrap(await output['GetPointData']())
  const scalars = pointData ? session.wrap(await pointData['GetScalars']()) : null
  if (scalars) {
    const values = await readArray(session, scalars)
    if (values.length === geometry.points.length / 3) geometry.scalars = Float32Array.from(values)
  }
  return geometry
}
