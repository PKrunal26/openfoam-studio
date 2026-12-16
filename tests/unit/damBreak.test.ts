import fs from 'fs'
import path from 'path'
import { describe, expect, it } from 'vitest'
import { createCaseModel, scenarioById } from '../../core/caseModel/caseModel.js'
import { starterFor } from '../../core/caseModel/starters.js'
import { compileCase } from '../../core/compiler/compileCase.js'
import { buildRunCommands } from '../../core/run/buildRunCommands.js'
import { assertCaseExecutionPolicy } from '../../core/run/casePolicy.js'
import { inspectCaseReadiness } from '../../core/run/validateCase.js'

const starters = path.join(__dirname, '..', '..', 'demo', 'starters')

describe('dam break scenario (phase 6)', () => {
  it('is a water, laminar, transient scenario run from its bundled ESI starter', () => {
    const model = createCaseModel('dam-break', 'Dam')
    expect(scenarioById('dam-break')?.title).toMatch(/dam/i)
    expect(model.fluid.name).toMatch(/Water/)
    expect(model.physics).toMatchObject({ turbulence: 'laminar', timeMode: 'transient' })
    expect(compileCase(model)).toBeNull()
  })

  it('picks a starter per scenario and engine', () => {
    expect(starterFor('dam-break', true)).toBe('esi-dambreak')
    expect(starterFor('teaching-cavity', true)).toBe('esi-cavity')
    expect(starterFor('teaching-cavity', false)).toBe('cavity')
    expect(starterFor('external-aero', true)).toBe('esi-cavity')
  })

  it('ships an interFoam starter that passes policy and readiness and runs setFields', () => {
    const dir = path.join(starters, 'esi-dambreak')
    expect(() => assertCaseExecutionPolicy(dir)).not.toThrow()
    expect(inspectCaseReadiness(dir)).toMatchObject({ ok: true, solver: 'interFoam' })
    expect(buildRunCommands(dir).map((c) => c.cmd)).toContain('setFields')
    expect(fs.existsSync(path.join(dir, '0', 'alpha.water'))).toBe(true)
  })
})
