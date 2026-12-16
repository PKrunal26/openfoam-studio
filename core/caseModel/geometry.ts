/**
 * Geometry Studio operations on the Case Model. Pure functions: each returns a
 * new model and never mutates its input. Coordinates: metres, flow along +x,
 * z up, ground at z = 0.
 */
import type { CaseModel, GeometryPart } from './caseModel.js'

export type Vec3 = [number, number, number]
export type PartKind = 'box' | 'cylinder' | 'sphere'
export interface Bounds { min: Vec3; max: Vec3 }
export interface WindTunnel extends Bounds {
  /** Largest extent of the solid parts (or the reference length when empty). */
  length: number
}

const KIND_LABEL: Record<GeometryPart['kind'], string> = { box: 'Box', cylinder: 'Cylinder', sphere: 'Sphere', wedge: 'Wedge', stl: 'Shape' }

/** Wind-tunnel margins, in multiples of the body length. */
export const TUNNEL_MARGINS = { upstream: 3, downstream: 8, side: 3, above: 3 } as const

function newId(): string {
  return globalThis.crypto.randomUUID().slice(0, 8)
}

function nextName(parts: GeometryPart[], kind: GeometryPart['kind']): string {
  const label = KIND_LABEL[kind]
  const used = parts
    .map((p) => new RegExp(`^${label} (\\d+)$`).exec(p.name)?.[1])
    .filter((n): n is string => !!n)
    .map(Number)
  return `${label} ${used.length ? Math.max(...used) + 1 : 1}`
}

export function addPart(model: CaseModel, kind: PartKind): { model: CaseModel; part: GeometryPart } {
  const L = model.flow.referenceLength > 0 ? model.flow.referenceLength : 1
  const part: GeometryPart = {
    id: newId(),
    kind,
    name: nextName(model.geometry.parts, kind),
    position: [0, 0, L / 2],
    size: [L, L, L],
    hole: false,
  }
  const next = structuredClone(model)
  next.geometry.parts.push(part)
  return { model: next, part: structuredClone(part) }
}

export function updatePart(model: CaseModel, id: string, patch: Partial<Omit<GeometryPart, 'id'>>): CaseModel {
  const index = model.geometry.parts.findIndex((p) => p.id === id)
  if (index < 0) throw new Error(`No part with id ${id}`)
  const next = structuredClone(model)
  next.geometry.parts[index] = { ...model.geometry.parts[index]!, ...structuredClone(patch), id }
  return next
}

export function removePart(model: CaseModel, id: string): CaseModel {
  const next = structuredClone(model)
  next.geometry.parts = next.geometry.parts.filter((p) => p.id !== id)
  return next
}

/** v rotated by Euler angles in three.js 'XYZ' order: R = Rx · Ry · Rz. */
export function rotate(v: Vec3, degrees: Vec3): Vec3 {
  const a = (degrees[0] * Math.PI) / 180
  const b = (degrees[1] * Math.PI) / 180
  const c = (degrees[2] * Math.PI) / 180
  let [x, y, z] = v
  // Rz
  ;[x, y] = [x * Math.cos(c) - y * Math.sin(c), x * Math.sin(c) + y * Math.cos(c)]
  // Ry
  ;[x, z] = [x * Math.cos(b) + z * Math.sin(b), -x * Math.sin(b) + z * Math.cos(b)]
  // Rx
  ;[y, z] = [y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)]
  return [x, y, z]
}

/** Axis-aligned box holding the part's own bounding box, after rotation. */
export function partBounds(part: GeometryPart): Bounds {
  const half = part.size.map((s) => s / 2) as Vec3
  const min: Vec3 = [Infinity, Infinity, Infinity]
  const max: Vec3 = [-Infinity, -Infinity, -Infinity]
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    const corner = rotate([sx * half[0], sy * half[1], sz * half[2]], part.rotation ?? [0, 0, 0])
    for (let i = 0; i < 3; i++) {
      const v = part.position[i]! + corner[i]!
      min[i] = Math.min(min[i]!, v)
      max[i] = Math.max(max[i]!, v)
    }
  }
  return { min, max }
}

/** Bounds of every solid part; holes only remove material. Null when there is none. */
export function partsBounds(parts: GeometryPart[]): Bounds | null {
  const solids = parts.filter((p) => !p.hole)
  if (!solids.length) return null
  return solids.map(partBounds).reduce((acc, b) => ({
    min: acc.min.map((v, i) => Math.min(v, b.min[i]!)) as Vec3,
    max: acc.max.map((v, i) => Math.max(v, b.max[i]!)) as Vec3,
  }))
}

/** The flow domain around the parts: flow enters at min x and leaves at max x. */
export function windTunnel(model: CaseModel): WindTunnel {
  const L0 = model.flow.referenceLength > 0 ? model.flow.referenceLength : 1
  const body = partsBounds(model.geometry.parts) ?? { min: [-L0 / 2, -L0 / 2, 0] as Vec3, max: [L0 / 2, L0 / 2, L0] as Vec3 }
  const length = Math.max(...body.max.map((v, i) => v - body.min[i]!))
  const m = TUNNEL_MARGINS
  return {
    length,
    min: [body.min[0] - m.upstream * length, body.min[1] - m.side * length, Math.min(0, body.min[2])],
    max: [body.max[0] + m.downstream * length, body.max[1] + m.side * length, body.max[2] + m.above * length],
  }
}
