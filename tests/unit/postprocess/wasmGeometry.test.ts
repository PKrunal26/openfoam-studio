import { describe, it, expect } from 'vitest'
import { component, packCells, unpackCells } from '../../../renderer/lib/wasm/geometry'
import { contourValues } from '../../../renderer/lib/wasm/filters'

describe('cell arrays', () => {
  it('packs VTK offsets and connectivity into the renderer layout', () => {
    // Two triangles and a quad.
    const offsets = [0, 3, 6, 10]
    const connectivity = [0, 1, 2, 2, 1, 3, 4, 5, 6, 7]
    expect([...packCells(offsets, connectivity)!]).toEqual([3, 0, 1, 2, 3, 2, 1, 3, 4, 4, 5, 6, 7])
  })

  it('unpacks the renderer layout back into the pair VTK takes', () => {
    const { offsets, connectivity } = unpackCells([3, 0, 1, 2, 4, 4, 5, 6, 7])
    expect([...offsets]).toEqual([0, 3, 7])
    expect([...connectivity]).toEqual([0, 1, 2, 4, 5, 6, 7])
  })

  it('round-trips a polyline set unchanged', () => {
    const lines = [4, 0, 1, 2, 3, 2, 4, 5, 3, 6, 7, 8]
    const { offsets, connectivity } = unpackCells(lines)
    expect([...packCells(offsets, connectivity)!]).toEqual(lines)
  })

  it('has nothing to pack when the filter produced no cells', () => {
    expect(packCells([0], [])).toBeUndefined()
    expect(packCells([], [])).toBeUndefined()
  })

  it('reads an empty cell list as no cells at all', () => {
    const { offsets, connectivity } = unpackCells([])
    expect([...offsets]).toEqual([0])
    expect(connectivity).toHaveLength(0)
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
