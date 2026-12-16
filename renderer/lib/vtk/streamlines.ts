// Streamline tracing through the velocity field of an unstructured grid:
// tet decomposition + uniform-grid point locator + barycentric interpolation
// + RK4 integration. Pure TypeScript, no vtk.js imports.

import type { VtkCells, VtkDataArray } from './legacyVtkParser'
import { VelocityField, type Vec3 } from './velocityField'

export interface StreamlineOptions {
  /** integration step; defaults to bboxDiagonal / 500 */
  stepSize?: number
  /** max RK4 steps per direction (default 1000) */
  maxSteps?: number
  /** integrate upstream as well (default true) */
  bothDirections?: boolean
}

export interface StreamlineResult {
  points: Float32Array
  /** vtk cell-array layout, one entry per polyline [n, ids...] */
  lines: Uint32Array
  /** |U| at every output point (for coloring) */
  scalars: Float32Array
}

/** n seed points evenly spaced on the segment p0→p1 (midpoint when n = 1). */
export function makeLineSeeds(p0: Vec3, p1: Vec3, n: number): Float32Array {
  const out = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? 0.5 : i / (n - 1)
    out[i * 3] = p0[0] + t * (p1[0] - p0[0])
    out[i * 3 + 1] = p0[1] + t * (p1[1] - p0[1])
    out[i * 3 + 2] = p0[2] + t * (p1[2] - p0[2])
  }
  return out
}

/**
 * RK4 integration from one seed in one direction, arc-length parametrised so
 * the step stays the same length wherever the flow is fast or slow. Returns a
 * flat [x, y, z, speed] list; stops at the mesh boundary, at stagnation, after
 * `maxSteps`, or where `blocked` says the line has run into another one.
 */
function integrateLine(
  field: VelocityField,
  seed: Vec3,
  dir: 1 | -1,
  h: number,
  maxSteps: number,
  blocked?: (x: number, y: number, z: number) => boolean,
): number[] {
  const line: number[] = []
  const k1: Vec3 = [0, 0, 0]
  const k2: Vec3 = [0, 0, 0]
  const k3: Vec3 = [0, 0, 0]
  const k4: Vec3 = [0, 0, 0]
  const minSpeed = field.minSpeed
  let [x, y, z] = seed
  for (let step = 0; step < maxSteps; step++) {
    if (!field.sample(x, y, z, k1)) break
    const speed = Math.hypot(k1[0], k1[1], k1[2])
    if (speed < minSpeed) break
    const s = (dir * h) / speed
    if (!field.sample(x + 0.5 * s * k1[0], y + 0.5 * s * k1[1], z + 0.5 * s * k1[2], k2)) break
    if (!field.sample(x + 0.5 * s * k2[0], y + 0.5 * s * k2[1], z + 0.5 * s * k2[2], k3)) break
    if (!field.sample(x + s * k3[0], y + s * k3[1], z + s * k3[2], k4)) break
    x += (s / 6) * (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0])
    y += (s / 6) * (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1])
    z += (s / 6) * (k1[2] + 2 * k2[2] + 2 * k3[2] + k4[2])
    if (blocked?.(x, y, z)) break
    if (!field.sample(x, y, z, k1)) break
    line.push(x, y, z, Math.hypot(k1[0], k1[1], k1[2]))
  }
  return line
}

/** Collects [x, y, z, speed] runs into the vtk polyline layout. */
class LineBuilder {
  readonly points: number[] = []
  readonly scalars: number[] = []
  readonly lines: number[] = []

  add(samples: number[]): boolean {
    const n = samples.length / 4
    if (n < 2) return false
    const base = this.points.length / 3
    this.lines.push(n)
    for (let i = 0; i < n; i++) {
      this.points.push(samples[i * 4]!, samples[i * 4 + 1]!, samples[i * 4 + 2]!)
      this.scalars.push(samples[i * 4 + 3]!)
      this.lines.push(base + i)
    }
    return true
  }

