/**
 * Stage 1 — ErrorRecovery unit tests
 *
 * No Docker. No network. Pure regex + logic tests.
 * These tests are written BEFORE the implementation (TDD).
 * They will fail with "cannot find module" until core/agent/ErrorRecovery.ts exists.
 */

import { describe, it, expect } from 'vitest'
import { diagnose } from '../../core/agent/ErrorRecovery.js'
import { checkWedgePlanarity } from '../../core/run/caseLint.js'

// ── Sample log snippets ────────────────────────────────────────────────────

const BAD_BC_LOG = `
--> FOAM FATAL ERROR:
Unknown patchField type "fixedGradient" for field "U"

    Valid patchField types are:
    ...
`

const MISSING_PREF_LOG = `
--> FOAM FATAL ERROR:
No reference cell found for field p
`

const HIGH_COURANT_LOG = `
Courant Number mean: 0.112 max: 2.47
deltaT = 0.005
`

const UNKNOWN_ERROR_LOG = `
--> FOAM FATAL ERROR:
Something entirely unexpected went wrong
`

const MISSING_PHASEPROPS_LOG = `
Selecting solver incompressibleVoF
--> FOAM FATAL ERROR:
cannot find file "//cavity/constant/phaseProperties"
    From function ... readStream ...
FOAM exiting
`

// ── Tests ──────────────────────────────────────────────────────────────────

describe('ErrorRecovery.diagnose', () => {
  it('returns bad BC fix for Unknown patchField type log', () => {
    const result = diagnose(BAD_BC_LOG, {
      '0/U': 'boundaryField { fixedWalls { type fixedGradient; } }',
      'system/blockMeshDict': 'boundary ( fixedWalls { type wall; faces (); } );',
    })
    expect(result).not.toBeNull()
    const r = result!
    const fix0 = r.fix[0]!
    expect(r.errorClass).toBe('bad-boundary-condition')
    expect(r.fix.length).toBeGreaterThan(0)
    expect(fix0.file).toBe('0/U')
    expect(fix0.oldValue).toBeTruthy()
    expect(fix0.newValue).toBeTruthy()
    expect(fix0.oldValue).not.toBe(fix0.newValue)
  })

  it('returns pRef fix for No reference cell found log', () => {
    const result = diagnose(MISSING_PREF_LOG, { 'system/fvSolution': 'PIMPLE\n{\n    nCorrectors 2;\n}\n' })
    expect(result).not.toBeNull()
    const r = result!
    const fix0 = r.fix[0]!
    expect(r.errorClass).toBe('missing-pressure-reference')
    expect(r.fix.length).toBeGreaterThan(0)
    expect(fix0.file).toBe('system/fvSolution')
    expect(fix0.newValue).toContain('pRefCell')
  })

  it('returns Courant fix when max Courant > 1', () => {
    const result = diagnose(HIGH_COURANT_LOG, { 'system/controlDict': 'deltaT 0.005;\n' })
    expect(result).not.toBeNull()
    const r = result!
    const fix0 = r.fix[0]!
    expect(r.errorClass).toBe('high-courant-number')
    expect(r.fix.length).toBeGreaterThan(0)
    expect(fix0.file).toBe('system/controlDict')
    expect(fix0.description).toContain('deltaT')
  })

  it('requires physical phase input rather than inventing phaseProperties', () => {
    const result = diagnose(MISSING_PHASEPROPS_LOG)
    expect(result?.errorClass).toBe('missing-phaseproperties')
    expect(result?.fix).toEqual([])
    expect(result?.description).toContain('surface tension')
  })

  it('does not turn a scalar-field boundary error into a velocity-wall edit', () => {
    const result = diagnose(BAD_BC_LOG.replace('field "U"', 'field "p"'), {
      '0/p': 'boundaryField { outlet { type fixedGradient; } }',
    })
    expect(result?.errorClass).toBe('bad-boundary-condition')
    expect(result?.fix).toEqual([])
  })

  it('does not guess a velocity-wall condition without mesh patch context', () => {
    expect(diagnose(BAD_BC_LOG)?.fix).toEqual([])
  })

  it('returns null for unknown error log', () => {
    const result = diagnose(UNKNOWN_ERROR_LOG)
    expect(result).toBeNull()
  })
})

// ── Dam break and axisymmetric regressions (2026-10-31 demo failures) ──────

const LIST_LENGTH_LOG = `
Reading "setFieldsDict"
Setting field default values
    Setting internal values of volScalarField alpha.water
--> FOAM FATAL IO ERROR:
Expected a ')' or a '}' while reading List, found on line 44 the 32-bit integer 0
file: //cavity/0/alpha.water at line 44.
FOAM exiting
`

const WEDGE_PLANAR_LOG = `
    Wedge back with angle 2.50001 degrees
 ***Wedge patch back not planar. Point (0.49893 0.0326705 -0.00142634) is not in patch plane by 9.02672e-08 metre.
Failed 1 mesh checks.
`

const alphaWater = (rows: number) =>
  `internalField   nonuniform List<scalar> 1024\n(\n${Array.from({ length: rows }, () => '0 '.repeat(32).trim()).join('\n')}\n);\n` +
  'boundaryField\n{\n    atmosphere\n    {\n        type            inletOutlet;\n    }\n}\n'

const setFieldsDict = 'default\n(\n    volScalarFieldValue alpha.water 0\n);\n' +
  'zones\n(\n    boxToCell\n    {\n        box (0 0 -1) (0.146 0.292 1);\n    }\n);\n'

describe('over-long initial field list', () => {
  it('replaces the hand written list with the default that setFields already applies', () => {
    const result = diagnose(LIST_LENGTH_LOG, { '0/alpha.water': alphaWater(33), 'system/setFieldsDict': setFieldsDict })
    expect(result).not.toBeNull()
    expect(result!.errorClass).toBe('field-list-length-mismatch')
    expect(result!.fix).toHaveLength(1)
    expect(result!.fix[0]!.file).toBe('0/alpha.water')
    expect(result!.fix[0]!.newValue).toBe('internalField   uniform 0;')
    expect(result!.fix[0]!.oldValue).toContain('nonuniform List<scalar> 1024')
  })

  it('proposes no edit when setFieldsDict declares no default for that field', () => {
    const result = diagnose(LIST_LENGTH_LOG, { '0/alpha.water': alphaWater(33) })
    expect(result).not.toBeNull()
    expect(result!.errorClass).toBe('field-list-length-mismatch')
    expect(result!.fix).toEqual([])
  })
})

describe('non planar wedge patch', () => {
  it('rewrites the wedge coordinates on to the exact wedge plane', () => {
    const dict = `vertices\n(\n    (0.5 0 0)\n    (0 0.499524 -0.021810)\n    (0 0.499524 0.021810)\n);\n\n` +
      `boundary\n(\n    front\n    {\n        type wedge;\n        faces ((0 1 2 0));\n    }\n);\n`
    const result = diagnose(WEDGE_PLANAR_LOG, { 'system/blockMeshDict': dict })
    expect(result).not.toBeNull()
    expect(result!.errorClass).toBe('wedge-not-planar')
    expect(result!.fix).toHaveLength(1)
    expect(result!.fix[0]!.file).toBe('system/blockMeshDict')
    // The authored radius is not recoverable from six-decimal input; the plane is.
    expect(checkWedgePlanarity(result!.fix[0]!.newValue)).toEqual([])
    expect(checkWedgePlanarity(dict).length).toBeGreaterThan(0)
  })
})
