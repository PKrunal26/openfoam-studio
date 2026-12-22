import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { standardView, viewFacing, type Vec3 } from '../../../classroom/web/src/viewer/views.js'

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const UP: Record<'y' | 'z', Vec3> = { y: [0, 1, 0], z: [0, 0, 1] }

describe('3D views', () => {
  it.each(['y', 'z'] as const)('looks down on the model with %s up and x to the right', (up) => {
    const view = standardView('iso', up)
    expect(view.up).toEqual(UP[up])
    expect(dot(view.dir, UP[up])).toBeGreaterThan(0)
    expect(cross(view.up, view.dir)[0]).toBeGreaterThan(0)
  })

  it('keeps y up for a tutorial that does not say', () => {
    expect(standardView('iso')).toEqual(standardView('iso', 'y'))
  })

  it.each(['y', 'z'] as const)('turns to show a selected face on the far side, %s up', (up) => {
    const inlet = viewFacing([-1, 0, 0], up)
    expect(inlet.key).toBe('x')
    expect(inlet.dir[0]).toBeLessThan(0)
    for (const y of [-1, 1]) expect(viewFacing([0, y, 0], up).dir[1] * y).toBeGreaterThan(0)
    expect(viewFacing([0, 0, 0], up).key).toBe('')
  })

  it('never looks at the city from under the ground', () => {
    expect(viewFacing([0, 0, -1], 'z').dir[2]).toBeGreaterThan(0)
  })

  it('stands the city up: its ground is a z plane', () => {
    const dir = path.resolve('classroom/tutorials/city/tutorial.json')
    expect(JSON.parse(fs.readFileSync(dir, 'utf8')).results.up).toBe('z')
  })
})