  result(): StreamlineResult {
    return {
      points: Float32Array.from(this.points),
      lines: Uint32Array.from(this.lines),
      scalars: Float32Array.from(this.scalars),
    }
  }
}

/** Upstream half reversed, then the seed, then the downstream half. */
function joinHalves(seed: Vec3, seedSpeed: number, forward: number[], backward: number[]): number[] {
  const combined: number[] = []
  for (let i = backward.length - 4; i >= 0; i -= 4) {
    combined.push(backward[i]!, backward[i + 1]!, backward[i + 2]!, backward[i + 3]!)
  }
  combined.push(seed[0], seed[1], seed[2], seedSpeed)
  for (let i = 0; i < forward.length; i += 4) {
    combined.push(forward[i]!, forward[i + 1]!, forward[i + 2]!, forward[i + 3]!)
  }
  return combined
}

export function traceStreamlines(
  points: Float32Array,
  cells: VtkCells,
  velocity: VtkDataArray,
  seeds: Float32Array,
  options: StreamlineOptions,
  precomputedTets?: Uint32Array,
): StreamlineResult {
  const field = new VelocityField(points, cells, velocity, { tets: precomputedTets })
  const h = options.stepSize ?? field.diagonal / 500
  const maxSteps = options.maxSteps ?? 1000
  const both = options.bothDirections ?? true
  const builder = new LineBuilder()
  const v: Vec3 = [0, 0, 0]

  for (let s = 0; s < seeds.length / 3; s++) {
    const seed: Vec3 = [seeds[s * 3]!, seeds[s * 3 + 1]!, seeds[s * 3 + 2]!]
    if (!field.sample(seed[0], seed[1], seed[2], v)) continue
    const forward = integrateLine(field, seed, 1, h, maxSteps)
    const backward = both ? integrateLine(field, seed, -1, h, maxSteps) : []
    builder.add(joinHalves(seed, Math.hypot(v[0], v[1], v[2]), forward, backward))
  }
  return builder.result()
}

// ── Evenly spaced placement ──────────────────────────────────────────────────

export interface PlacementOptions {
  /** target distance between neighbouring lines, in world units */
  separation: number
  /** a line stops this close to another, as a fraction of `separation` (default 0.5) */
  testRatio?: number
  stepSize?: number
  maxSteps?: number
  /** cap on the number of lines, so a fine mesh cannot lock up the browser */
  maxLines?: number
}

/** Uniform-grid set of sample points with a "is anything within r of here" query. */
class SampleGrid {
  private readonly cells = new Map<number, number[]>()
  private readonly res: number

  constructor(private readonly min: Vec3, max: Vec3, private readonly cell: number) {
    this.res = Math.max(1, Math.ceil(Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / cell) + 1)
  }

  private key(i: number, j: number, k: number): number {
    return (i * this.res + j) * this.res + k
  }

  private index(x: number, y: number, z: number): Vec3 {
    return [
      Math.floor((x - this.min[0]) / this.cell),
      Math.floor((y - this.min[1]) / this.cell),
      Math.floor((z - this.min[2]) / this.cell),
    ]
  }

  add(x: number, y: number, z: number): void {
    const [i, j, k] = this.index(x, y, z)
    const key = this.key(i, j, k)
    const bucket = this.cells.get(key)
    if (bucket) bucket.push(x, y, z)
    else this.cells.set(key, [x, y, z])
  }

  /** True when a registered sample lies within `radius` (radius ≤ cell size). */
  near(x: number, y: number, z: number, radius: number): boolean {
    const [i, j, k] = this.index(x, y, z)
    const r2 = radius * radius
    for (let di = -1; di <= 1; di++)
      for (let dj = -1; dj <= 1; dj++)
        for (let dk = -1; dk <= 1; dk++) {
          const bucket = this.cells.get(this.key(i + di, j + dj, k + dk))
          if (!bucket) continue
          for (let p = 0; p < bucket.length; p += 3) {
            const dx = bucket[p]! - x
            const dy = bucket[p + 1]! - y
            const dz = bucket[p + 2]! - z
            if (dx * dx + dy * dy + dz * dz < r2) return true
          }
        }
    return false
  }
}

