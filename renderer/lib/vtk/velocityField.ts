/**
 * A velocity field that can be sampled anywhere inside an unstructured mesh.
 *
 * Tet decomposition + uniform-grid locator + barycentric interpolation, shared
 * by streamline tracing and the particle animation so a time step is indexed
 * once and reused by every overlay that needs it.
 *
 * Pure TypeScript, no vtk.js imports.
 */
import type { VtkCells, VtkDataArray } from './legacyVtkParser'
import { tetrahedralize } from './tetrahedralize'
import { TetLocator } from './tetLocator'

export type Vec3 = [number, number, number]

/** Deterministic PRNG (mulberry32) so a seeded animation replays identically. */
export function makeRandom(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export class VelocityField {
  readonly locator: TetLocator
  readonly tets: Uint32Array
  readonly maxSpeed: number
  readonly bounds: { min: Vec3; max: Vec3 }
  private readonly velocity: VtkDataArray['data']
  private readonly weights = new Float64Array(4)
  private readonly random: () => number

  constructor(
    readonly points: Float32Array,
    cells: VtkCells,
    velocity: VtkDataArray,
    options: { tets?: Uint32Array; seed?: number } = {},
  ) {
    this.tets = options.tets ?? tetrahedralize(cells).tets
    this.locator = new TetLocator(points, this.tets)
    this.velocity = velocity.data
    this.random = makeRandom(options.seed ?? 0x5eed)

    let maxSpeed = 0
    const U = velocity.data
    for (let i = 0; i < velocity.numTuples; i++) {
      const m = Math.hypot(U[i * 3]!, U[i * 3 + 1]!, U[i * 3 + 2]!)
      if (m > maxSpeed) maxSpeed = m
    }
    this.maxSpeed = maxSpeed

    const min: Vec3 = [Infinity, Infinity, Infinity]
    const max: Vec3 = [-Infinity, -Infinity, -Infinity]
    for (let i = 0; i < points.length; i += 3) {
      for (let a = 0; a < 3; a++) {
        const v = points[i + a]!
        if (v < min[a]!) min[a] = v
        if (v > max[a]!) max[a] = v
      }
    }
    this.bounds = { min, max }
  }

  get diagonal(): number {
    return this.locator.diagonal
  }

  /** Speed below which a point counts as stagnant (1e-4 of the field's peak). */
  get minSpeed(): number {
    return Math.max(this.maxSpeed * 1e-4, 1e-12)
  }

  /** Writes the interpolated velocity at (x, y, z) into `out`; false when outside. */
  sample(x: number, y: number, z: number, out: Vec3): boolean {
    const w = this.weights
    const tet = this.locator.locate(x, y, z, w)
    if (tet < 0) return false
    let vx = 0
    let vy = 0
    let vz = 0
    for (let k = 0; k < 4; k++) {
      const p = this.locator.tetPoint(tet, k) * 3
      vx += w[k]! * this.velocity[p]!
      vy += w[k]! * this.velocity[p + 1]!
      vz += w[k]! * this.velocity[p + 2]!
    }
    out[0] = vx
    out[1] = vy
    out[2] = vz
    return true
  }

  /**
   * A uniformly random point inside the mesh: a random tet, then a random
   * barycentric position within it. Tet-uniform rather than volume-uniform,
   * which seeds a little more densely where the mesh is refined — where the
   * interesting flow usually is. Callers that must be reproducible pass their
   * own generator rather than sharing the field's.
   */
  randomPoint(out: Vec3, random: () => number = this.random): void {
    const numTets = this.tets.length / 4
    const t = Math.min(numTets - 1, Math.floor(random() * numTets))
    // Three sorted uniforms give barycentric coordinates over the simplex.
    let a = random()
    let b = random()
    let c = random()
    if (a > b) [a, b] = [b, a]
    if (b > c) [b, c] = [c, b]
    if (a > b) [a, b] = [b, a]
    const w = [a, b - a, c - b, 1 - c]
    out[0] = 0
    out[1] = 0
    out[2] = 0
    for (let k = 0; k < 4; k++) {
      const p = this.tets[t * 4 + k]! * 3
      out[0] += w[k]! * this.points[p]!
      out[1] += w[k]! * this.points[p + 1]!
      out[2] += w[k]! * this.points[p + 2]!
    }
  }
}
