import { describe, expect, it } from 'vitest'
import { EXAMPLES, createArgs, projectName } from '../../../renderer/lib/newProject'
import { usesShapeBuilder } from '../../../renderer/lib/newProject'
import { createCaseModel } from '../../../core/caseModel/caseModel.js'

describe('projectName', () => {
  it('keeps a typed name', () => {
    expect(projectName('  Pipe bend  ', 'whatever')).toBe('Pipe bend')
  })

  it('derives a short name from the description at a word boundary', () => {
    const name = projectName('', 'Water at 2 m/s through a 90 degree pipe bend, 50 mm diameter, turbulent, steady')
    expect(name.length).toBeLessThanOrEqual(48)
    expect(name.startsWith('Water at 2 m/s through a 90 degree pipe bend')).toBe(true)
    expect(name.endsWith(' ')).toBe(false)
  })

  it('stops at the first sentence', () => {
    expect(projectName('', 'Air over a cube. Make it turbulent.')).toBe('Air over a cube')
  })

  it('falls back when there is nothing to go on', () => {
    expect(projectName('', '   ')).toBe('Untitled simulation')
  })
})

describe('createArgs', () => {
  it('sends a described project with its prompt and no scenario', () => {
    expect(createArgs('describe', '', 'Air over a cube')).toEqual({ name: 'Air over a cube', prompt: 'Air over a cube' })
  })

  it('sends an example as its scenario, named after it unless renamed', () => {
    expect(createArgs('teaching-cavity', '', '')).toEqual({ name: 'Lid-driven cavity', prompt: '', scenario: 'teaching-cavity' })
    expect(createArgs('dam-break', 'My tank', '')).toEqual({ name: 'My tank', prompt: '', scenario: 'dam-break' })
  })
})

describe('EXAMPLES', () => {
  it('offers only the scenarios that run end to end', () => {
    expect(EXAMPLES.map((e) => e.id)).toEqual(['teaching-cavity', 'dam-break'])
  })
})

describe('usesShapeBuilder', () => {
  it('is on for wind-tunnel and pipe cases, off for box cases', () => {
    expect(usesShapeBuilder(createCaseModel('external-aero', 'a'))).toBe(true)
    expect(usesShapeBuilder(createCaseModel('pipe-flow', 'a'))).toBe(true)
    expect(usesShapeBuilder(createCaseModel('teaching-cavity', 'a'))).toBe(false)
    expect(usesShapeBuilder(createCaseModel('dam-break', 'a'))).toBe(false)
    expect(usesShapeBuilder(null)).toBe(false)
  })
})
