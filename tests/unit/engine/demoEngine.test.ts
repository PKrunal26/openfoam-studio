import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { demoSolverLog } from '../../../core/engine/demoLog.js'
import { createDemoExecutor } from '../../../core/engine/demoExecutor.js'
import { resolveEngineKind } from '../../../core/engine/engine.js'
import { createResidualReader } from '../../../core/agent/ResidualParser.js'
import { evaluateRunEvidence } from '../../../core/run/runEvidence.js'
import { meshCheckPassed } from '../../../core/docker/CommandRunner.js'
import { validateWrittenFields } from '../../../core/postprocess/fieldValidation.js'

const REFERENCE = path.join(process.cwd(), 'demo', 'starters', 'solved-cavity')
const CONTROL = 'startTime 0;\nendTime 10;\ndeltaT 0.005;\n'
const tmp: string[] = []
afterEach(() => { for (const dir of tmp.splice(0)) fs.rmSync(dir, { recursive: true, force: true }) })

function scratchCase(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ofs-demo-'))
  tmp.push(dir)
  for (const sub of ['0', 'system', 'constant']) fs.cpSync(path.join(REFERENCE, sub), path.join(dir, sub), { recursive: true })
  return dir
}

describe('demoSolverLog', () => {
  it('produces a log the run-evidence check accepts as a completed run', () => {
    const log = demoSolverLog({ startTime: 0, endTime: 10, steps: 40 }).join('\n')
    const evidence = evaluateRunEvidence(log, CONTROL)
    expect(evidence.completed).toBe(true)
    expect(evidence.finalTime).toBe(10)
    expect(evidence.issues).toEqual([])
  })

  it('emits residuals that fall over the run, one point per field per step', () => {
    const read = createResidualReader()
    const points = demoSolverLog({ startTime: 0, endTime: 10, steps: 40 }).map(read).filter((p) => p !== null)
    const ux = points.filter((p) => p!.field === 'Ux').map((p) => p!.value)
    expect(ux).toHaveLength(40)
    expect(ux[ux.length - 1]!).toBeLessThan(ux[0]! / 100)
    expect(new Set(points.map((p) => p!.field))).toEqual(new Set(['Ux', 'Uy', 'p']))
  })
})

describe('createDemoExecutor', () => {
  const run = async (exec: ReturnType<typeof createDemoExecutor>, command: string, caseDir: string, signal?: AbortSignal) => {
    const lines: string[] = []
    const code = await exec({ command, args: [], caseDir, onLine: (line) => lines.push(line), ...(signal ? { signal } : {}) })
    return { code, log: lines.join('\n') }
  }

  it('passes the mesh check like a real checkMesh', async () => {
    const exec = createDemoExecutor({ referenceDir: REFERENCE, stepDelayMs: 0 })
    const { code, log } = await run(exec, 'checkMesh', scratchCase())
    expect(meshCheckPassed(code, log)).toBe(true)
  })

  it('solves: writes a final time whose fields pass validation', async () => {
    const exec = createDemoExecutor({ referenceDir: REFERENCE, stepDelayMs: 0 })
    const caseDir = scratchCase()
    const { code, log } = await run(exec, 'foamRun', caseDir)
    expect(code).toBe(0)
    const control = fs.readFileSync(path.join(caseDir, 'system', 'controlDict'), 'utf8')
    expect(evaluateRunEvidence(log, control).ok).toBe(true)
    expect(validateWrittenFields(caseDir, { startTime: 0 }).ok).toBe(true)
  })

  it('exports the reference VTK files for the Results tab', async () => {
    const exec = createDemoExecutor({ referenceDir: REFERENCE, stepDelayMs: 0 })
    const caseDir = scratchCase()
    expect((await run(exec, 'foamToVTK', caseDir)).code).toBe(0)
    expect(fs.existsSync(path.join(caseDir, 'VTK', 'cavity_10.vtk'))).toBe(true)
  })

  it('stops when the run is aborted', async () => {
    const exec = createDemoExecutor({ referenceDir: REFERENCE, stepDelayMs: 20 })
    const controller = new AbortController()
    setTimeout(() => controller.abort(new Error('Stopped by user')), 30)
    await expect(run(exec, 'foamRun', scratchCase(), controller.signal)).rejects.toThrow('Stopped by user')
  })
})

describe('resolveEngineKind', () => {
  it('defaults to the demo engine and accepts docker explicitly', () => {
    expect(resolveEngineKind({})).toBe('demo')
    expect(resolveEngineKind({ OFS_ENGINE: 'docker' })).toBe('docker')
    expect(() => resolveEngineKind({ OFS_ENGINE: 'warp' })).toThrow(/OFS_ENGINE/)
  })
})
