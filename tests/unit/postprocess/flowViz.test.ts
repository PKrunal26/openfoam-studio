import { describe, it, expect } from 'vitest'
import type { VtkCells, VtkDataArray } from '../../../renderer/lib/vtk/legacyVtkParser'
import { VelocityField } from '../../../renderer/lib/vtk/velocityField'
import { evenlySpacedStreamlines } from '../../../renderer/lib/vtk/streamlines'
import { ParticleSwarm } from '../../../renderer/lib/vtk/particles'

/** nx × ny hexes over [0,nx] × [0,ny] × [0,1]. */
function hexGrid(nx: number, ny: number): { points: Float32Array; cells: VtkCells } {
  const pointIndex = (i: number, j: number, k: number) => (k * (ny + 1) + j) * (nx + 1) + i
  const points = new Float32Array((nx + 1) * (ny + 1) * 2 * 3)
  for (let k = 0; k < 2; k++)
    for (let j = 0; j <= ny; j++)
      for (let i = 0; i <= nx; i++) {
        const p = pointIndex(i, j, k) * 3
        points[p] = i
        points[p + 1] = j
        points[p + 2] = k
      }
  const connectivity = new Uint32Array(nx * ny * 8)
  const offsets = new Uint32Array(nx * ny + 1)
  const types = new Uint8Array(nx * ny).fill(12)
  let c = 0
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const base = c * 8
      connectivity[base] = pointIndex(i, j, 0)
      connectivity[base + 1] = pointIndex(i + 1, j, 0)
      connectivity[base + 2] = pointIndex(i + 1, j + 1, 0)
      connectivity[base + 3] = pointIndex(i, j + 1, 0)
      connectivity[base + 4] = pointIndex(i, j, 1)
      connectivity[base + 5] = pointIndex(i + 1, j, 1)
      connectivity[base + 6] = pointIndex(i + 1, j + 1, 1)
      connectivity[base + 7] = pointIndex(i, j + 1, 1)
      c++
      offsets[c] = c * 8
    }
  return { points, cells: { connectivity, offsets, types } }
}

function uniformU(numPoints: number, v: [number, number, number]): VtkDataArray {
  const data = new Float32Array(numPoints * 3)
  for (let i = 0; i < numPoints; i++) {
    data[i * 3] = v[0]
    data[i * 3 + 1] = v[1]
    data[i * 3 + 2] = v[2]
  }
  return { name: 'U', numComponents: 3, numTuples: numPoints, data }
}

function field(nx: number, ny: number, v: [number, number, number]): VelocityField {
  const { points, cells } = hexGrid(nx, ny)
  return new VelocityField(points, cells, uniformU(points.length / 3, v))
}

/** Walks a vtk polyline cell array, yielding each line's point indices. */
function readLines(lines: Uint32Array): number[][] {
  const out: number[][] = []
  for (let i = 0; i < lines.length;) {
    const n = lines[i]!
    out.push(Array.from(lines.subarray(i + 1, i + 1 + n)))
    i += n + 1
  }
  return out
}

describe('VelocityField', () => {
  it('interpolates velocity inside the mesh and reports nothing outside', () => {
    const f = field(4, 4, [2, 0, 0])
    const out: [number, number, number] = [0, 0, 0]
    expect(f.sample(2, 2, 0.5, out)).toBe(true)
    expect(out[0]).toBeCloseTo(2)
    expect(f.sample(-5, 2, 0.5, out)).toBe(false)
  })

  it('knows the fastest speed in the field', () => {
    expect(field(2, 2, [3, 4, 0]).maxSpeed).toBeCloseTo(5)
  })

  it('seeds random points that all land inside the mesh', () => {
    const f = field(4, 4, [1, 0, 0])
    const out: [number, number, number] = [0, 0, 0]
    const probe: [number, number, number] = [0, 0, 0]
    for (let i = 0; i < 50; i++) {
      f.randomPoint(out)
      expect(f.sample(out[0], out[1], out[2], probe)).toBe(true)
    }
  })
})

