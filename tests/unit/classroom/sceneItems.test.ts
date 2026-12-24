import { describe, expect, it } from 'vitest'
import { unusedItems } from '../../../classroom/web/src/viewer/sceneItems.js'

describe('unusedItems', () => {
  it('drops iso-surfaces and contour lines once they are switched off', () => {
    // The filter adds "contours" to the renderer later, from another thread of
    // work, so only the renderer's own list is sure to know about it.
    expect(unusedItems(['slice', 'outline', 'contours'], new Set(['slice', 'outline']))).toEqual(['contours'])
  })

  it('keeps everything the scene still asks for', () => {
    expect(unusedItems(['surface', 'contours', 'streamlines'], new Set(['surface', 'contours', 'streamlines']))).toEqual([])
  })

  it('leaves the drifting particles to the animation that owns them', () => {
    expect(unusedItems(['surface', 'particles'], new Set(['surface']))).toEqual([])
  })
})
