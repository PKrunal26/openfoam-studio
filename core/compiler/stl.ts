/**
 * Solid parts of the Case Model as triangle surfaces for snappyHexMesh.
 * Unit shapes match the Shape builder: box 1×1×1, cylinder radius 0.5 and
 * height 1 along z, sphere radius 0.5; each is scaled by `size`, turned
 * (three.js 'XYZ') and moved to `position`. Triangles wind counter-clockwise
 * seen from outside, so normals point into the fluid.
 */
import type { GeometryPart } from '../caseModel/caseModel.js'
import { rotate, type Vec3 } from '../caseModel/geometry.js'

export type Triangle = [Vec3, Vec3, Vec3]

const SEGMENTS = 48
const RINGS = 24

function unitBox(): Triangle[] {
  const c = (x: number, y: number, z: number): Vec3 => [x - 0.5, y - 0.5, z - 0.5]
  const quads: Vec3[][] = [
    [c(0, 0, 0), c(0, 1, 0), c(1, 1, 0), c(1, 0, 0)], // -z
    [c(0, 0, 1), c(1, 0, 1), c(1, 1, 1), c(0, 1, 1)], // +z
    [c(0, 0, 0), c(1, 0, 0), c(1, 0, 1), c(0, 0, 1)], // -y
    [c(0, 1, 0), c(0, 1, 1), c(1, 1, 1), c(1, 1, 0)], // +y
    [c(0, 0, 0), c(0, 0, 1), c(0, 1, 1), c(0, 1, 0)], // -x
    [c(1, 0, 0), c(1, 1, 0), c(1, 1, 1), c(1, 0, 1)], // +x
  ]
  return quads.flatMap(([a, b, d, e]) => [[a!, b!, d!], [a!, d!, e!]] as Triangle[])
}

function unitCylinder(): Triangle[] {
  const tris: Triangle[] = []
  const ring = (z: number) => Array.from({ length: SEGMENTS }, (_, i): Vec3 => {
    const t = (2 * Math.PI * i) / SEGMENTS
    return [0.5 * Math.cos(t), 0.5 * Math.sin(t), z]
  })
  const lo = ring(-0.5); const hi = ring(0.5)
  const bottom: Vec3 = [0, 0, -0.5]; const top: Vec3 = [0, 0, 0.5]
  for (let i = 0; i < SEGMENTS; i++) {
    const j = (i + 1) % SEGMENTS
    tris.push([lo[i]!, lo[j]!, hi[j]!], [lo[i]!, hi[j]!, hi[i]!])
    tris.push([bottom, lo[j]!, lo[i]!], [top, hi[i]!, hi[j]!])
  }
  return tris
}

function unitSphere(): Triangle[] {
  const point = (ring: number, seg: number): Vec3 => {
    const phi = (Math.PI * ring) / RINGS
    const theta = (2 * Math.PI * seg) / SEGMENTS
    return [0.5 * Math.sin(phi) * Math.cos(theta), 0.5 * Math.sin(phi) * Math.sin(theta), 0.5 * Math.cos(phi)]
  }
  const tris: Triangle[] = []
  for (let r = 0; r < RINGS; r++) for (let s = 0; s < SEGMENTS; s++) {
    const a = point(r, s); const b = point(r + 1, s); const c = point(r + 1, s + 1); const d = point(r, s + 1)
    if (r > 0) tris.push([a, b, d])
    if (r < RINGS - 1) tris.push([b, c, d])
  }
  return tris
}

const UNIT: Record<'box' | 'cylinder' | 'sphere', () => Triangle[]> = { box: unitBox, cylinder: unitCylinder, sphere: unitSphere }

/** The part's surface in world coordinates. Kinds without a built-in shape give none. */
export function partTriangles(part: GeometryPart): Triangle[] {
  const make = UNIT[part.kind as keyof typeof UNIT]
  if (!make) return []
  const turn = part.rotation ?? [0, 0, 0]
  const place = (v: Vec3): Vec3 => {
    const r = rotate([v[0] * part.size[0], v[1] * part.size[1], v[2] * part.size[2]], turn)
    return [r[0] + part.position[0], r[1] + part.position[1], r[2] + part.position[2]]
  }
  return make().map((t) => t.map(place) as Triangle)
}

/** Volume enclosed by a closed surface; positive when normals point outward. */
export function signedVolume(tris: Triangle[]): number {
  let v = 0
  for (const [a, b, c] of tris) {
    v += a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])
  }
  return v / 6
}

function normal([a, b, c]: Triangle): Vec3 {
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
  const w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]
  const n: Vec3 = [u[1]! * w[2]! - u[2]! * w[1]!, u[2]! * w[0]! - u[0]! * w[2]!, u[0]! * w[1]! - u[1]! * w[0]!]
  const len = Math.hypot(...n) || 1
  return n.map((x) => x / len) as Vec3
}

const fmt = (v: Vec3) => v.map((x) => x.toExponential(6)).join(' ')

const clean = (text: string) => text.trim().replace(/[^A-Za-z0-9_]+/g, '_').replace(/^_+|_+$/g, '') || 'part'

/** ASCII STL with one solid per solid part (holes are not cut yet and are skipped). */
export function solidsToStl(parts: GeometryPart[]): string {
  let out = ''
  const used = new Set<string>()
  for (const part of parts) {
    if (part.hole) continue
    const tris = partTriangles(part)
    if (!tris.length) continue
    // snappyHexMesh names the patch body_<solid>, so use the part's own name.
    let name = clean(part.name)
    if (used.has(name)) name = `${name}_${clean(part.id)}`
    used.add(name)
    out += `solid ${name}\n`
    for (const t of tris) {
      out += ` facet normal ${fmt(normal(t))}\n  outer loop\n   vertex ${fmt(t[0])}\n   vertex ${fmt(t[1])}\n   vertex ${fmt(t[2])}\n  endloop\n endfacet\n`
    }
    out += `endsolid ${name}\n`
  }
  return out
}
