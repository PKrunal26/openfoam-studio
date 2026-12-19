import { describe, expect, it } from 'vitest'
import { sidebarRunError, sidebarRunNotes } from '../../../renderer/lib/engineRefusal'

describe('sidebarRunError', () => {
  it('shows the built-in engine refusing a case beside the Run button', () => {
    const message = "The built-in engine can't run this case: snappyHexMesh is not available in the built-in engine yet. Nothing was run. OpenFOAM is not used as a fallback, so change the case to something the engine supports."
    expect(sidebarRunError('failed', message)).toBe(message)
  })
  it('leaves ordinary run failures to the run log', () => {
    expect(sidebarRunError('failed', 'foamRun failed (exit 1)')).toBeNull()
    expect(sidebarRunError('failed', null)).toBeNull()
    expect(sidebarRunError('running', "The built-in engine can't run this case: x")).toBeNull()
  })
})

describe('sidebarRunNotes', () => {
  it('keeps the note about skipped function objects and drops other run warnings', () => {
    const note = 'Function objects in controlDict were not run (the built-in engine does not run them yet): probes (probes). The solution itself is unaffected; only their extra output is missing.'
    expect(sidebarRunNotes([note, 'VTK export failed (exit 1); results may be incomplete.'])).toEqual([note])
    expect(sidebarRunNotes(undefined)).toEqual([])
  })
})
