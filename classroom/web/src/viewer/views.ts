export type Vec3 = [number, number, number]
export interface View { dir: Vec3; up: Vec3 }
export type ViewPreset = 'iso' | 'front' | 'top' | 'side'
/** The axis that points at the sky. Most tutorials use y; a case built from terrain or buildings uses z. */
export type UpAxis = 'y' | 'z'

/** `dir` points from the model to the camera. */
const VIEWS: Record<UpAxis, Record<ViewPreset, View>> = {
  y: {
    iso: { dir: [0.55, 0.42, 0.72], up: [0, 1, 0] },
    front: { dir: [0, 0, 1], up: [0, 1, 0] },
    top: { dir: [0, 1, 0], up: [0, 0, -1] },
    side: { dir: [1, 0, 0], up: [0, 1, 0] },
  },
  // The y-up set turned a quarter about x. `front` stays the x-y plane, which is the plan view here.
  z: {
    iso: { dir: [0.55, -0.72, 0.42], up: [0, 0, 1] },
    front: { dir: [0, 0, 1], up: [0, 1, 0] },
    top: { dir: [0, -1, 0], up: [0, 0, 1] },
    side: { dir: [1, 0, 0], up: [0, 0, 1] },
  },
}

export const standardView = (preset: ViewPreset, up: UpAxis = 'y'): View => VIEWS[up][preset]

/**
 * The isometric view, turned so faces whose normals add up to `facing` are not on
 * the far side. `key` names the turn. Only x and y turn: the model is never seen
 * from behind its z side, where the ground or the front plane would hide it.
 */
export function viewFacing(facing: Vec3, up: UpAxis = 'y'): View & { key: string } {
  const base = standardView('iso', up)
  const length = Math.hypot(facing[0], facing[1], facing[2])
  const away = (axis: 0 | 1) => length > 0 && (facing[axis] / length) * Math.sign(base.dir[axis]) < -0.5
  const x = away(0), y = away(1)
  return { dir: [base.dir[0] * (x ? -1 : 1), base.dir[1] * (y ? -1 : 1), base.dir[2]], up: base.up, key: `${x ? 'x' : ''}${y ? 'y' : ''}` }
}