/** Lattice of candidate seeds at `spacing`, one per axis span (midpoint if thin). */
function seedLattice(min: Vec3, max: Vec3, spacing: number): Vec3[] {
  const counts: number[] = []
  for (let a = 0; a < 3; a++) counts.push(Math.max(1, Math.round((max[a]! - min[a]!) / spacing)))
  const axis = (a: number, index: number): number => {
    const n = counts[a]!
    const span = max[a]! - min[a]!
    return n === 1 ? min[a]! + span / 2 : min[a]! + ((index + 0.5) / n) * span
  }
  const out: Vec3[] = []
  for (let i = 0; i < counts[0]!; i++)
    for (let j = 0; j < counts[1]!; j++)
      for (let k = 0; k < counts[2]!; k++) out.push([axis(0, i), axis(1, j), axis(2, k)])
  return out
}

/**
 * Streamlines spread evenly over the domain, in the spirit of Jobard &
 * Lefebvre: candidate seeds come from a lattice, a seed is dropped when an
 * existing line already passes within `separation`, and a line stops when it
 * runs into one that is already drawn. The result reads as a hand-placed
 * figure rather than a tangle of lines bunched where the seeds happened to be.
 */
export function evenlySpacedStreamlines(field: VelocityField, options: PlacementOptions): StreamlineResult {
  const { separation } = options
  const test = separation * (options.testRatio ?? 0.5)
  const h = options.stepSize ?? Math.min(field.diagonal / 500, separation / 4)
  // Enough steps to cross the domain twice, however fine the step is.
  const maxSteps = options.maxSteps ?? Math.min(20000, Math.ceil((2 * field.diagonal) / h))
  const maxLines = options.maxLines ?? 400
  const builder = new LineBuilder()
  const placed = new SampleGrid(field.bounds.min, field.bounds.max, separation)
  const v: Vec3 = [0, 0, 0]
  let count = 0

  for (const seed of seedLattice(field.bounds.min, field.bounds.max, separation)) {
    if (count >= maxLines) break
    if (!field.sample(seed[0], seed[1], seed[2], v)) continue
    const seedSpeed = Math.hypot(v[0], v[1], v[2])
    if (seedSpeed < field.minSpeed) continue
    if (placed.near(seed[0], seed[1], seed[2], separation)) continue

    // The line's own trail, registered well behind the tip so a line is not
    // stopped by the ground it has just covered — only by closing a loop. The
    // lag is a distance, not a step count: at a fine step size a fixed number
    // of steps would sit inside the test radius and cut every line short.
    const trail = new SampleGrid(field.bounds.min, field.bounds.max, separation)
    const lag = Math.max(2, Math.ceil((2 * test) / h))
    const delay: number[] = []
    const blocked = (x: number, y: number, z: number): boolean => {
      if (placed.near(x, y, z, test) || trail.near(x, y, z, test)) return true
      delay.push(x, y, z)
      if (delay.length > 3 * lag) trail.add(delay.shift()!, delay.shift()!, delay.shift()!)
      return false
    }

    const forward = integrateLine(field, seed, 1, h, maxSteps, blocked)
    delay.length = 0
    const backward = integrateLine(field, seed, -1, h, maxSteps, blocked)
    const line = joinHalves(seed, seedSpeed, forward, backward)
    if (line.length / 4 < 3) continue
    if (!builder.add(line)) continue
    count++
    for (let i = 0; i < line.length; i += 4) placed.add(line[i]!, line[i + 1]!, line[i + 2]!)
  }
  return builder.result()
}
