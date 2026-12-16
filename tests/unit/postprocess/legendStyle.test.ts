import { describe, it, expect } from 'vitest'
import { legendTextStyles } from '../../../renderer/lib/vtk/legendStyle'

// vtk.js draws the colour legend on a canvas with a serif face unless told
// otherwise; the app sets the interface faces for both parts.
describe('legendTextStyles', () => {
  it('uses IBM Plex Sans for the title and IBM Plex Mono for the numbers', () => {
    const { axis, tick } = legendTextStyles('light')
    expect(axis.fontFamily).toMatch(/^"IBM Plex Sans"/)
    expect(tick.fontFamily).toMatch(/^"IBM Plex Mono"/)
    for (const style of [axis, tick]) expect(style.fontFamily).not.toMatch(/(^|,\s*)serif\b/)
  })

  it('keeps the text legible on either background', () => {
    expect(legendTextStyles('light').axis.fontColor).toBe('#0e1518')
    expect(legendTextStyles('dark').tick.fontColor).toBe('#ffffff')
  })

  it('leaves the size to vtk.js, which scales it to the viewport', () => {
    const { axis, tick } = legendTextStyles('dark')
    expect('fontSize' in axis).toBe(false)
    expect('fontSize' in tick).toBe(false)
  })
})
