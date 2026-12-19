import fs from 'fs'
import os from 'os'
import path from 'path'
import { describe, expect, it } from 'vitest'
import { chooseEngine, engineInfo, resolveEngineKind } from '../../../core/engine/engine.js'
import { createRustExecutor, findRustEngine, rustCommandFor, rustPreflight, engineRefusalMessage, engineRefusalIn, skippedFunctionObjectsNote } from '../../../core/engine/rustEngine.js'
import { starterFor } from '../../../core/caseModel/starters.js'

/** A stand-in engine: a Node script that speaks the JSON-lines protocol. */
function fakeEngine(body: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ofs-fake-engine-'))
  const file = path.join(dir, 'foam-engine')
  fs.writeFileSync(file, `#!/usr/bin/env node\nconst out = o => process.stdout.write(JSON.stringify(o) + '\\n')\nconst args = process.argv.slice(2)\n${body}\n`)
  fs.chmodSync(file, 0o755)
  return file
}

describe('rustCommandFor', () => {
  it('maps the pipeline commands onto engine commands with the real case folder', () => {
    expect(rustCommandFor('blockMesh', ['-case', '/cavity'], '/p/case')).toEqual(['mesh', '-case', '/p/case', '--json'])
    expect(rustCommandFor('checkMesh', ['-case', '/cavity'], '/p/case')).toEqual(['check', '-case', '/p/case', '--json'])
    const run = ['run', '-case', '/p/case', '--json', '-noFunctionObjects']
    expect(rustCommandFor('foamRun', ['-case', '/cavity'], '/p/case')).toEqual(run)
    for (const solver of ['icoFoam', 'simpleFoam', 'pimpleFoam', 'interFoam', 'scalarTransportFoam', 'potentialFoam', 'buoyantBoussinesqPimpleFoam']) {
      expect(rustCommandFor(solver, ['-case', '/cavity'], '/p/case')).toEqual(run)
    }
    expect(rustCommandFor('setFields', ['-case', '/damBreak'], '/p/case')).toEqual(['setfields', '-case', '/p/case', '--json'])
    expect(rustCommandFor('foamToVTK', ['-case', '/cavity', '-ascii', '-useTimeName', '-fields', '(U p k)'], '/p/case')).toEqual(['vtk', '-case', '/p/case', '--json', '-fields', 'U,p,k'])
  })

  it('refuses commands the built-in engine does not have, by name', () => {
    expect(() => rustCommandFor('snappyHexMesh', [], '/p')).toThrow(/snappyHexMesh is not available in the built-in engine/)
    expect(() => rustCommandFor('rhoPimpleFoam', [], '/p')).toThrow(/rhoPimpleFoam is not available[\s\S]*interFoam/)
  })
})

describe('skippedFunctionObjectsNote', () => {
  it('turns the engine log line into a plain note naming what did not run', () => {
    const note = skippedFunctionObjectsNote(['Solver : interFoam', 'Function objects skipped (-noFunctionObjects): interfaceHeight1 (interfaceHeight), probes (probes)', 'Time = 0.001'])
    expect(note).toMatch(/^Function objects in controlDict were not run/)
    expect(note).toContain('interfaceHeight1 (interfaceHeight), probes (probes)')
    expect(note).toMatch(/solution itself is unaffected/)
  })
  it('is null when nothing was skipped', () => {
    expect(skippedFunctionObjectsNote(['Solver : icoFoam', 'End'])).toBeNull()
  })
})

