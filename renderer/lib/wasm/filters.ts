/**
 * The visualization filters, run by VTK itself.
 *
 * Each one takes a mesh already in the session (see geometry.ts), runs a real
 * VTK pipeline and returns plain arrays for the vtk.js renderer to draw. The
 * renderer keeps the camera, the colour legend and the picking; only the
 * geometry comes from here.
 *
 * Every call into C++ is asynchronous — the binding dispatches through JSPI —
 * so every filter here is too, and a heavy one never blocks the frame that
 * asked for it.
 *
 * Every filter frees its pipeline before returning. The objects are C++ and
 * reference counted, so a filter left behind holds its whole output alive —
 * and these outputs are meshes.
 */
import { readPolyData, unpackCells, type MeshGeometry, type WasmGrid } from './geometry.js'
import type { VtkObject, WasmSession } from './session.js'

/** vtkTubeFilter's VaryRadius enum. */
const VARY_RADIUS_OFF = 0
const VARY_RADIUS_BY_SCALAR = 1

/** Runs `build`, reads its output, then frees everything it created. */
async function pipeline(
  session: WasmSession,
  build: (keep: <T extends VtkObject>(o: T) => T) => Promise<VtkObject | null>,
): Promise<MeshGeometry> {
  const held: VtkObject[] = []
  const keep = <T extends VtkObject>(object: T): T => { held.push(object); return object }
  try {
    const output = await build(keep)
    return output ? await readPolyData(session, output) : { points: new Float32Array(0) }
  } finally {
    for (const object of held.reverse()) { try { await object['$delete']?.() } catch { /* already gone */ } }
  }
}

/** Evenly spaced values across a range, the way a contour legend reads best. */
export function contourValues(range: [number, number], count: number): number[] {
  const n = Math.max(1, Math.round(count))
  const [low, high] = range
  if (!(high > low)) return [low]
  // Inset by half a step so no contour lands exactly on the domain boundary,
  // where it would be a degenerate sliver rather than a surface.
  const step = (high - low) / (n + 1)
  return Array.from({ length: n }, (_, i) => low + step * (i + 1))
}

/**
 * Iso-surfaces of the active scalars — the classic way to see a 3D field
 * without cutting it open.
 */
export async function isoSurfaces(session: WasmSession, mesh: WasmGrid, values: number[]): Promise<MeshGeometry> {
  return pipeline(session, async (keep) => {
    const contour = keep(session.vtk['vtkContourFilter']!())
    await contour['SetInputData'](mesh.grid)
    await contour['SetNumberOfContours'](values.length)
    for (const [index, value] of values.entries()) await contour['SetValue'](index, value)
    await contour['ComputeNormalsOn']?.()
    await contour['ComputeScalarsOn']?.()
    await contour['Update']()
    return session.wrap(await contour['GetOutput']())
  })
}

/** The field on a plane through the mesh, at any angle. */
export async function cutPlane(
  session: WasmSession, mesh: WasmGrid,
  origin: [number, number, number], normal: [number, number, number],
): Promise<MeshGeometry> {
  return pipeline(session, async (keep) => {
    const plane = keep(session.vtk['vtkPlane']!())
    await plane['SetOrigin'](origin[0], origin[1], origin[2])
    await plane['SetNormal'](normal[0], normal[1], normal[2])
    const cutter = keep(session.vtk['vtkCutter']!())
    await cutter['SetInputData'](mesh.grid)
    await cutter['SetCutFunction'](plane)
    await cutter['SetValue'](0, 0)
    await cutter['Update']()
    return session.wrap(await cutter['GetOutput']())
  })
}

/**
 * Contour lines of the active scalars on a plane through the mesh.
 *
 * Cut first, contour the cut: iso-surfaces of a flat case are slivers, and a
 * contour map is what a 2D result wants anyway.
 */
export async function isoLines(
  session: WasmSession, mesh: WasmGrid,
  origin: [number, number, number], normal: [number, number, number],
  values: number[],
): Promise<MeshGeometry> {
  return pipeline(session, async (keep) => {
    const plane = keep(session.vtk['vtkPlane']!())
    await plane['SetOrigin'](origin[0], origin[1], origin[2])
    await plane['SetNormal'](normal[0], normal[1], normal[2])
    const cutter = keep(session.vtk['vtkCutter']!())
    await cutter['SetInputData'](mesh.grid)
    await cutter['SetCutFunction'](plane)
    await cutter['SetValue'](0, 0)
    const contour = keep(session.vtk['vtkContourFilter']!())
    await contour['SetInputConnection'](await cutter['GetOutputPort']())
    await contour['SetNumberOfContours'](values.length)
    for (const [index, value] of values.entries()) await contour['SetValue'](index, value)
    await contour['Update']()
    return session.wrap(await contour['GetOutput']())
  })
}

