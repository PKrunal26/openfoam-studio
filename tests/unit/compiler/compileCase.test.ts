import { describe, expect, it } from 'vitest'
import { createCaseModel, type CaseModel } from '../../../core/caseModel/caseModel.js'
import { addPart, partBounds, windTunnel } from '../../../core/caseModel/geometry.js'
import { compileCase } from '../../../core/compiler/compileCase.js'

function aeroWithBox(): CaseModel {
  return addPart(createCaseModel('external-aero', 'Car'), 'box').model
}

const vec = (text: string, key: string) => {
  const m = new RegExp(`${key}\\s+\\(([^)]*)\\)`).exec(text)
  return m ? m[1]!.trim().split(/\s+/).map(Number) : null
}

describe('compileCase', () => {
  it('leaves the teaching cavity to its bundled starter', () => {
    expect(compileCase(createCaseModel('teaching-cavity', 'C'))).toBeNull()
  })

  it('refuses a wind tunnel with nothing in it', () => {
    expect(() => compileCase(createCaseModel('external-aero', 'Empty'))).toThrow(/Add a shape/)
  })

  it('writes a complete simpleFoam case for a shape in the wind tunnel', () => {
    const out = compileCase(aeroWithBox())!
    for (const file of ['system/blockMeshDict', 'system/snappyHexMeshDict', 'system/controlDict', 'system/fvSchemes', 'system/fvSolution',
      'constant/transportProperties', 'constant/turbulenceProperties', 'constant/triSurface/body.stl', '0/U', '0/p', '0/k', '0/omega', '0/nut']) {
      expect(out.files[file], file).toBeTruthy()
    }
    expect(out.files['system/controlDict']).toMatch(/application\s+simpleFoam;/)
    expect(out.files['system/controlDict']).toMatch(/endTime\s+500;/)
    expect(out.files['system/controlDict']).toMatch(/type\s+forceCoeffs;/)
    expect(out.files['constant/transportProperties']).toMatch(/nu\s+(1\.5e-0?5|0\.000015);/)
    expect(out.files['constant/turbulenceProperties']).toMatch(/RASModel\s+kOmegaSST;/)
    expect(out.files['0/U']).toMatch(/inlet\s*\{[^}]*uniform \(10 0 0\)/)
    expect(out.files['0/U']).toMatch(/"body\.\*"/)
  })

  it('sizes the background mesh to the wind tunnel and seeds snappy outside every part', () => {
    const model = aeroWithBox()
    const out = compileCase(model)!
    const tunnel = windTunnel(model)
    const block = out.files['system/blockMeshDict']!
    expect(block).toContain(`(${tunnel.min.join(' ')})`)
    expect(block).toContain(`(${tunnel.max.join(' ')})`)
    const seed = vec(out.files['system/snappyHexMeshDict']!, 'locationInMesh')!
    for (let i = 0; i < 3; i++) {
      expect(seed[i]!).toBeGreaterThan(tunnel.min[i]!)
      expect(seed[i]!).toBeLessThan(tunnel.max[i]!)
    }
    const b = partBounds(model.geometry.parts[0]!)
    expect(seed.every((v, i) => v >= b.min[i]! && v <= b.max[i]!)).toBe(false)
  })

  it('uses more cells for a finer mesh', () => {
    const coarse = aeroWithBox(); coarse.mesh.fineness = 'coarse'
    const fine = structuredClone(coarse); fine.mesh.fineness = 'fine'
    expect(compileCase(fine)!.summary.backgroundCells).toBeGreaterThan(compileCase(coarse)!.summary.backgroundCells)
  })

  it('drops the turbulence fields for laminar flow and warns about holes', () => {
    let model = aeroWithBox()
    model.physics.turbulence = 'laminar'
    model = addPart(model, 'sphere').model
    model.geometry.parts[1]!.hole = true
    const out = compileCase(model)!
    expect(out.files['0/k']).toBeUndefined()
    expect(out.files['constant/turbulenceProperties']).toMatch(/simulationType\s+laminar;/)
    expect(out.warnings.join(' ')).toMatch(/hole/i)
  })

  it('compiles a duct for pipe flow with walls all round', () => {
    const model = addPart(createCaseModel('pipe-flow', 'Valve'), 'cylinder').model
    const out = compileCase(model)!
    expect(out.files['system/blockMeshDict']).toMatch(/walls/)
    expect(out.files['0/U']).toMatch(/walls\s*\{\s*type\s+noSlip;/)
  })
})
