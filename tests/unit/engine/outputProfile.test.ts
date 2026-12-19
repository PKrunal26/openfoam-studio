import fs from 'fs'
import os from 'os'
import path from 'path'
import { describe, expect, it } from 'vitest'
import { outputProfile } from '../../../core/run/outputProfile.js'
import { evaluateRunEvidence } from '../../../core/run/runEvidence.js'
import { validateWrittenFields } from '../../../core/postprocess/fieldValidation.js'

const cd = (app: string) => `application ${app};\nstartTime 0;\nendTime 1;\ndeltaT 1;\n`
const field = (cls: string, value: string) => `FoamFile { class ${cls}; }\ninternalField uniform ${value};\nboundaryField { }\n`

describe('what a finished run must have written, per solver', () => {
  it('potentialFoam solves once and writes at the start time', () => {
    expect(outputProfile(cd('potentialFoam'))).toEqual({ oneShot: true, requiredFields: ['U'] })
    const log = 'Calculating potential flow\nGAMG:  Solving for Phi, Initial residual = 1, Final residual = 1e-7, No Iterations 9\nExecutionTime = 0.1 s\n\nEnd\n'
    const evidence = evaluateRunEvidence(log, cd('potentialFoam'), { oneShot: true })
    expect(evidence).toMatchObject({ ok: true, completed: true, finalTime: 0 })
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ofs-pot-'))
    fs.mkdirSync(path.join(dir, '0'))
    fs.writeFileSync(path.join(dir, '0', 'U'), field('volVectorField', '(1 0 0)'))
    expect(validateWrittenFields(dir, { startTime: 0, requiredFields: ['U'], atStart: true })).toMatchObject({ ok: true, time: 0 })
    fs.rmSync(dir, { recursive: true, force: true })
  })
  it('scalarTransportFoam writes U and T, no pressure', () => {
    expect(outputProfile(cd('scalarTransportFoam'))).toEqual({ oneShot: false, requiredFields: ['U', 'T'] })
  })
  it('other solvers keep the default check', () => {
    expect(outputProfile(cd('icoFoam'))).toEqual({ oneShot: false })
    expect(outputProfile('solver incompressibleFluid;\n')).toEqual({ oneShot: false })
  })
  it('a one-shot run without its End marker still fails', () => {
    expect(evaluateRunEvidence('Calculating potential flow\n', cd('potentialFoam'), { oneShot: true }).ok).toBe(false)
  })
})