/** Arrow glyphs on a thinned set of the mesh points, scaled by the vectors. */
export async function arrowGlyphs(
  session: WasmSession, mesh: WasmGrid,
  options: { maxPoints: number; scaleFactor: number },
): Promise<MeshGeometry> {
  return pipeline(session, async (keep) => {
    const mask = keep(session.vtk['vtkMaskPoints']!())
    await mask['SetInputData'](mesh.grid)
    await mask['SetMaximumNumberOfPoints'](Math.max(1, Math.round(options.maxPoints)))
    // Spread the sample over the whole mesh rather than taking the first N
    // points, which in a block mesh are all in one corner.
    await mask['SetRandomMode'](true)
    await mask['SetRandomModeType']?.(1)
    const arrow = keep(session.vtk['vtkArrowSource']!())
    await arrow['SetTipResolution'](8)
    await arrow['SetShaftResolution'](8)
    await arrow['SetTipLength'](0.35)
    await arrow['SetShaftRadius'](0.04)
    const glyph = keep(session.vtk['vtkGlyph3D']!())
    await glyph['SetInputConnection'](await mask['GetOutputPort']())
    await glyph['SetSourceConnection'](await arrow['GetOutputPort']())
    await glyph['SetVectorModeToUseVector']()
    await glyph['SetScaleModeToScaleByVector']()
    await glyph['SetScaleFactor'](options.scaleFactor)
    await glyph['OrientOn']?.()
    await glyph['Update']()
    return session.wrap(await glyph['GetOutput']())
  })
}

/**
 * Turns polylines into shaded 3D tubes.
 *
 * Flat lines read badly in three dimensions — they cross without telling you
 * which one is nearer. A tube has a surface, so it shades and occludes, and its
 * radius can carry the speed as well.
 */
export async function tubes(
  session: WasmSession,
  track: { points: Float32Array; lines: Uint32Array; scalars?: Float32Array },
  options: { radius: number; sides: number; varyByScalar: boolean; radiusFactor?: number },
): Promise<MeshGeometry> {
  if (!track.points.length || !track.lines.length) return { points: new Float32Array(0) }
  return pipeline(session, async (keep) => {
    const polyData = keep(session.vtk['vtkPolyData']!())
    const points = keep(session.vtk['vtkPoints']!())
    await points['SetData'](keep(session.arrays.toVTKAoSArray(track.points, 3, 'Points')))
    await polyData['SetPoints'](points)

    // [count, ids…] on our side, offsets + connectivity on VTK's.
    const { offsets, connectivity } = unpackCells(track.lines)
    const cells = keep(session.vtk['vtkCellArray']!())
    await cells['SetData'](keep(session.arrays.toVTKAoSArray(offsets, 1, 'Offsets')), keep(session.arrays.toVTKAoSArray(connectivity, 1, 'Connectivity')))
    await polyData['SetLines'](cells)
    const trackPointData = session.wrap(await polyData['GetPointData']())
    if (trackPointData && track.scalars?.length === track.points.length / 3) {
      await trackPointData['SetScalars'](keep(session.arrays.toVTKAoSArray(track.scalars, 1, 'speed')))
    }

    const tube = keep(session.vtk['vtkTubeFilter']!())
    await tube['SetInputData'](polyData)
    await tube['SetRadius'](options.radius)
    await tube['SetNumberOfSides'](Math.max(3, Math.round(options.sides)))
    await tube['SetVaryRadius'](options.varyByScalar && track.scalars ? VARY_RADIUS_BY_SCALAR : VARY_RADIUS_OFF)
    await tube['SetRadiusFactor'](options.radiusFactor ?? 3)
    await tube['CappingOn']?.()
    // The tube filter writes triangle strips; the renderer draws polygons.
    const triangles = keep(session.vtk['vtkTriangleFilter']!())
    await triangles['SetInputConnection'](await tube['GetOutputPort']())
    await triangles['Update']()
    return session.wrap(await triangles['GetOutput']())
  })
}
