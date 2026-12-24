import { describe, expect, it } from 'vitest'
import { snapToZero } from '../../../classroom/web/src/viewer/range'
import { progressTone } from '../../../classroom/web/src/pages/progress'

describe('snapToZero', () => {
  it('turns solver noise next to a real range into a plain zero', () => {
    expect(snapToZero(-3.471e-19, [-3.471e-19, 1])).toBe(0)
  })
  it('keeps small values that are the size of the field itself', () => {
    expect(snapToZero(2e-7, [2e-7, 5e-7])).toBe(2e-7)
  })
  it('leaves a constant field alone', () => {
    expect(snapToZero(300, [300, 300])).toBe(300)
    expect(snapToZero(1e-9, [1e-9, 1e-9])).toBe(1e-9)
  })
})

describe('progressTone', () => {
  it('is only green once something was solved', () => {
    expect(progressTone({ runs: 1, succeeded: 1 })).toBe('solved')
    expect(progressTone({ runs: 1, succeeded: 0 })).toBe('unsolved')
    expect(progressTone({ runs: 0, succeeded: 0 })).toBe('open')
  })
})
