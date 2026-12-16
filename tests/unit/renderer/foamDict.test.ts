import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { getNode, getValue, leafEntries, parseFoam, setEntry } from '../../../renderer/lib/foam/foamDict'

const starter = (rel: string) => readFileSync(path.join(__dirname, '..', '..', '..', 'demo', 'starters', 'cavity', rel), 'utf8')

describe('parseFoam', () => {
  it('reads top-level entries and skips comments', () => {
    const root = parseFoam(starter('system/controlDict'))
    expect(getValue(root, ['solver'])).toBe('incompressibleFluid')
    expect(getValue(root, ['endTime'])).toBe('10')
    expect(getValue(root, ['writeCompression'])).toBe('off')
    expect(getValue(root, ['FoamFile', 'object'])).toBe('controlDict')
  })

  it('descends into nested dictionaries', () => {
    const root = parseFoam(starter('0/U'))
    expect(getValue(root, ['internalField'])).toBe('uniform (0 0 0)')
    expect(getValue(root, ['boundaryField', 'movingWall', 'type'])).toBe('fixedValue')
    expect(getValue(root, ['boundaryField', 'movingWall', 'value'])).toBe('uniform (1 0 0)')
    expect(getValue(root, ['boundaryField', 'fixedWalls', 'type'])).toBe('noSlip')
    expect(getNode(root, ['boundaryField', 'nope'])).toBeUndefined()
  })

  it('keeps units, macros and keys with parentheses', () => {
    expect(getValue(parseFoam(starter('constant/physicalProperties')), ['nu'])).toBe('0.001 [m^2/s]')
    const solution = parseFoam(starter('system/fvSolution'))
    expect(getValue(solution, ['solvers', 'pFinal', 'relTol'])).toBe('0')
    expect(getValue(solution, ['PIMPLE', 'nCorrectors'])).toBe('2')
    const schemes = parseFoam(`divSchemes\n{\n    default none;\n    div(phi,U)      Gauss linearUpwind grad(U);\n    div((nuEff*dev2(T(grad(U))))) Gauss linear;\n}\n`)
    expect(getValue(schemes, ['divSchemes', 'div(phi,U)'])).toBe('Gauss linearUpwind grad(U)')
    expect(getValue(schemes, ['divSchemes', 'div((nuEff*dev2(T(grad(U)))))'])).toBe('Gauss linear')
  })

  it('handles quoted keys, include directives and a missing final semicolon', () => {
    const root = parseFoam(`#includeEtc "caseDicts/setConstraintTypes"\nsolvers\n{\n    "(U|k|epsilon)"\n    {\n        solver smoothSolver;\n        tolerance 1e-05\n    }\n}\n`)
    expect(getValue(root, ['solvers', '"(U|k|epsilon)"', 'solver'])).toBe('smoothSolver')
    expect(getValue(root, ['solvers', '"(U|k|epsilon)"', 'tolerance'])).toBe('1e-05')
  })

  it('parses dictionaries inside a list value, as blockMesh boundaries are written', () => {
    const root = parseFoam(starter('system/blockMeshDict'))
    expect(getValue(root, ['convertToMeters'])).toBe('0.1')
    expect(getValue(root, ['boundary', 'movingWall', 'type'])).toBe('wall')
    expect(getValue(root, ['boundary', 'frontAndBack', 'type'])).toBe('empty')
    const boundary = getNode(root, ['boundary'])
    expect(boundary?.kind).toBe('entry')
    expect(boundary?.kind === 'entry' ? boundary.listDicts?.map((dict) => dict.key) : null).toEqual(['movingWall', 'fixedWalls', 'frontAndBack'])
  })

  it('parses a large nonuniform list without recursing into it', () => {
    const values = Array.from({ length: 50_000 }, (_, i) => String(i % 2)).join('\n')
    const text = `internalField   nonuniform List<scalar> 50000\n(\n${values}\n)\n;\nboundaryField\n{\n    wall { type zeroGradient; }\n}\n`
    const root = parseFoam(text)
    expect(getValue(root, ['internalField'])?.startsWith('nonuniform List<scalar> 50000')).toBe(true)
    expect(getValue(root, ['boundaryField', 'wall', 'type'])).toBe('zeroGradient')
  })
})

describe('leafEntries', () => {
  it('lists every scalar entry with its path, outside the FoamFile header', () => {
    const leaves = leafEntries(parseFoam(starter('system/fvSolution')))
    const paths = leaves.map((leaf) => leaf.path.join('.'))
    expect(paths).toContain('solvers.p.solver')
    expect(paths).toContain('PIMPLE.nNonOrthogonalCorrectors')
    expect(paths.some((p) => p.startsWith('FoamFile'))).toBe(false)
    expect(paths.some((p) => p.includes('$'))).toBe(false)
  })
})

describe('setEntry', () => {
  it('replaces a nested value and leaves every other byte alone', () => {
    const text = starter('0/U')
    const next = setEntry(text, ['boundaryField', 'movingWall', 'value'], 'uniform (2 0 0)')
    expect(getValue(parseFoam(next), ['boundaryField', 'movingWall', 'value'])).toBe('uniform (2 0 0)')
    expect(next.replace('uniform (2 0 0)', 'uniform (1 0 0)')).toBe(text)
  })

  it('edits a dictionary nested in a list value', () => {
    const text = starter('system/blockMeshDict')
    const next = setEntry(text, ['boundary', 'movingWall', 'type'], 'patch')
    expect(getValue(parseFoam(next), ['boundary', 'movingWall', 'type'])).toBe('patch')
    expect(getValue(parseFoam(next), ['boundary', 'fixedWalls', 'type'])).toBe('wall')
  })

  it('inserts a missing entry into an existing dictionary at its indentation', () => {
    const text = starter('0/U')
    const next = setEntry(text, ['boundaryField', 'fixedWalls', 'value'], 'uniform (0 0 0)')
    expect(getValue(parseFoam(next), ['boundaryField', 'fixedWalls', 'value'])).toBe('uniform (0 0 0)')
    expect(getValue(parseFoam(next), ['boundaryField', 'fixedWalls', 'type'])).toBe('noSlip')
    expect(next).toContain('\n        value           uniform (0 0 0);\n')
  })

  it('creates missing dictionaries on the way to a new entry', () => {
    const text = starter('0/p')
    const next = setEntry(text, ['boundaryField', 'inlet', 'type'], 'zeroGradient')
    const root = parseFoam(next)
    expect(getValue(root, ['boundaryField', 'inlet', 'type'])).toBe('zeroGradient')
    expect(getValue(root, ['boundaryField', 'movingWall', 'type'])).toBe('zeroGradient')
  })

  it('appends a missing top-level entry', () => {
    const next = setEntry(starter('system/controlDict'), ['adjustTimeStep'], 'yes')
    expect(getValue(parseFoam(next), ['adjustTimeStep'])).toBe('yes')
    expect(getValue(parseFoam(next), ['endTime'])).toBe('10')
  })
})
