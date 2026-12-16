import fs from 'fs'
import os from 'os'
import path from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createCaseModel } from '../../../core/caseModel/caseModel.js'
import { addPart } from '../../../core/caseModel/geometry.js'
import { compileCase, writeCompiledCase } from '../../../core/compiler/compileCase.js'
import { buildRunCommands } from '../../../core/run/buildRunCommands.js'
import { inspectCaseReadiness } from '../../../core/run/validateCase.js'

let dir: string
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ofs-compiled-')) })
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }) })

describe('compiled cases in the run pipeline', () => {
  it('cuts the shape out with snappyHexMesh right after blockMesh', () => {
    writeCompiledCase(dir, compileCase(addPart(createCaseModel('external-aero', 'A'), 'box').model)!)
    const cmds = buildRunCommands(dir).map((c) => [c.cmd, ...c.args.filter((a) => a !== '-case' && a !== '/cavity')].join(' '))
    expect(cmds.slice(0, 3)).toEqual(['blockMesh', 'snappyHexMesh -overwrite', 'checkMesh'])
    expect(buildRunCommands(dir, { stage: 'mesh' }).map((c) => c.cmd)).toEqual(['blockMesh', 'snappyHexMesh', 'checkMesh', 'foamToVTK'])
  })

  it('passes the readiness gate as a simpleFoam case, turbulent or laminar', () => {
    const model = addPart(createCaseModel('external-aero', 'A'), 'sphere').model
    writeCompiledCase(dir, compileCase(model)!)
    expect(inspectCaseReadiness(dir)).toMatchObject({ ok: true, solver: 'simpleFoam' })
    model.physics.turbulence = 'laminar'
    writeCompiledCase(dir, compileCase(model)!)
    expect(inspectCaseReadiness(dir)).toMatchObject({ ok: true, solver: 'simpleFoam' })
    expect(fs.existsSync(path.join(dir, '0', 'k'))).toBe(false)
  })

  it('reports a missing turbulenceProperties for simpleFoam', () => {
    writeCompiledCase(dir, compileCase(addPart(createCaseModel('external-aero', 'A'), 'box').model)!)
    fs.rmSync(path.join(dir, 'constant', 'turbulenceProperties'))
    expect(inspectCaseReadiness(dir).missing).toContain('constant/turbulenceProperties')
  })
})
