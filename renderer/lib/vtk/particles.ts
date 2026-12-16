/**
 * Massless particles carried by a velocity field, drawn as short trails.
 *
 * A still picture of a flow field hides which way it is going; a drifting
 * swarm shows direction, speed and recirculation at a glance, without the
 * student having to read arrows. Particles are advected through the velocity
 * field of the time step currently on screen, and reseeded when they leave the
 * mesh, stall, or grow old — so the picture keeps renewing instead of draining
 * into the outlet and emptying.
 *
 * Pure TypeScript, no vtk.js imports.
 */
import { makeRandom, type VelocityField, type Vec3 } from './velocityField'

export interface SwarmOptions {
  /** points kept per trail, including the head (default 8) */
  tail?: number
  /** advance() calls a particle lives before it is reseeded (default 600) */
  life?: number
  /** PRNG seed, so an animation replays identically (default 1) */
  seed?: number
}

export interface SwarmGeometry {
  points: Float32Array
  /** vtk cell-array layout, one polyline per trail */
  lines: Uint32Array
  /** |U| at every point */
  scalars: Float32Array
}

export class ParticleSwarm {
  readonly positions: Float32Array
  private readonly tailLength: number
  private readonly lifeSpan: number
  private readonly random: () => number
  private readonly age: Int32Array
  private readonly life: Int32Array
  /** ring buffer per particle: oldest sample is at (head - count + tail) % tail */
  private readonly trail: Float32Array
  private readonly trailSpeed: Float32Array
  private readonly trailCount: Int32Array
  private readonly trailHead: Int32Array
  private readonly k1: Vec3 = [0, 0, 0]
  private readonly k2: Vec3 = [0, 0, 0]
  private readonly spawn: Vec3 = [0, 0, 0]

  constructor(readonly count: number, options: SwarmOptions = {}) {
    this.tailLength = Math.max(2, options.tail ?? 8)
    this.lifeSpan = Math.max(1, options.life ?? 600)
    this.random = makeRandom(options.seed ?? 1)
    this.positions = new Float32Array(count * 3)
    this.age = new Int32Array(count)
    this.life = new Int32Array(count)
    this.trail = new Float32Array(count * this.tailLength * 3)
    this.trailSpeed = new Float32Array(count * this.tailLength)
    this.trailCount = new Int32Array(count)
    this.trailHead = new Int32Array(count)
  }

  /** Scatters every particle through the mesh, with staggered ages. */
  reset(field: VelocityField): void {
    for (let i = 0; i < this.count; i++) this.respawn(i, field, true)
  }

  private respawn(index: number, field: VelocityField, stagger = false): void {
    field.randomPoint(this.spawn, this.random)
    for (let a = 0; a < 3; a++) this.positions[index * 3 + a] = this.spawn[a]!
    this.life[index] = Math.round(this.lifeSpan * (0.5 + this.random()))
    // On the first fill, spread the ages so the swarm does not renew in one
    // visible pulse every `life` frames.
    this.age[index] = stagger ? Math.floor(this.random() * this.life[index]!) : 0
    this.trailCount[index] = 0
    this.trailHead[index] = 0
  }

  private pushTrail(index: number, x: number, y: number, z: number, speed: number): void {
    const head = this.trailHead[index]!
    const slot = (index * this.tailLength + head) * 3
    this.trail[slot] = x
    this.trail[slot + 1] = y
    this.trail[slot + 2] = z
    this.trailSpeed[index * this.tailLength + head] = speed
    this.trailHead[index] = (head + 1) % this.tailLength
    this.trailCount[index] = Math.min(this.tailLength, this.trailCount[index]! + 1)
  }

  /** One midpoint-method step of length `dt` (in the field's own time units). */
  advance(field: VelocityField, dt: number): void {
    const minSpeed = field.minSpeed
    for (let i = 0; i < this.count; i++) {
      const p = i * 3
      const x = this.positions[p]!
      const y = this.positions[p + 1]!
      const z = this.positions[p + 2]!
      if (++this.age[i]! > this.life[i]!) {
        this.respawn(i, field)
        continue
      }
      if (!field.sample(x, y, z, this.k1)) {
        this.respawn(i, field)
        continue
      }
      const speed = Math.hypot(this.k1[0], this.k1[1], this.k1[2])
      if (speed < minSpeed) {
        this.respawn(i, field)
        continue
      }
      // Midpoint velocity where the mesh allows it; plain Euler at the edge.
      let vx = this.k1[0]
      let vy = this.k1[1]
      let vz = this.k1[2]
      if (field.sample(x + 0.5 * dt * vx, y + 0.5 * dt * vy, z + 0.5 * dt * vz, this.k2)) {
        vx = this.k2[0]
        vy = this.k2[1]
        vz = this.k2[2]
      }
      const nx = x + dt * vx
      const ny = y + dt * vy
      const nz = z + dt * vz
      if (!field.sample(nx, ny, nz, this.k2)) {
        this.respawn(i, field)
        continue
      }
      this.positions[p] = nx
      this.positions[p + 1] = ny
      this.positions[p + 2] = nz
      this.pushTrail(i, nx, ny, nz, Math.hypot(this.k2[0], this.k2[1], this.k2[2]))
    }
  }

  /**
   * The trails as polylines. `flattenZ` pins every point to one plane, which
   * is how a 2D case is drawn: its mesh is a slab one cell thick, so the
   * trails belong on its front face rather than inside it.
   */
  geometry(flattenZ?: number): SwarmGeometry {
    const points: number[] = []
    const scalars: number[] = []
    const lines: number[] = []
    for (let i = 0; i < this.count; i++) {
      const n = this.trailCount[i]!
      if (n < 2) continue
      const base = points.length / 3
      lines.push(n)
      const start = (this.trailHead[i]! - n + this.tailLength) % this.tailLength
      for (let s = 0; s < n; s++) {
        const slot = (i * this.tailLength + ((start + s) % this.tailLength)) * 3
        points.push(this.trail[slot]!, this.trail[slot + 1]!, flattenZ ?? this.trail[slot + 2]!)
        scalars.push(this.trailSpeed[i * this.tailLength + ((start + s) % this.tailLength)]!)
        lines.push(base + s)
      }
    }
    return {
      points: Float32Array.from(points),
      lines: Uint32Array.from(lines),
      scalars: Float32Array.from(scalars),
    }
  }
}
