import { describe, expect, it } from 'vitest'
import { createCaseModel } from '../../core/caseModel/caseModel.js'
import { applyQuickEdit } from '../../core/caseModel/quickEdit.js'
import { compileCase } from '../../core/compiler/compileCase.js'
import { LESSONS } from '../../core/lessons/lessons.js'

describe('guided lessons', () => {
  it.each(LESSONS.map((l) => [l.id, l] as const))('%s sets up a case that compiles', (_id, lesson) => {
    expect(lesson.steps.length).toBeGreaterThan(0)
    const { model, unknown } = applyQuickEdit(createCaseModel(lesson.scenario, lesson.title), lesson.setup)
    expect(unknown).toEqual([])
    expect(() => compileCase(model)).not.toThrow()
  })
})
