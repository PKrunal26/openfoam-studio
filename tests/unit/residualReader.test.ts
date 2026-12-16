import { describe, expect, it } from 'vitest'
import { createResidualReader as serverReader } from '../../core/agent/ResidualParser'
import { createResidualReader as rendererReader, parseResidualsFromLog } from '../../renderer/lib/residuals'

// Two PIMPLE time steps: p is solved once per corrector, and the second solve
// starts from a residual three orders smaller.
const LOG = [
  'Time = 0.02s',
  'smoothSolver:  Solving for Ux, Initial residual = 1, Final residual = 1e-06, No Iterations 3',
  'smoothSolver:  Solving for Uy, Initial residual = 1, Final residual = 1e-06, No Iterations 3',
  'GAMG:  Solving for p, Initial residual = 0.5, Final residual = 0.001, No Iterations 9',
  'time step continuity errors : sum local = 1e-05',
  'GAMG:  Solving for p, Initial residual = 0.0004, Final residual = 1e-07, No Iterations 12',
  'Time = 0.04s',
  'smoothSolver:  Solving for Ux, Initial residual = 0.2, Final residual = 1e-07, No Iterations 3',
  'smoothSolver:  Solving for alpha.water, Initial residual = 0.01, Final residual = 1e-09, No Iterations 1',
  'GAMG:  Solving for p, Initial residual = 0.1, Final residual = 0.0001, No Iterations 8',
  'GAMG:  Solving for p, Initial residual = 0.00002, Final residual = 1e-08, No Iterations 10',
]

const EXPECTED = [
  { field: 'Ux', iteration: 1, value: 1 },
  { field: 'Uy', iteration: 1, value: 1 },
  { field: 'p', iteration: 1, value: 0.5 },
  { field: 'Ux', iteration: 2, value: 0.2 },
  { field: 'alpha.water', iteration: 2, value: 0.01 },
  { field: 'p', iteration: 2, value: 0.1 },
]

describe.each([
  ['server', serverReader],
  ['renderer', rendererReader],
])('%s residual reader', (_name, createReader) => {
  it('keeps the first initial residual of each field per time step', () => {
    const read = createReader()
    expect(LOG.map(read).filter(Boolean)).toEqual(EXPECTED)
  })
})

describe('parseResidualsFromLog', () => {
  it('reads a stored log with the same rule as the live stream', () => {
    expect(parseResidualsFromLog(LOG)).toEqual(EXPECTED)
  })
})
