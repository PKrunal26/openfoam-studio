// X / Y / Z labels for the orientation marker. vtk.js's AxesActor draws no
// text, so the engine places three DOM labels over the canvas at the projected
// arrow tips. Pure functions; the projector is the marker renderer's
// worldToNormalizedDisplay (0..1 across the whole canvas, y up, z = depth).

export type AxisName = 'X' | 'Y' | 'Z'
export type Vec3 = [number, number, number]
export type Projector = (x: number, y: number, z: number) => [number, number, number]

export interface AxisLabelPosition {
  label: AxisName
  /** CSS pixels from the canvas's left edge */
  left: number
  /** CSS pixels from the canvas's top edge */
  top: number
  /** the axis points away from the viewer */
  behind: boolean
}

/** Label anchor per axis: `reach` × the arrow's far end, read from the actor bounds. */
export function axisTips(bounds: number[], reach = 1.25): [AxisName, Vec3][] {
  const r = (v: number) => Math.round(v * reach * 1e9) / 1e9
  return [
    ['X', [r(bounds[1]!), 0, 0]],
    ['Y', [0, r(bounds[3]!), 0]],
    ['Z', [0, 0, r(bounds[5]!)]],
  ]
}

export function axisLabelPositions(project: Projector, tips: [AxisName, Vec3][], width: number, height: number): AxisLabelPosition[] {
  const origin = project(0, 0, 0)
  return tips.map(([label, [x, y, z]]) => {
    const [nx, ny, nz] = project(x, y, z)
    return { label, left: nx * width, top: (1 - ny) * height, behind: nz > origin[2] + 1e-9 }
  })
}
