import { describe, expect, it } from 'vitest'
import { failureExcerpt, validationFailureNote } from '../../../core/run/failureExcerpt.js'

// A validation log runs blockMesh, checkMesh and the solver in order, so it opens with
// mesh output. In the junction run (Dec 20) the error sat near character 1465.
const meshOutput = [
  'Creating block mesh from "system/blockMeshDict"',
  ...Array.from({ length: 12 }, (_, i) => `    Block ${i}: cell size (0.01 0.01 0.01), grading (1 1 1), ${2400 + i * 10} cells`),
  'Writing polyMesh with 0 cellZones',
  'Mesh OK.',
  ...Array.from({ length: 10 }, (_, i) => `    Checking patch ${['inlet', 'outlet', 'walls', 'branch'][i % 4]}: area and orientation OK (${i})`),
].join('\n')
const junctionLog = `${meshOutput}\n\nStarting foam-engine simpleFoam\nReading mesh\n\n--> FOAM FATAL ERROR: (foam-engine)\n    /runs/3f7458a6/case/constant/transportProperties: cannot read: No such file or directory (os error 2)\n`

describe('validation failure note', () => {
  it('shows the error that stopped the run, not the start of the mesh output', () => {
    expect(junctionLog.indexOf('cannot read')).toBeGreaterThan(1000)
    const note = validationFailureNote({ failedCommand: 'foamRun', log: junctionLog })
    expect(note).toContain('Isolated validation failed at foamRun')
    expect(note).toContain('constant/transportProperties: cannot read: No such file or directory')
    expect(note).not.toContain('Creating block mesh')
  })

  it('keeps field-check issues first when the run itself advanced', () => {
    const note = validationFailureNote({ failedCommand: 'foamRun', log: junctionLog, fields: { issues: ['U has NaN values at t=5'] } })
    expect(note).toContain('U has NaN values at t=5')
  })

  it('uses the last fatal block when several steps printed one', () => {
    const log = '--> FOAM FATAL ERROR:\n    first problem\n\nmore output\n--> FOAM FATAL IO ERROR:\n    keyword nu is undefined\n\n    file: constant/physicalProperties\n'
    expect(failureExcerpt(log)).toContain('keyword nu is undefined')
    expect(failureExcerpt(log)).not.toContain('first problem')
  })

  it('falls back to an error-looking line, then to the end of the log', () => {
    expect(failureExcerpt(`${meshOutput}\nError: mesh has 12 wrongly oriented faces\nend`)).toContain('wrongly oriented faces')
    const plain = `${meshOutput}\nlast words of the log`
    expect(failureExcerpt(plain)).toContain('last words of the log')
    expect(failureExcerpt(plain).length).toBeLessThanOrEqual(400)
  })
})