describe('engine selection', () => {
  it('accepts OFS_ENGINE=rust', () => {
    expect(resolveEngineKind({ OFS_ENGINE: 'rust' })).toBe('rust')
  })
  it('auto runs the built-in engine only, and never falls back to OpenFOAM or the demo', () => {
    expect(chooseEngine({ OFS_ENGINE: 'auto' }, () => true)).toBe('rust')
    expect(() => chooseEngine({ OFS_ENGINE: 'auto' }, () => false)).toThrow(/built-in engine is missing[\s\S]*does not fall back to OpenFOAM/)
  })
  it('describes the built-in engine as a real solve that needs nothing installed', () => {
    const info = engineInfo('rust', '0.1.0')
    expect(info).toMatchObject({ kind: 'rust', simulated: false })
    expect(info.label).toContain('0.1.0')
    for (const name of ["pimpleFoam", "interFoam", "kOmegaSST"]) expect(info.detail).toContain(name)
  })
  it('gives the built-in engine its own cavity starter and the ESI dam break', () => {
    expect(starterFor('teaching-cavity', false, true)).toBe('rust-cavity')
    expect(starterFor(undefined, false, true)).toBe('rust-cavity')
    expect(starterFor('dam-break', false, true)).toBe('esi-dambreak')
  })
})

describe('findRustEngine', () => {
  it('honours OFS_RUST_ENGINE, then the bundled demo/engine binary', () => {
    const bin = fakeEngine('')
    expect(findRustEngine({ env: { OFS_RUST_ENGINE: bin }, appRoot: '/nowhere' })).toBe(bin)
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ofs-root-'))
    fs.mkdirSync(path.join(root, 'demo', 'engine'), { recursive: true })
    const bundled = path.join(root, 'demo', 'engine', process.platform === 'win32' ? 'foam-engine.exe' : 'foam-engine')
    fs.copyFileSync(bin, bundled)
    expect(findRustEngine({ env: {}, appRoot: root })).toBe(bundled)
    expect(findRustEngine({ env: {}, appRoot: '/nowhere' })).toBeNull()
  })
})

describe('createRustExecutor', () => {
  it('streams log lines and returns the exit code', async () => {
    const bin = fakeEngine(`out({type:'hello'}); out({type:'log', line:'Time = 0.005'}); out({type:'step', iteration:1}); out({type:'log', line:'End'}); out({type:'finished', status:'completed'})`)
    const lines: string[] = []
    const events: string[] = []
    const code = await createRustExecutor({ binary: bin })({ command: 'foamRun', args: ['-case', '/cavity'], caseDir: os.tmpdir(), onLine: l => lines.push(l), onEvent: e => events.push(e.type) })
    expect(code).toBe(0)
    expect(lines).toEqual(['Time = 0.005', 'End'])
    expect(events).toEqual(['hello', 'log', 'step', 'log', 'finished'])
  })

  it('turns a failure into an OpenFOAM-style fatal error the diagnosis understands', async () => {
    const bin = fakeEngine(`out({type:'finished', status:'failed', message:'divSchemes: scheme X is not supported'}); process.exit(1)`)
    const lines: string[] = []
    const code = await createRustExecutor({ binary: bin })({ command: 'foamRun', args: [], caseDir: os.tmpdir(), onLine: l => lines.push(l) })
    expect(code).toBe(1)
    expect(lines.join('\n')).toMatch(/FOAM FATAL ERROR[\s\S]*divSchemes: scheme X is not supported/)
  })

  it('asks the engine to stop on abort and rejects with the abort reason', async () => {
    const bin = fakeEngine(`out({type:'started'}); process.stdin.on('data', d => { if (String(d).includes('stop')) { out({type:'log', line:'Stopped on request'}); out({type:'finished', status:'stopped'}); process.exit(0) } }); setInterval(() => {}, 1000)`)
    const lines: string[] = []
    const controller = new AbortController()
    const run = createRustExecutor({ binary: bin })({ command: 'foamRun', args: [], caseDir: os.tmpdir(), signal: controller.signal, onLine: l => lines.push(l), onEvent: e => { if (e.type === 'started') controller.abort(new Error('user stop')) } })
    await expect(run).rejects.toThrow('user stop')
    expect(lines).toContain('Stopped on request')
  })

  it('refuses unsupported commands without starting the engine', async () => {
    await expect(createRustExecutor({ binary: '/does/not/exist' })({ command: 'snappyHexMesh', args: [], caseDir: os.tmpdir(), onLine: () => {} })).rejects.toThrow(/snappyHexMesh is not available/)
  })
})