describe('evenlySpacedStreamlines', () => {
  it('fills a uniform flow with roughly parallel lines', () => {
    const lines = evenlySpacedStreamlines(field(12, 12, [1, 0, 0]), { separation: 2 })
    const polylines = readLines(lines.lines)
    expect(polylines.length).toBeGreaterThanOrEqual(4)
    for (const line of polylines) {
      const first = line[0]! * 3
      const last = line[line.length - 1]! * 3
      // A streamline of +x flow runs along x at constant y.
      expect(lines.points[last]! - lines.points[first]!).toBeGreaterThan(5)
      expect(Math.abs(lines.points[last + 1]! - lines.points[first + 1]!)).toBeLessThan(0.5)
    }
  })

  it('keeps lines at least the separation distance apart', () => {
    const separation = 2
    const result = evenlySpacedStreamlines(field(12, 12, [1, 0, 0]), { separation })
    const polylines = readLines(result.lines)
    const yOf = (line: number[]) => result.points[line[0]! * 3 + 1]!
    const ys = polylines.map(yOf).sort((a, b) => a - b)
    for (let i = 1; i < ys.length; i++) {
      expect(ys[i]! - ys[i - 1]!).toBeGreaterThan(separation * 0.45)
    }
  })

  it('spaces lines more tightly when asked for a smaller separation', () => {
    const sparse = evenlySpacedStreamlines(field(12, 12, [1, 0, 0]), { separation: 4 })
    const dense = evenlySpacedStreamlines(field(12, 12, [1, 0, 0]), { separation: 1.5 })
    expect(readLines(dense.lines).length).toBeGreaterThan(readLines(sparse.lines).length)
  })

  it('colours every point with the local speed', () => {
    const result = evenlySpacedStreamlines(field(8, 8, [3, 4, 0]), { separation: 2 })
    expect(result.scalars.length).toBe(result.points.length / 3)
    for (const value of result.scalars) expect(value).toBeCloseTo(5, 3)
  })

  it('returns nothing for a field at rest', () => {
    const result = evenlySpacedStreamlines(field(6, 6, [0, 0, 0]), { separation: 2 })
    expect(result.lines.length).toBe(0)
  })
})

describe('ParticleSwarm', () => {
  it('carries particles downstream at the local speed', () => {
    // Long enough that nothing reaches the outlet, and ageless, so every
    // particle is still the one that was seeded.
    const f = field(40, 4, [1, 0, 0])
    const swarm = new ParticleSwarm(40, { seed: 7, life: 1e9 })
    swarm.reset(f)
    const before = swarm.positions.slice()
    for (let i = 0; i < 5; i++) swarm.advance(f, 0.2)
    for (let i = 0; i < 40; i++) {
      expect(swarm.positions[i * 3]! - before[i * 3]!).toBeCloseTo(1, 4)
      expect(swarm.positions[i * 3 + 1]!).toBeCloseTo(before[i * 3 + 1]!, 5)
    }
  })

  it('builds a valid polyline cell array from the tails', () => {
    const f = field(12, 4, [1, 0, 0])
    const swarm = new ParticleSwarm(20, { seed: 1, tail: 6 })
    swarm.reset(f)
    for (let i = 0; i < 10; i++) swarm.advance(f, 0.1)
    const { points, lines, scalars } = swarm.geometry()
    expect(scalars.length).toBe(points.length / 3)
    const polylines = readLines(lines)
    expect(polylines.length).toBeGreaterThan(0)
    for (const line of polylines) {
      expect(line.length).toBeGreaterThanOrEqual(2)
      for (const index of line) expect(index).toBeLessThan(points.length / 3)
    }
  })

  it('reseeds particles that leave the mesh, keeping the count steady', () => {
    const f = field(6, 4, [1, 0, 0])
    const swarm = new ParticleSwarm(30, { seed: 3 })
    swarm.reset(f)
    const probe: [number, number, number] = [0, 0, 0]
    for (let i = 0; i < 400; i++) swarm.advance(f, 0.5)
    let inside = 0
    for (let i = 0; i < 30; i++) {
      if (f.sample(swarm.positions[i * 3]!, swarm.positions[i * 3 + 1]!, swarm.positions[i * 3 + 2]!, probe)) inside++
    }
    expect(inside).toBe(30)
  })

  it('is deterministic for a given seed', () => {
    const f = field(8, 4, [1, 0.2, 0])
    const run = () => {
      const swarm = new ParticleSwarm(10, { seed: 42 })
      swarm.reset(f)
      for (let i = 0; i < 5; i++) swarm.advance(f, 0.3)
      return Array.from(swarm.positions)
    }
    expect(run()).toEqual(run())
  })
})
