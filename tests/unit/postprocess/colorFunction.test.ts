import { describe, expect, it } from 'vitest'
import { COLORMAPS } from '../../../renderer/lib/vtk/colormaps.js'
import { newColorFunction } from '../../../renderer/lib/vtk/colorFunction.js'

type Rgb = [number, number, number]

function colorsAcross(id: string, steps: number): Rgb[] {
  const ctf = newColorFunction(id, [295, 305])
  const out = Array.from({ length: steps + 1 }, (_, i) => {
    const rgb: Rgb = [0, 0, 0]
    ctf.getColor(295 + (10 * i) / steps, rgb)
    return rgb
  })
  ctf.delete()
  return out
}

describe('color functions', () => {
  // Viridis used to turn pale red just above its middle, which drew a line
  // across the heated cavity where the temperature passed that value.
  it.each(COLORMAPS.map((map) => map.id))('%s changes smoothly from one value to the next', (id) => {
    const colors = colorsAcross(id, 4096)
    let worst = 0
    for (let i = 1; i < colors.length; i++) {
      for (let c = 0; c < 3; c++) worst = Math.max(worst, Math.abs(colors[i]![c]! - colors[i - 1]![c]!))
    }
    expect(worst).toBeLessThan(0.01)
  })

  it('keeps the pale middle that Cool to Warm is meant to have', () => {
    const middle = colorsAcross('coolwarm', 2)[1]!
    expect(Math.min(...middle)).toBeGreaterThan(0.8)
  })
})