describe('rustPreflight', () => {
  const caseDir = '/p/case'
  it('accepts a case the engine can run', () => {
    const bin = fakeEngine(`out({ type: 'info', application: 'icoFoam' }); out({ type: 'finished', status: 'ok' })`)
    expect(rustPreflight(bin, caseDir, ['blockMesh', 'checkMesh', 'foamToVTK', 'foamRun'])).toEqual({ ok: true })
  })
  it('refuses a pipeline step the engine does not have, in plain words', () => {
    const bin = fakeEngine(`out({ type: 'finished', status: 'ok' })`)
    const result = rustPreflight(bin, caseDir, ['blockMesh', 'snappyHexMesh', 'foamRun'])
    expect(result.ok).toBe(false)
    expect(result.ok === false && result.reason).toMatch(/snappyHexMesh is not available in the built-in engine/)
  })
  it('refuses a solver the engine reports it cannot run, with its own message', () => {
    const bin = fakeEngine(`out({ type: 'finished', status: 'failed', message: "controlDict: application 'rhoSimpleFoam' is not available in the built-in engine" })`)
    const result = rustPreflight(bin, caseDir, ['blockMesh', 'foamRun'])
    expect(result).toEqual({ ok: false, reason: "controlDict: application 'rhoSimpleFoam' is not available in the built-in engine" })
  })
  it('wraps the reason in a message that says nothing else was run', () => {
    expect(engineRefusalMessage('X is not available')).toMatch(/^The built-in engine can't run this case: X is not available\.[\s\S]*OpenFOAM is not used/)
  })
})

describe('engineRefusalIn', () => {
  it('finds a capability refusal the engine reports while solving', () => {
    const log = ['foam-engine (OpenFOAM Studio Rust solver core 0.1.0)', '', '--> FOAM FATAL ERROR: (foam-engine)',
      '    constant/turbulenceProperties: RAS turbulence is not available for interFoam in the built-in engine yet (laminar only); set simulationType laminar']
    expect(engineRefusalIn(log)).toBe('constant/turbulenceProperties: RAS turbulence is not available for interFoam in the built-in engine yet (laminar only); set simulationType laminar')
    expect(engineRefusalIn(['--> FOAM FATAL ERROR: (foam-engine)', "    curved edges (arc, spline, polyLine, ...) are not supported yet; remove the 'edges' entries"])).toMatch(/^curved edges/)
  })
  it('treats a boundary condition the engine does not have as a refusal, in plain words', () => {
    const log = ['--> FOAM FATAL ERROR: (foam-engine)',
      "    /Users/x/projects/a1/runs/r1/case/0/p_rgh: field 'p_rgh': patch 'atmosphere': unknown boundary condition 'prghTotalPressure'; supported: calculated, empty, totalPressure, zeroGradient"]
    expect(engineRefusalIn(log)).toBe("0/p_rgh: patch 'atmosphere' uses the boundary condition prghTotalPressure, which is not supported by the built-in engine (it has: calculated, empty, totalPressure, zeroGradient)")
  })
  it('leaves ordinary solver failures to diagnosis', () => {
    expect(engineRefusalIn(['--> FOAM FATAL ERROR: (foam-engine)', '    p diverged at t=0.3 (NaN in the pressure solve)'])).toBeNull()
    expect(engineRefusalIn(['Time = 0.1', 'Solving for Ux'])).toBeNull()
  })
  it('says the run stopped when the refusal came part-way', () => {
    expect(engineRefusalMessage('RAS is not available', 'during')).toMatch(/^The built-in engine can't run this case: RAS is not available\. The run stopped there[\s\S]*OpenFOAM is not used/)
  })
})
