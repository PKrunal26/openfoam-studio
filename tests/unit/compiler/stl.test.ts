import { describe, expect, it } from 'vitest'
import { partBounds } from '../../../core/caseModel/geometry.js'
import type { GeometryPart } from '../../../core/caseModel/caseModel.js'
import { partTriangles, solidsToStl, signedVolume } from '../../../core/compiler/stl.js'

const part = (kind: GeometryPart['kind'], extra: Partial<GeometryPart> = {}): GeometryPart => ({
  id: 'p1', kind, name: 'P', position: [1, 2, 3], size: [2, 1, 0.5], hole: false, ...extra,
})

describe('partTriangles', () => {
  it('builds a closed, outward-facing box with the right volume', () => {
    const tris = partTriangles(part('box'))
    expect(tris).toHaveLength(12)
    expect(signedVolume(tris)).toBeCloseTo(2 * 1 * 0.5, 6)
  })

  it('builds a cylinder along z and a sphere close to their true volumes', () => {
    const cyl = part('cylinder', { size: [1, 1, 2] })
    expect(signedVolume(partTriangles(cyl)) / (Math.PI * 0.25 * 2)).toBeGreaterThan(0.98)
    const sph = part('sphere', { size: [1, 1, 1] })
    const ratio = signedVolume(partTriangles(sph)) / ((4 / 3) * Math.PI * 0.125)
    expect(ratio).toBeGreaterThan(0.97)
    expect(ratio).toBeLessThanOrEqual(1)
  })

  it('turns and moves the part, staying inside its bounds', () => {
    const turned = part('box', { rotation: [0, 0, 30] })
    const b = partBounds(turned)
    for (const t of partTriangles(turned)) for (const v of t) for (let i = 0; i < 3; i++) {
      expect(v[i]!).toBeGreaterThanOrEqual(b.min[i]! - 1e-9)
      expect(v[i]!).toBeLessThanOrEqual(b.max[i]! + 1e-9)
    }
    expect(signedVolume(partTriangles(turned))).toBeCloseTo(1, 6)
  })
})

describe('solidsToStl', () => {
  it('writes one named ASCII solid per part, skipping holes', () => {
    const text = solidsToStl([part('box', { name: 'Box 1' }), part('sphere', { id: 'h', name: 'Hole', hole: true })])
    expect(text.match(/^solid /gm)).toHaveLength(1)
    // snappyHexMesh names each patch body_<solid>, so solids carry the part's own name.
    expect(text).toMatch(/^solid Box_1$/m)
    expect(text.match(/facet normal/g)).toHaveLength(12)
    expect(text).toMatch(/endsolid Box_1\n$/)
  })

  it('keeps solid names unique when parts share a name', () => {
    const text = solidsToStl([part('box', { id: 'a', name: 'Wheel' }), part('box', { id: 'b', name: 'Wheel' })])
    expect(text.match(/^solid \S+$/gm)).toEqual(['solid Wheel', 'solid Wheel_b'])
  })
})
