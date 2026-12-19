import fs from 'fs'
import os from 'os'
import path from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { inspectCaseReadiness } from '../../../core/run/validateCase.js'

let dir: string
const put = (rel: string, body = 'FoamFile { class dictionary; }\n') => {
  fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
  fs.writeFileSync(path.join(dir, rel), body)
}
const control = (app: string) => `application ${app};\nstartTime 0;\nendTime 1;\ndeltaT 0.1;\n`

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ofs-ready-'))
  for (const f of ['0/U', 'system/blockMeshDict', 'system/fvSchemes', 'system/fvSolution']) put(f)
})
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

describe('pre-run readiness for the solvers the built-in engine runs', () => {
  it('accepts pimpleFoam and asks for its pressure and properties', () => {
    put('system/controlDict', control('pimpleFoam'))
    expect(inspectCaseReadiness(dir)).toMatchObject({ ok: false, solver: 'pimpleFoam', missing: ['0/p', 'constant/transportProperties', 'constant/turbulenceProperties'], errors: [] })
  })
  it('accepts scalarTransportFoam with T and DT', () => {
    put('system/controlDict', control('scalarTransportFoam'))
    expect(inspectCaseReadiness(dir).missing).toEqual(['0/T', 'constant/transportProperties'])
    put('0/T'); put('constant/transportProperties')
    expect(inspectCaseReadiness(dir)).toMatchObject({ ok: true, solver: 'scalarTransportFoam' })
  })
  it('accepts potentialFoam with U alone', () => {
    put('system/controlDict', control('potentialFoam'))
    expect(inspectCaseReadiness(dir)).toMatchObject({ ok: true, solver: 'potentialFoam', missing: [] })
  })
  it('accepts buoyantBoussinesqPimpleFoam and asks for temperature, both pressures and g', () => {
    put('system/controlDict', control('buoyantBoussinesqPimpleFoam'))
    expect(inspectCaseReadiness(dir).missing).toEqual(['0/T', '0/p_rgh', '0/p', 'constant/transportProperties', 'constant/turbulenceProperties', 'constant/g'])
  })
})
