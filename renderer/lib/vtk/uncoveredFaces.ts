// External faces of a mesh that no written patch file covers. foamToVTK does
// not write `empty` patches, so for a 2D case these are the front and back
// planes: the only faces that show the cells. Pure TypeScript, no vtk.js.

export interface FaceSet {
  /** xyz interleaved */
  points: ArrayLike<number>
  /** vtk cell-array layout [n, id0..idn-1, n, ...] indexing `points` */
  polys: ArrayLike<number>
}

/** Centroids closer than this fraction of the mesh's size are the same face. */
const RELATIVE_TOLERANCE = 1e-6

function boundsDiagonal(points: ArrayLike<number>): number {
  if (points.length < 3) return 0
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i + 2 < points.length; i += 3) {
    for (let a = 0; a < 3; a++) {
      const v = points[i + a]!
      if (v < lo[a]!) lo[a] = v
      if (v > hi[a]!) hi[a] = v
    }
  }
  return Math.hypot(hi[0]! - lo[0]!, hi[1]! - lo[1]!, hi[2]! - lo[2]!)
}

/**
 * Visit each face's centroid as a position key. Sums run in float64, so the
 * key does not depend on the order a file lists the face's points in.
 */
function eachFaceKey(faces: FaceSet, quantum: number, visit: (key: string, start: number, size: number) => void) {
  const { points, polys } = faces
  for (let i = 0; i < polys.length;) {
    const n = polys[i]!
    let x = 0, y = 0, z = 0
    for (let k = 1; k <= n; k++) {
      const p = polys[i + k]! * 3
      x += points[p]!; y += points[p + 1]!; z += points[p + 2]!
    }
    visit(`${Math.round(x / n / quantum)},${Math.round(y / n / quantum)},${Math.round(z / n / quantum)}`, i, n + 1)
    i += n + 1
  }
}

/**
 * The faces of `surface` that no face in `covered` sits on, matched by
 * position (patch files number their points independently). Returned in vtk
 * cell-array layout, still indexing `surface.points`.
 */
export function uncoveredFaces(surface: FaceSet, covered: FaceSet[]): { polys: Uint32Array; numFaces: number } {
  const quantum = boundsDiagonal(surface.points) * RELATIVE_TOLERANCE || Number.MIN_VALUE
  const taken = new Set<string>()
  for (const faces of covered) eachFaceKey(faces, quantum, (key) => { taken.add(key) })

  const keep: Array<[number, number]> = []
  let size = 0
  eachFaceKey(surface, quantum, (key, start, length) => {
    if (taken.has(key)) return
    keep.push([start, length])
    size += length
  })

  const polys = new Uint32Array(size)
  let o = 0
  for (const [start, length] of keep) {
    for (let k = 0; k < length; k++) polys[o++] = surface.polys[start + k]!
  }
  return { polys, numFaces: keep.length }
}
