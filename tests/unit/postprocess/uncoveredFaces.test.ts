import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseLegacyVtk } from '../../../renderer/lib/vtk/legacyVtkParser'
import { extractExternalSurface } from '../../../renderer/lib/vtk/surfaceExtract'
import { uncoveredFaces } from '../../../renderer/lib/vtk/uncoveredFaces'

const here = path.dirname(fileURLToPath(import.meta.url))
const fixture = (rel: string) =>
  fs.readFileSync(path.join(here, '..', '..', 'fixtures', 'vtk', rel), 'utf8')

// Two unit hexes side by side along x: 10 external quads.
const gridPoints = new Float32Array([
  0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0,
  0, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1,
  2, 0, 0, 2, 1, 0, 2, 0, 1, 2, 1, 1,
])
const gridCells = {
  connectivity: new Uint32Array([0, 1, 2, 3, 4, 5, 6, 7, 1, 8, 9, 2, 5, 10, 11, 6]),
  offsets: new Uint32Array([0, 8, 16]),
  types: new Uint8Array([12, 12]),
}

/** The x = `x` end face as a patch file would write it: its own points, its own order. */
function endPatch(x: number, noise = 0) {
  return {
    points: new Float32Array([x, 1, 1 + noise, x, 0, 1, x, 0, 0, x, 1 + noise, 0]),
    polys: new Uint32Array([4, 0, 1, 2, 3]),
  }
}

describe('uncoveredFaces', () => {
  const surface = extractExternalSurface(gridPoints, gridCells)

  it('keeps every external face when no patch was written', () => {
    const out = uncoveredFaces({ points: gridPoints, polys: surface.polys }, [])
    expect(out.numFaces).toBe(10)
    expect(out.polys.length).toBe(50)
  })

  it('drops the faces a patch covers, matched by position not by point id', () => {
    const out = uncoveredFaces({ points: gridPoints, polys: surface.polys }, [endPatch(0), endPatch(2)])
    expect(out.numFaces).toBe(8)
    // What is left indexes the grid's points, in vtk cell-array layout.
    for (let i = 0; i < out.polys.length; i += 5) {
      expect(out.polys[i]).toBe(4)
      const xs = [1, 2, 3, 4].map((k) => gridPoints[out.polys[i + k]! * 3]!)
      expect(xs.every((x) => x === 0) || xs.every((x) => x === 2)).toBe(false)
    }
  })

  it('tolerates the rounding a separate ASCII file brings', () => {
    const out = uncoveredFaces({ points: gridPoints, polys: surface.polys }, [endPatch(0, 1e-7)])
    expect(out.numFaces).toBe(9)
  })

  it('finds the empty front and back of a 2D case that foamToVTK does not write', () => {
    const grid = parseLegacyVtk(fixture('cavity_10.vtk'))
    const ext = extractExternalSurface(grid.points, grid.cells!)
    const patches = ['movingWall/movingWall_10.vtk', 'fixedWalls/fixedWalls_10.vtk'].map((rel) => {
      const patch = parseLegacyVtk(fixture(rel))
      return { points: patch.points, polys: patch.polys! }
    })
    const out = uncoveredFaces({ points: grid.points, polys: ext.polys }, patches)
    // One cell layer: each cell has one front face and one back face.
    expect(out.numFaces).toBe(2 * grid.numCells)
  })
})
