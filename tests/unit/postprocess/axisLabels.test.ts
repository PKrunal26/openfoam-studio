import { describe, expect, it } from 'vitest'
import { axisLabelPositions, axisTips } from '../../../renderer/lib/vtk/axisLabels'

// Orthographic stand-in for vtkRenderer.worldToNormalizedDisplay: the marker
// viewport is the bottom-right 100×100 px of a 400×200 canvas, looking down -z.
const W = 400, H = 200
const project = (x: number, y: number, z: number): [number, number, number] => {
  const vx0 = 0.75, vy0 = 0, vw = 0.25, vh = 0.5
  return [vx0 + (x + 1) / 2 * vw, vy0 + (y + 1) / 2 * vh, (1 - z) / 2]
}

describe('orientation axis labels', () => {
  it('puts each label just past the arrow tip taken from the actor bounds', () => {
    expect(axisTips([-0.5, 0.5, -0.4, 0.6, -0.3, 0.7], 1.2)).toEqual([
      ['X', [0.6, 0, 0]],
      ['Y', [0, 0.72, 0]],
      ['Z', [0, 0, 0.84]],
    ])
  })

  it('maps projected tips to CSS pixels measured from the top-left', () => {
    const labels = axisLabelPositions(project, axisTips([-0.5, 0.5, -0.5, 0.5, -0.5, 0.5], 1), W, H)
    const byName = Object.fromEntries(labels.map((l) => [l.label, l]))
    expect(byName.X!.left).toBeCloseTo(375)
    expect(byName.X!.top).toBeCloseTo(150)
    expect(byName.Y!.left).toBeCloseTo(350)
    expect(byName.Y!.top).toBeCloseTo(125)
    expect(byName.Z!.left).toBeCloseTo(350)
    expect(byName.Z!.top).toBeCloseTo(150)
  })

  it('marks a label that points away from the viewer as behind', () => {
    const labels = axisLabelPositions(project, [['X', [0, 0, -0.5]], ['Z', [0, 0, 0.5]]], W, H)
    expect(labels.find((l) => l.label === 'X')!.behind).toBe(true)
    expect(labels.find((l) => l.label === 'Z')!.behind).toBe(false)
  })
})
