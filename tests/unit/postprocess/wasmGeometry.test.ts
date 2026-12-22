import { describe, it, expect } from 'vitest'
import { component, readPolyData, unpackCells } from '../../../renderer/lib/wasm/geometry'
import { contourValues } from '../../../renderer/lib/wasm/filters'
import type { VtkObject, WasmSession } from '../../../renderer/lib/wasm/session'

describe('cell arrays', () => {
  it('unpacks the renderer layout back into the pair VTK takes', () => {
    const { offsets, connectivity } = unpackCells([3, 0, 1, 2, 4, 4, 5, 6, 7])
    expect([...offsets]).toEqual([0, 3, 7])
    expect([...connectivity]).toEqual([0, 1, 2, 4, 5, 6, 7])
  })

  it('reads an empty cell list as no cells at all', () => {
    const { offsets, connectivity } = unpackCells([])
    expect([...offsets]).toEqual([0])
    expect(connectivity).toHaveLength(0)
  })
})

describe('reading a filter result out of the session', () => {
  // Stands in for the VTK heap: a pointer is an index into `heap`, and 0 is the
  // null pointer, whose bytes are whatever happens to live there.
  const VTK_FLOAT = 10, VTK_ID_TYPE = 12
  const heap: ArrayLike<number>[] = [[7, 9_000, 3, 20_000]]
  const array = (values: ArrayLike<number>, type: number): VtkObject => {
    const pointer = heap.push(values) - 1
    return { GetDataType: async () => type, GetNumberOfValues: async () => values.length, GetDataTypeSize: async () => 4, GetPointer: async () => pointer }
  }
  /** What VTK returns for the offsets of same-sized cells: values, but no memory. */
  const withoutMemory = (count: number): VtkObject =>
    ({ GetDataType: async () => 6, GetNumberOfValues: async () => count, GetDataTypeSize: async () => 4, GetPointer: async () => null })
  const cells = (legacy: number[]): VtkObject => ({
    GetOffsetsArray: async () => withoutMemory(2), GetConnectivityArray: async () => withoutMemory(3),
    ExportLegacyFormat: async (target: { fill: (values: number[]) => void }) => target.fill(legacy),
  })
  const session: WasmSession = {
    wrap: (handle) => handle as VtkObject | null,
    vtk: { vtkIdTypeArray: () => { let inner = array([], VTK_ID_TYPE); return { fill: (values: number[]) => { inner = array(values, VTK_ID_TYPE) }, GetDataType: () => inner['GetDataType'](), GetNumberOfValues: () => inner['GetNumberOfValues'](), GetDataTypeSize: () => inner['GetDataTypeSize'](), GetPointer: (at: number) => inner['GetPointer'](at) } } },
    arrays: { toVTKAoSArray: () => ({}), copyFromHeap: (pointer, length, type) => new type(Float64Array.from({ length }, (_, i) => heap[Number(pointer ?? 0)]![i] ?? 0) as unknown as ArrayBufferLike, 0, length) },
  }
  const output = (points: VtkObject, polys: number[], lines: number[]): VtkObject => ({
    GetPoints: async () => ({ GetData: async () => points }), GetPolys: async () => cells(polys), GetLines: async () => cells(lines), GetPointData: async () => null,
  })

  it('reads the cells when VTK keeps their offsets as a formula', async () => {
    const geometry = await readPolyData(session, output(array([0, 0, 0, 1, 0, 0, 0, 1, 0], VTK_FLOAT), [3, 1, 0, 2], []))
    expect([...geometry.points]).toEqual([0, 0, 0, 1, 0, 0, 0, 1, 0])
    expect([...geometry.polys!]).toEqual([3, 1, 0, 2])
    expect(geometry.lines).toBeUndefined()
  })

  it('refuses an array with no memory instead of reading address 0', async () => {
    await expect(readPolyData(session, output(withoutMemory(9), [], []))).rejects.toThrow(/no memory/)
  })
})

describe('component', () => {
  const vectors = new Float32Array([3, 4, 0, 0, 0, 2])

  it('returns a scalar field untouched', () => {
    const scalars = new Float32Array([1, 2, 3])
    expect(component(scalars, 1, 0)).toBe(scalars)
  })

  it('takes one component of a vector field', () => {
    expect([...component(vectors, 3, 1)]).toEqual([4, 0])
  })

  it('takes the magnitude for component -1', () => {
    expect([...component(vectors, 3, -1)]).toEqual([5, 2])
  })
})

describe('contourValues', () => {
  it('spaces the levels evenly inside the range', () => {
    expect(contourValues([0, 4], 3)).toEqual([1, 2, 3])
  })

  it('keeps every level off the ends, where a contour would be degenerate', () => {
    const values = contourValues([0, 1], 9)
    expect(Math.min(...values)).toBeGreaterThan(0)
    expect(Math.max(...values)).toBeLessThan(1)
  })

  it('asks for at least one level', () => {
    expect(contourValues([0, 10], 0)).toHaveLength(1)
    expect(contourValues([0, 10], -4)).toHaveLength(1)
  })

  it('gives one level for a field that is the same everywhere', () => {
    expect(contourValues([2, 2], 6)).toEqual([2])
  })
})
