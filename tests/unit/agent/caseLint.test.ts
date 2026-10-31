import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { checkNonuniformLists, checkWedgePlanarity, repairWedgeCoordinates } from '../../../core/run/caseLint.js'
import { inspectCaseReadiness } from '../../../core/run/validateCase.js'

/** Wedge half-angle used by the fixtures below: a 5 degree wedge about the x axis. */
const half = (2.5 * Math.PI) / 180
const point = (radius: number, degrees: number, side: number) => {
  const theta = (degrees * Math.PI) / 180
  const snap = (value: number) => (Math.abs(value) < 1e-13 ? 0 : value)
  return [radius * Math.cos(theta), radius * Math.sin(theta) * Math.cos(half), side * radius * Math.sin(theta) * Math.sin(half)]
    .map(snap).map(value => `${Number(value.toPrecision(12))}`).join(' ')
}
const wedgeDict = (rendered: (radius: number, degrees: number, side: number) => string) => `vertices
(
    (0.5 0 0)
    (${rendered(0.5, 90, -1)})
    (${rendered(0.5, 90, 1)})
    (${rendered(5, 90, -1)})
    (${rendered(5, 90, 1)})
);

edges
(
    arc 1 3   (${rendered(0.5, 45, -1)})
);

boundary
(
    front
    {
        type wedge;
        faces ((0 1 2 0));
    }
);
`
/** The same geometry the model produced for the sphere wedge: six decimal places. */
const rounded = (radius: number, degrees: number, side: number) => {
  const theta = (degrees * Math.PI) / 180
  return [radius * Math.cos(theta), radius * Math.sin(theta) * Math.cos(half), side * radius * Math.sin(theta) * Math.sin(half)]
    .map(value => (Math.abs(value) < 5e-7 ? 0 : Number(value.toFixed(6)))).join(' ')
}

/** Radius of every three-number coordinate in a dict, in file order. */
const radii = (dict: string) => [...dict.matchAll(/\(\s*(-?[\d.eE+-]+)\s+(-?[\d.eE+-]+)\s+(-?[\d.eE+-]+)\s*\)/g)]
  .map(match => Math.hypot(Number(match[2]), Number(match[3])))

describe('nonuniform internal field lists', () => {
  it('reports a list whose body holds more values than its declared length', () => {
    const rows = Array.from({ length: 33 }, () => '0 '.repeat(32).trim()).join('\n')
    const issues = checkNonuniformLists({ '0/alpha.water': `internalField   nonuniform List<scalar> 1024\n(\n${rows}\n);\n` })
    expect(issues).toHaveLength(1)
    expect(issues[0]!.file).toBe('0/alpha.water')
    expect(issues[0]!.message).toContain('1024')
    expect(issues[0]!.message).toContain('1056')
  })
  it('accepts a list whose body matches its declared length', () => {
    const rows = Array.from({ length: 32 }, () => '0 '.repeat(32).trim()).join('\n')
    expect(checkNonuniformLists({ '0/alpha.water': `internalField   nonuniform List<scalar> 1024\n(\n${rows}\n);\n` })).toEqual([])
  })
  it('counts bracketed vector entries rather than their components', () => {
    const body = Array.from({ length: 3 }, () => '(1 0 0)').join(' ')
    expect(checkNonuniformLists({ '0/U': `internalField   nonuniform List<vector> 3\n(\n${body}\n);\n` })).toEqual([])
    expect(checkNonuniformLists({ '0/U': `internalField   nonuniform List<vector> 4\n(\n${body}\n);\n` })).toHaveLength(1)
  })
  it('ignores uniform fields', () => {
    expect(checkNonuniformLists({ '0/alpha.water': 'internalField   uniform 0;\n' })).toEqual([])
  })
})

describe('wedge planarity', () => {
  it('reports every coordinate rounded off the wedge plane and names the exact replacement', () => {
    const issues = checkWedgePlanarity(wedgeDict(rounded))
    expect(issues.length).toBeGreaterThanOrEqual(4)
    expect(issues[0]!.file).toBe('system/blockMeshDict')
    expect(issues[0]!.message).toContain('2.5')
    expect(issues.every(issue => /write y [\d.]+ z -?[\d.]+/.test(issue.message))).toBe(true)
  })
  it('accepts full precision coordinates on the same geometry', () => {
    expect(checkWedgePlanarity(wedgeDict(point))).toEqual([])
  })
  it('ignores a dict with no wedge patch', () => {
    expect(checkWedgePlanarity(wedgeDict(rounded).replace('type wedge;', 'type empty;'))).toEqual([])
  })
  it('rewrites rounded coordinates to the exact wedge plane', () => {
    const repaired = repairWedgeCoordinates(wedgeDict(rounded))
    expect(repaired).not.toBeNull()
    expect(checkWedgePlanarity(repaired!)).toEqual([])
    // Every point keeps its authored radius to within the input's own rounding.
    for (const [radius, repairedRadius] of radii(wedgeDict(rounded)).map((value, index) => [value, radii(repaired!)[index]!] as const)) {
      expect(Math.abs(repairedRadius - radius)).toBeLessThan(1e-9)
    }
    expect(repairWedgeCoordinates(wedgeDict(point))).toBeNull()
  })
})

describe('readiness gate', () => {
  it('fails a VoF case whose initial field list length is wrong', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ofs-lint-'))
    try {
      for (const directory of ['0', 'constant', 'system']) fs.mkdirSync(path.join(root, directory))
      fs.writeFileSync(path.join(root, 'system', 'controlDict'), 'solver incompressibleVoF;\nstartTime 0;\ndeltaT 0.001;\nendTime 1;\n')
      fs.writeFileSync(path.join(root, 'constant', 'phaseProperties'), 'phases (water air);\n')
      for (const file of ['0/U', '0/p_rgh', 'constant/g', 'constant/physicalProperties.water', 'constant/physicalProperties.air',
        'system/blockMeshDict', 'system/fvSchemes', 'system/fvSolution']) fs.writeFileSync(path.join(root, file), '')
      const rows = Array.from({ length: 33 }, () => '0 '.repeat(32).trim()).join('\n')
      fs.writeFileSync(path.join(root, '0', 'alpha.water'), `internalField   nonuniform List<scalar> 1024\n(\n${rows}\n);\n`)
      const readiness = inspectCaseReadiness(root)
      expect(readiness.ok).toBe(false)
      expect(readiness.errors.join('\n')).toContain('1056')
    } finally { fs.rmSync(root, { recursive: true, force: true }) }
  })
})
