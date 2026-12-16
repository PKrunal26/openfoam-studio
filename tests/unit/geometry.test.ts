import { describe, expect, it } from 'vitest'
import { createCaseModel, validateCaseModel } from '../../core/caseModel/caseModel.js'
import { addPart, partBounds, partsBounds, removePart, updatePart, windTunnel } from '../../core/caseModel/geometry.js'

const aero = () => createCaseModel('external-aero', 'Car')

describe('geometry parts', () => {
  it('adds a part sized from the reference length, with a unique id and name', () => {
    const one = addPart(aero(), 'box')
    const two = addPart(one.model, 'box')
    expect(one.model.geometry.parts).toHaveLength(1)
    expect(one.part.size).toEqual([1, 1, 1])
    expect(one.part.name).toBe('Box 1')
    expect(two.part.name).toBe('Box 2')
    expect(two.part.id).not.toBe(one.part.id)
    expect(two.model.geometry.parts).toHaveLength(2)
  })

  it('sits new parts on the ground and does not change the input model', () => {
    const model = aero()
    const { part } = addPart(model, 'sphere')
    expect(part.position[2]).toBeCloseTo(part.size[2] / 2)
    expect(model.geometry.parts).toHaveLength(0)
  })

  it('updates and removes a part by id', () => {
    const { model, part } = addPart(aero(), 'cylinder')
    const moved = updatePart(model, part.id, { position: [2, 0, 0.5], hole: true })
    expect(moved.geometry.parts[0].position).toEqual([2, 0, 0.5])
    expect(moved.geometry.parts[0].hole).toBe(true)
    expect(model.geometry.parts[0].position).not.toEqual([2, 0, 0.5])
    expect(removePart(moved, part.id).geometry.parts).toHaveLength(0)
  })

  it('throws for an unknown part id', () => {
    expect(() => updatePart(aero(), 'nope', { hole: true })).toThrow(/part/)
  })

  it('rejects a non-positive size through validation', () => {
    const { model, part } = addPart(aero(), 'box')
    const bad = updatePart(model, part.id, { size: [1, 0, 1] })
    expect(validateCaseModel(bad).map((i) => i.path)).toContain(`geometry.parts.${part.id}.size`)
  })
})

describe('bounds', () => {
  it('is the box itself without rotation', () => {
    const b = partBounds({ id: 'a', kind: 'box', name: 'A', position: [1, 2, 3], size: [2, 4, 6], hole: false })
    expect(b.min).toEqual([0, 0, 0])
    expect(b.max).toEqual([2, 4, 6])
  })

  it('grows to hold a part turned 90° about z', () => {
    const b = partBounds({ id: 'a', kind: 'box', name: 'A', position: [0, 0, 0], size: [4, 2, 2], hole: false, rotation: [0, 0, 90] })
    expect(b.max[0]).toBeCloseTo(1)
    expect(b.max[1]).toBeCloseTo(2)
  })

  it('ignores holes and returns null with no solid parts', () => {
    const hole = { id: 'h', kind: 'box' as const, name: 'H', position: [9, 9, 9] as [number, number, number], size: [1, 1, 1] as [number, number, number], hole: true }
    expect(partsBounds([hole])).toBeNull()
  })
})

describe('wind tunnel', () => {
  it('surrounds the parts: 3 lengths upstream, 8 downstream, 3 to the sides and above, from the ground', () => {
    let { model, part } = addPart(aero(), 'box')
    model = updatePart(model, part.id, { position: [0, 0, 0.5], size: [2, 1, 1] })
    const t = windTunnel(model)
    // L is the largest part extent: 2
    expect(t.min).toEqual([-1 - 6, -0.5 - 6, 0])
    expect(t.max).toEqual([1 + 16, 0.5 + 6, 1 + 6])
    expect(t.length).toBe(2)
  })

  it('falls back to a tunnel around the reference length when empty', () => {
    const t = windTunnel(aero())
    expect(t.length).toBe(1)
    expect(t.min[0]).toBeLessThan(0)
    expect(t.max[0]).toBeGreaterThan(t.max[1])
  })
})
