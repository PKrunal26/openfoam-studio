import fs from 'fs'
import os from 'os'
import path from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { translateFoundationCase } from '../../../core/engine/foundationToEsi.js'

let dir: string
const write = (rel: string, body: string) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), body) }
const read = (rel: string) => fs.readFileSync(path.join(dir, rel), 'utf8')
const header = (object: string) => `FoamFile\n{\n    format      ascii;\n    class       dictionary;\n    object      ${object};\n}\n`

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ofs-f2e-'))
  write('system/controlDict', `${header('controlDict')}\nsolver          incompressibleFluid;\n\nstartTime 0;\nendTime 3000;\n`)
  write('system/fvSchemes', `${header('fvSchemes')}\nddtSchemes\n{\n    default         steadyState;\n}\n`)
  write('system/fvSolution', `${header('fvSolution')}\nsolvers\n{\n}\n\nPIMPLE\n{\n    nOuterCorrectors    1;\n    consistent          yes;\n}\n`)
  write('constant/momentumTransport', `${header('momentumTransport')}\nsimulationType  RAS;\n\nRAS\n{\n    model           kEpsilon;\n    turbulence      on;\n}\n`)
  write('constant/physicalProperties', `${header('physicalProperties')}\nviscosityModel  constant;\n\nnu              1.5e-05 [m^2/s];\n`)
})
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

describe('Foundation → ESI case translation (native engine)', () => {
  it('turns a steady incompressibleFluid case into a simpleFoam case', () => {
    expect(translateFoundationCase(dir)).toMatchObject({ translated: true, application: 'simpleFoam' })
    expect(read('system/controlDict')).toMatch(/^application\s+simpleFoam;$/m)
    expect(read('system/controlDict')).not.toMatch(/^solver\s/m)
    expect(read('constant/turbulenceProperties')).toMatch(/object\s+turbulenceProperties;/)
    expect(read('constant/turbulenceProperties')).toMatch(/^\s+RASModel\s+kEpsilon;$/m)
    expect(fs.existsSync(path.join(dir, 'constant/momentumTransport'))).toBe(false)
    expect(read('constant/transportProperties')).toMatch(/^transportModel\s+Newtonian;$/m)
    expect(read('constant/transportProperties')).toMatch(/^nu\s+1\.5e-05;$/m)
    expect(fs.existsSync(path.join(dir, 'constant/physicalProperties'))).toBe(false)
    expect(read('system/fvSolution')).toMatch(/^SIMPLE$/m)
    expect(read('system/fvSolution')).not.toMatch(/^PIMPLE$/m)
  })

  it('keeps PIMPLE and picks pimpleFoam for a transient case, laminar included', () => {
    write('system/fvSchemes', `${header('fvSchemes')}\nddtSchemes\n{\n    default         Euler;\n}\n`)
    write('constant/momentumTransport', `${header('momentumTransport')}\nsimulationType  laminar;\n`)
    expect(translateFoundationCase(dir)).toMatchObject({ translated: true, application: 'pimpleFoam' })
    expect(read('system/fvSolution')).toMatch(/^PIMPLE$/m)
    expect(read('constant/turbulenceProperties')).toMatch(/simulationType\s+laminar;/)
  })

  it('leaves ESI cases alone and refuses solver modules it cannot translate', () => {
    write('system/controlDict', `${header('controlDict')}\napplication     icoFoam;\n`)
    expect(translateFoundationCase(dir)).toEqual({ translated: false })
    write('system/controlDict', `${header('controlDict')}\nsolver          multicomponentFluid;\n`)
    expect(() => translateFoundationCase(dir)).toThrow(/multicomponentFluid.*ESI/)
  })
})
