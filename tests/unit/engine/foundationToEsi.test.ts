import fs from 'fs'
import os from 'os'
import path from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { expandPatchGroups, translateFoundationCase } from '../../../core/engine/foundationToEsi.js'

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

  it('turns an incompressibleVoF case (OpenFOAM 13 damBreakLaminar) into an interFoam case', () => {
    write('system/controlDict', `${header('controlDict')}\nsolver          incompressibleVoF;\n\nendTime 1;\n`)
    write('system/fvSchemes', `${header('fvSchemes')}\nddtSchemes\n{\n    default         Euler;\n}\n`)
    write('constant/momentumTransport', `${header('momentumTransport')}\nsimulationType  laminar;\n`)
    fs.rmSync(path.join(dir, 'constant/physicalProperties'))
    write('constant/phaseProperties', `${header('phaseProperties')}\nphases          (water air);\n\nsigma           0.07;\n`)
    write('constant/physicalProperties.water', `${header('physicalProperties.water')}\nviscosityModel  constant;\n\nnu              1e-06 [m^2/s];\n\nrho             1000 [kg/m^3];\n`)
    write('constant/physicalProperties.air', `${header('physicalProperties.air')}\nviscosityModel  constant;\n\nnu              1.48e-05;\n\nrho             1;\n`)
    expect(translateFoundationCase(dir)).toMatchObject({ translated: true, application: 'interFoam' })
    expect(read('system/controlDict')).toMatch(/^application\s+interFoam;$/m)
    const tp = read('constant/transportProperties')
    expect(tp).toMatch(/object\s+transportProperties;/)
    expect(tp).toMatch(/^phases\s+\(water air\);$/m)
    expect(tp).toMatch(/^sigma\s+0\.07;$/m)
    expect(tp).toMatch(/water\s*\{\s*transportModel\s+Newtonian;\s*nu\s+1e-06;\s*rho\s+1000;\s*\}/)
    expect(tp).toMatch(/air\s*\{\s*transportModel\s+Newtonian;\s*nu\s+1\.48e-05;\s*rho\s+1;\s*\}/)
    for (const gone of ['phaseProperties', 'physicalProperties.water', 'physicalProperties.air', 'momentumTransport']) {
      expect(fs.existsSync(path.join(dir, 'constant', gone))).toBe(false)
    }
    expect(read('constant/turbulenceProperties')).toMatch(/simulationType\s+laminar;/)
  })

  it('leaves ESI cases alone and refuses solver modules it cannot translate', () => {
    write('system/controlDict', `${header('controlDict')}\napplication     icoFoam;\n`)
    expect(translateFoundationCase(dir)).toEqual({ translated: false })
    write('system/controlDict', `${header('controlDict')}\nsolver          multicomponentFluid;\n`)
    expect(() => translateFoundationCase(dir)).toThrow(/multicomponentFluid.*ESI/)
  })

  it('spells out patch-group entries (wall) as the patches they cover, which the engine reads by name', () => {
    write('system/blockMeshDict', `${header('blockMeshDict')}\nboundary\n(\n    leftWall\n    {\n        type wall;\n        faces ((0 12 16 4));\n    }\n    rightWall\n    {\n        type wall;\n        faces ((7 19 15 3));\n    }\n    inlet\n    {\n        type patch;\n        inGroups (openings);\n        faces ((1 2 3 4));\n    }\n    atmosphere\n    {\n        type patch;\n        faces ((36 37 49 48));\n    }\n);\n`)
    write('0/U', `${header('U')}\ninternalField uniform (0 0 0);\n\nboundaryField\n{\n    rightWall\n    {\n        type slip;\n    }\n    wall\n    {\n        type            noSlip;\n    }\n    openings\n    {\n        type zeroGradient;\n    }\n    atmosphere\n    {\n        type            pressureInletOutletVelocity;\n        value           $internalField;\n    }\n}\n`)
    expect(expandPatchGroups(dir)).toEqual(['0/U: wall → leftWall, rightWall', '0/U: openings → inlet'])
    const u = read('0/U')
    expect(u).toMatch(/^    "\(leftWall\|rightWall\)"\n    \{\n        type            noSlip;/m)
    expect(u).toMatch(/^    "\(inlet\)"$/m)
    expect(u).toMatch(/^    rightWall$/m)
    expect(u).toMatch(/^    atmosphere$/m)
    expect(expandPatchGroups(dir)).toEqual([])
  })
})
