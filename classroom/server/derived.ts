/**
 * Derived geometry, computed once per result on the server.
 *
 * The browser can colour and slice a field it already holds, but tracing flow
 * through an unstructured mesh is a different job: it needs a cell locator and
 * an integrator, and the cost grows with the mesh, not with the picture. Doing
 * it in the viewer means every student pays it again on their own laptop, and
 * a 3D case never fits that budget at all.
 *
 * OpenFOAM already ships the right tool — the `streamlines` function object
 * integrates on the cells it solved on — so the pipeline runs it once after a
 * successful solve and stores the tracks beside the fields. Students download
 * polylines, which stay small however large the mesh gets.
 *
 * The tracks are written into VTK/derived/ so they travel through the existing
 * result manifest and file route; the viewer asks for one time step at a time.
 */
import { parseLegacyVtk, type ParsedVtkDataset } from '../../renderer/lib/vtk/legacyVtkParser.js'
import type { TrackGeometry } from '../../renderer/lib/vtk/tracks.js'

export { tracksRelPath, tracksTime, tracksByTime, type TrackGeometry } from '../../renderer/lib/vtk/tracks.js'

interface SeedOptions {
  /** How many tracks to start. */
  nPoints: number
  /** 'forward' follows the flow; closed cases want 'both'. */
  direction?: 'forward' | 'backward' | 'both'
  /** Integration steps per track: the cap on how far a track may run. */
  lifeTime?: number
  /** Integration sub-steps per cell crossing. Higher is smoother and longer. */
  nSubCycle?: number
}

/**
 * Where a tutorial starts its streamlines.
 *
 * A line drawn across the inlet is the clearest picture of a 2D case: evenly
 * spaced seeds give evenly spaced tracks. It stops working in 3D, where an
 * inlet is a face and a line through it samples one plane of it, so a 3D case
 * seeds from the inlet patch instead and takes the spread that gives.
 */
export type StreamlineSeed =
  | (SeedOptions & { from?: 'line'; start: [number, number, number]; end: [number, number, number] })
  | (SeedOptions & { from: 'patch'; patch: string })

/** A track longer than this is thinned; the shape survives, the point count does not. */
const MAX_POINTS_PER_TRACK = 160
/** Significant digits kept in the stored JSON. Six is below single-precision noise. */
const COORD_DIGITS = 6
const SPEED_DIGITS = 4

const DEFAULTS = { direction: 'forward' as const, lifeTime: 400, nSubCycle: 2 }

function round(value: number, digits: number): number {
  return Number.isFinite(value) ? Number(value.toPrecision(digits)) : 0
}

function vector(point: readonly number[]): string {
  return `(${point.map(value => round(value, COORD_DIGITS)).join(' ')})`
}

/**
 * The `postProcess -func` spec for one seed line.
 *
 * Built here rather than written into the case: a function object in the
 * student's controlDict would show up in their editor and break with it.
 */
export function streamlineSpec(seed: StreamlineSeed, field = 'U'): string {
  const direction = seed.direction ?? DEFAULTS.direction
  const lifeTime = Math.max(1, Math.round(seed.lifeTime ?? DEFAULTS.lifeTime))
  const nSubCycle = Math.max(1, Math.round(seed.nSubCycle ?? DEFAULTS.nSubCycle))
  const nPoints = Math.max(2, Math.round(seed.nPoints))
  const tail = `nPoints=${nPoints},fields=(${field}),direction=${direction},`
    + `lifeTime=${lifeTime},nSubCycle=${nSubCycle})`
  return seed.from === 'patch'
    ? `streamlinesPatch(patch=${seed.patch},${tail}`
    : `streamlinesLine(start=${vector(seed.start)},end=${vector(seed.end)},${tail}`
}

/** Every `step`-th index of `count`, always keeping the first and the last. */
function thinnedIndices(count: number, max: number): number[] {
  if (count <= max) return Array.from({ length: count }, (_, i) => i)
  const step = (count - 1) / (max - 1)
  const picked: number[] = []
  for (let i = 0; i < max; i++) {
    const index = Math.round(i * step)
    if (picked[picked.length - 1] !== index) picked.push(index)
  }
  return picked
}

/**
 * Turns one `tracks.vtk` into the compact form the viewer draws.
 *
 * The function object samples at every integration sub-step, which is far finer
 * than a screen needs, and a particle that stalls in a corner writes the same
 * point many times over. Both are dropped here, on the server, once.
 */
export function compactTracks(dataset: ParsedVtkDataset, velocityField = 'U'): TrackGeometry {
  const tracks: TrackGeometry = { points: [], lines: [], speed: [] }
  const source = dataset.points
  const velocity = dataset.pointData[velocityField]
  const cells = dataset.lines
  if (!cells || source.length === 0) return tracks

  const speedAt = (index: number): number => {
    if (!velocity || velocity.numComponents < 3) return 0
    const base = index * velocity.numComponents
    const x = velocity.data[base] ?? 0
    const y = velocity.data[base + 1] ?? 0
    const z = velocity.data[base + 2] ?? 0
    return Math.sqrt(x * x + y * y + z * z)
  }

  for (let cursor = 0; cursor < cells.length;) {
    const length = cells[cursor++] ?? 0
    const ids = cells.subarray(cursor, cursor + length)
    cursor += length
    if (length < 2) continue

    // Drop points the particle did not move from before deciding how to thin.
    const moved: number[] = []
    for (const id of ids) {
      const previous = moved[moved.length - 1]
      if (previous !== undefined) {
        const dx = (source[id * 3] ?? 0) - (source[previous * 3] ?? 0)
        const dy = (source[id * 3 + 1] ?? 0) - (source[previous * 3 + 1] ?? 0)
        const dz = (source[id * 3 + 2] ?? 0) - (source[previous * 3 + 2] ?? 0)
        if (dx * dx + dy * dy + dz * dz === 0) continue
      }
      moved.push(id)
    }
    if (moved.length < 2) continue

    const keep = thinnedIndices(moved.length, MAX_POINTS_PER_TRACK)
    tracks.lines.push(keep.length)
    for (const index of keep) {
      const id = moved[index]!
      tracks.lines.push(tracks.points.length / 3)
      tracks.points.push(
        round(source[id * 3] ?? 0, COORD_DIGITS),
        round(source[id * 3 + 1] ?? 0, COORD_DIGITS),
        round(source[id * 3 + 2] ?? 0, COORD_DIGITS),
      )
      tracks.speed.push(round(speedAt(id), SPEED_DIGITS))
    }
  }
  return tracks
}

/** Reads one `tracks.vtk` and returns the stored JSON bytes. */
export function tracksJson(vtkText: string, velocityField = 'U'): string {
  return JSON.stringify(compactTracks(parseLegacyVtk(vtkText), velocityField))
}
