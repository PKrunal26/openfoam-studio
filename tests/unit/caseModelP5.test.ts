import { describe, expect, it } from 'vitest'
import { createCaseModel } from '../../core/caseModel/caseModel.js'
import { partBounds } from '../../core/caseModel/geometry.js'
import { LIBRARY, addLibraryItem } from '../../core/caseModel/library.js'
import { applyQuickEdit } from '../../core/caseModel/quickEdit.js'
import { compileCase } from '../../core/compiler/compileCase.js'

describe('parts library', () => {
  it('offers ready-made bodies built from simple parts', () => {
    expect(LIBRARY.map((i) => i.id)).toEqual(expect.arrayContaining(['car', 'building', 'cyclist', 'drone-arm']))
  })

  it('adds a car that sits on the ground, scaled to the reference length', () => {
    const model = createCaseModel('external-aero', 'A')
    model.flow.referenceLength = 4
    const { model: next, ids } = addLibraryItem(model, 'car')
    expect(ids.length).toBeGreaterThanOrEqual(4)
    const added = next.geometry.parts.filter((p) => ids.includes(p.id))
    const minZ = Math.min(...added.map((p) => partBounds(p).min[2]))
    const length = Math.max(...added.map((p) => partBounds(p).max[0])) - Math.min(...added.map((p) => partBounds(p).min[0]))
    expect(minZ).toBeCloseTo(0, 6)
    expect(length).toBeCloseTo(4, 1)
    expect(new Set(added.map((p) => p.name)).size).toBe(added.length)
    expect(model.geometry.parts).toHaveLength(0)
  })

  it('refuses an unknown item', () => {
    expect(() => addLibraryItem(createCaseModel('external-aero', 'A'), 'rocket')).toThrow(/Unknown/)
  })
})

describe('heat and dye', () => {
  const withCar = () => addLibraryItem(createCaseModel('external-aero', 'A'), 'car').model

  it('compiles a hot body as a passive temperature field', () => {
    const model = withCar()
    model.physics.scalar = { kind: 'heat', ambient: 20, source: 80 }
    const out = compileCase(model)!
    expect(out.files['0/T']).toMatch(/internalField\s+uniform 20;/)
    expect(out.files['0/T']).toMatch(/"body\.\*"\s*\{\s*type\s+fixedValue;\s*value\s+uniform 80;/)
    expect(out.files['system/controlDict']).toMatch(/type\s+scalarTransport;[\s\S]*field\s+T;/)
    expect(out.files['system/fvSolution']).toMatch(/"\(U\|k\|omega\|T\)"/)
  })

  it('compiles dye released from the body as a tracer', () => {
    const model = withCar()
    model.physics.scalar = { kind: 'dye', ambient: 0, source: 1 }
    const out = compileCase(model)!
    expect(out.files['0/dye']).toBeTruthy()
    expect(out.files['system/fvSchemes']).toMatch(/div\(phi,dye\)/)
  })
})

describe('quick edits', () => {
  it('changes speed, fluid, mesh, turbulence and iterations from plain words', () => {
    const model = createCaseModel('external-aero', 'A')
    const { model: next, changes, unknown } = applyQuickEdit(model, 'set the speed to 25 m/s, use water, finer mesh, laminar, run 800 iterations')
    expect(next.flow.speed).toBe(25)
    expect(next.fluid.kinematicViscosity).toBe(1e-6)
    expect(next.mesh.fineness).toBe('fine')
    expect(next.physics.turbulence).toBe('laminar')
    expect(next.run.endTime).toBe(800)
    expect(changes).toHaveLength(5)
    expect(unknown).toEqual([])
    expect(model.flow.speed).toBe(10)
  })

  it('adds library items and heat, and reports what it did not understand', () => {
    const { model, changes, unknown } = applyQuickEdit(createCaseModel('external-aero', 'A'), 'add a car; heat the body to 90 °C; make it purple')
    expect(model.geometry.parts.length).toBeGreaterThanOrEqual(4)
    expect(model.physics.scalar).toEqual({ kind: 'heat', ambient: 20, source: 90 })
    expect(changes).toHaveLength(2)
    expect(unknown).toEqual(['make it purple'])
  })
})
