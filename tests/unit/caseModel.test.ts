import { describe, expect, it } from 'vitest'
import { SCENARIOS, createCaseModel, parseCaseModel, reynoldsNumber, validateCaseModel } from '../../core/caseModel/caseModel.js'

describe('Case Model', () => {
  it('offers the phase-1 scenarios plus the phase-6 dam break', () => {
    expect(SCENARIOS.map((s) => s.id)).toEqual(['external-aero', 'pipe-flow', 'teaching-cavity', 'dam-break'])
  })

  it('creates a valid model for every scenario', () => {
    for (const scenario of SCENARIOS) {
      const model = createCaseModel(scenario.id, 'Test')
      expect(model.version).toBe(1)
      expect(model.scenario).toBe(scenario.id)
      expect(validateCaseModel(model)).toEqual([])
    }
  })

  it('computes the Reynolds number from speed, length and viscosity', () => {
    const model = createCaseModel('teaching-cavity', 'Cavity')
    // cavity defaults: U = 1 m/s, L = 0.1 m, nu = 0.001 m²/s → Re = 100
    expect(reynoldsNumber(model)).toBeCloseTo(100)
  })

  it('reports out-of-range values with the field they belong to', () => {
    const model = createCaseModel('external-aero', 'Car')
    model.flow.speed = -3
    model.run.endTime = 0
    const issues = validateCaseModel(model)
    expect(issues.map((i) => i.path)).toEqual(['flow.speed', 'run.endTime'])
  })

  it('round-trips through JSON and rejects unknown versions', () => {
    const model = createCaseModel('pipe-flow', 'Pipe')
    expect(parseCaseModel(JSON.parse(JSON.stringify(model)))).toEqual(model)
    expect(() => parseCaseModel({ ...model, version: 99 })).toThrow(/version/)
  })
})
