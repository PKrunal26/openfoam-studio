import { describe, expect, it } from 'vitest'
import { createCaseModel } from '../../../core/caseModel/caseModel.js'
import { buildRunReport, finalResiduals, parseForceCoeffs } from '../../../core/report/runReport.js'

const COEFFS = `# Force and moment coefficients
# CofR          : (0 0 0.5)
#
# Time          \tCd              \tCd(f)           \tCd(r)           \tCl              \tCl(f)
99              \t1.30095395e+00\t6.46817346e-01\t6.54136609e-01\t5.14304065e-01\t2.62123221e-01
100             \t1.30124043e+00\t6.47142006e-01\t6.54098423e-01\t5.13911271e-01\t2.62292701e-01
`
const LOG = `Time = 1
smoothSolver:  Solving for Ux, Initial residual = 0.5, Final residual = 0.01, No Iterations 3
GAMG:  Solving for p, Initial residual = 0.9, Final residual = 0.01, No Iterations 2
Time = 2
smoothSolver:  Solving for Ux, Initial residual = 0.0008, Final residual = 4e-05, No Iterations 3
GAMG:  Solving for p, Initial residual = 0.0003, Final residual = 1e-05, No Iterations 2
End
`

describe('run report', () => {
  it('reads the last force coefficients by column name', () => {
    expect(parseForceCoeffs(COEFFS)).toEqual({ time: 100, values: { Cd: 1.30124043, 'Cd(f)': 0.647142006, 'Cd(r)': 0.654098423, Cl: 0.513911271, 'Cl(f)': 0.262292701 } })
    expect(parseForceCoeffs('')).toBeNull()
  })

  it('keeps the last initial residual of each field', () => {
    expect(finalResiduals(LOG)).toEqual({ Ux: 0.0008, p: 0.0003 })
  })

  it('writes a self-contained HTML report with the setup, checks, residuals and drag', () => {
    const model = createCaseModel('external-aero', 'Car <test>')
    const html = buildRunReport({
      projectName: 'Car <test>', model, log: LOG, forceCoeffs: COEFFS,
      run: { id: 'r1', startedAt: '2026-12-16T10:00:00Z', finishedAt: '2026-12-16T10:00:07Z', status: 'success', exits: [{ cmd: 'blockMesh', code: 0 }], image: 'openfoam-app v2606',
        validation: { meshChecked: true, solverCompleted: true, finiteFields: true, finalTime: 100, requestedEndTime: 100 } },
    })
    expect(html).toMatch(/^<!DOCTYPE html>/)
    expect(html).toContain('Car &lt;test&gt;')
    expect(html).not.toContain('Car <test>')
    expect(html).toMatch(/Reynolds number[\s\S]*666[,\s]?667/)
    expect(html).toMatch(/Drag coefficient[\s\S]*1\.301/)
    expect(html).toMatch(/Mesh checked[\s\S]*Yes/)
    expect(html).toMatch(/Ux[\s\S]*8(\.0+)?e-4/)
    expect(html).toContain('openfoam-app v2606')
  })
})
