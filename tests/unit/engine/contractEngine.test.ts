import fs from 'fs'
import os from 'os'
import path from 'path'
import { describe, expect, it } from 'vitest'
import { connectEngine, EngineApiError, EngineUnavailableError } from '../../../core/engine/engineClient.js'
import { createContractExecutor } from '../../../core/engine/contractExecutor.js'
import { meshCheckPassed } from '../../../core/docker/CommandRunner.js'
import { createRustExecutor, engineRefusalIn } from '../../../core/engine/rustEngine.js'
import { buildRunCommands } from '../../../core/run/buildRunCommands.js'
import { spawnSync } from 'child_process'
import type { Progress } from '../../../core/engine/api/foam-api.js'

/**
 * A stand-in engine speaking protocol 2. `script` is the body of `answer(req, say)`, called for
 * each request: `say(msg)` writes one server message. Every client line is appended to
 * `<dir>/seen.jsonl` so tests can check what the app asked for.
 */
function fakeEngine(script: string, options: { welcome?: object } = {}): { binary: string; seen: () => any[] } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ofs-contract-engine-'))
  const binary = path.join(dir, 'foam-engine')
  const seen = path.join(dir, 'seen.jsonl')
  const welcome = options.welcome ?? { type: 'welcome', protocol: 2, protocols: [1, 2], engine: '9.9.9', contract: '1.0.0', implemented: ['start_run', 'check_mesh', 'export_results'] }
  fs.writeFileSync(binary, `#!/usr/bin/env node
const fs = require('fs')
const say = o => process.stdout.write(JSON.stringify(o) + '\\n')
if (process.argv[2] !== 'serve') { process.stderr.write('usage: foam-engine <cmd>\\n'); process.exit(2) }
const running = new Map()
function answer(req, say) { ${script} }
require('readline').createInterface({ input: process.stdin }).on('line', line => {
  fs.appendFileSync(${JSON.stringify(seen)}, line + '\\n')
  const msg = JSON.parse(line)
  if (msg.type === 'hello') return say(${JSON.stringify(welcome)})
  if (msg.type === 'cancel') { const r = running.get(msg.id); if (r) r(); return }
  answer(msg, say)
})
`)
  fs.chmodSync(binary, 0o755)
  return { binary, seen: () => fs.existsSync(seen) ? fs.readFileSync(seen, 'utf8').trim().split('\n').map(l => JSON.parse(l)) : [] }
}

const progress = (id: number, event: object) => ({ type: 'progress', id, event })
const reply = (id: number, r: object) => ({ type: 'reply', id, reply: r })
const error = (id: number, code: string, message: string, hint?: string) => ({ type: 'error', id, error: { code, message, ...(hint ? { hint } : {}) } })

describe('engine client (protocol 2)', () => {
  it('says hello, then sends typed requests and hands back progress and the reply', async () => {
    const engine = fakeEngine(`say(${JSON.stringify(progress(1, { event: 'stage_started', stage: 'solve' }))}); say(${JSON.stringify(progress(1, { event: 'log', line: 'Time = 0.1' }))}); say(${JSON.stringify(reply(1, { kind: 'mesh_check', ok: true, cells: 4, maxNonOrthogonality: 0, minVolume: 1, failures: [], warnings: [] }))})`)
    const client = await connectEngine(engine.binary)
    expect(client.engine).toBe('9.9.9')
    expect(client.implemented).toContain('start_run')
    const events: Progress[] = []
    const result = await client.call({ op: 'check_mesh', project: { folder: '/p' } }, { onProgress: e => events.push(e) })
    expect(result.kind).toBe('mesh_check')
    expect(result.cells).toBe(4)
    expect(events.map(e => e.event)).toEqual(['stage_started', 'log'])
    const sent = engine.seen()
    expect(sent[0]).toMatchObject({ type: 'hello', protocols: [2] })
    expect(sent[1]).toEqual({ type: 'request', id: 1, call: { op: 'check_mesh', project: { folder: '/p' } } })
    await client.close()
  })

  it('turns an engine error into an EngineApiError with its code and hint', async () => {
    const engine = fakeEngine(`say(${JSON.stringify(error(1, 'mesh_failed', 'The mesh failed 1 quality check(s)', 'Change the block description'))})`)
    const client = await connectEngine(engine.binary)
    const failure = await client.call({ op: 'check_mesh', project: { folder: '/p' } }).catch(e => e)
    expect(failure).toBeInstanceOf(EngineApiError)
    expect(failure).toMatchObject({ code: 'mesh_failed', message: 'The mesh failed 1 quality check(s)', hint: 'Change the block description' })
    await client.close()
  })

  it('sends cancel when the caller aborts, and still returns the final answer', async () => {
    const engine = fakeEngine(`say(${JSON.stringify(progress(1, { event: 'stage_started', stage: 'solve' }))}); running.set(req.id, () => say(${JSON.stringify(reply(1, { kind: 'run_summary', run: 'r1', outcome: 'stopped', steps: 3, elapsed: 0.1 }))}))`)
    const client = await connectEngine(engine.binary)
    const abort = new AbortController()
    const result = await client.call({ op: 'start_run', project: { folder: '/p' }, options: {} }, { signal: abort.signal, onProgress: () => abort.abort() })
    expect(result).toMatchObject({ kind: 'run_summary', outcome: 'stopped' })
    expect(engine.seen().some(m => m.type === 'cancel' && m.id === 1)).toBe(true)
    await client.close()
  })

  it('fails pending calls in plain words when the engine stops', async () => {
    const engine = fakeEngine(`process.exit(3)`)
    const client = await connectEngine(engine.binary)
    await expect(client.call({ op: 'check_mesh', project: { folder: '/p' } })).rejects.toThrow(/built-in engine stopped unexpectedly/)
  })

  it('reports an engine that does not speak the contract as unavailable', async () => {
    const old = fakeEngine('', { welcome: { type: 'welcome', protocol: 1, protocols: [1], engine: '0.0.1' } })
    await expect(connectEngine(old.binary)).rejects.toBeInstanceOf(EngineUnavailableError)
    // An engine with no serve command at all (older builds) prints usage and exits.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ofs-old-engine-'))
    const binary = path.join(dir, 'foam-engine')
    fs.writeFileSync(binary, '#!/bin/sh\necho "usage: foam-engine <cmd>" >&2\nexit 2\n')
    fs.chmodSync(binary, 0o755)
    await expect(connectEngine(binary)).rejects.toBeInstanceOf(EngineUnavailableError)
  })
})

/** A fake engine that answers each operation the pipeline uses. */
function pipelineEngine(options: { run?: string; check?: string } = {}) {
  return fakeEngine(`
  const id = req.id, call = req.call
  const p = event => say({ type: 'progress', id, event })
  if (call.op === 'start_run' && call.options.stage === 'mesh_only') {
    p({ event: 'stage_started', stage: 'mesh' }); p({ event: 'log', line: 'Creating block mesh from "system/blockMeshDict"' })
    p({ event: 'stage_finished', stage: 'mesh', ok: true })
    p({ event: 'stage_started', stage: 'check_mesh' }); p({ event: 'log', line: 'Mesh OK.' }); p({ event: 'stage_finished', stage: 'check_mesh', ok: true })
    return say({ type: 'reply', id, reply: { kind: 'run_summary', run: 'r', outcome: 'meshed', steps: 0, elapsed: 0 } })
  }
  if (call.op === 'check_mesh') { ${options.check ?? `return say({ type: 'reply', id, reply: { kind: 'mesh_check', ok: true, cells: 400, maxNonOrthogonality: 0, minVolume: 1e-6, failures: [], warnings: [] } })`} }
  if (call.op === 'export_results') {
    p({ event: 'result_ready', fileKind: 'volume_vtk', path: '/p/case/VTK/case_0.vtk', bytes: 10, fields: ['U'] })
    return say({ type: 'reply', id, reply: { kind: 'results', times: ['0'], fields: ['U'], files: [] } })
  }
  if (call.op === 'start_run') { ${options.run ?? `
    p({ event: 'stage_started', stage: 'set_initial_fields' }); p({ event: 'log', line: 'Setting field alpha.water' })
    p({ event: 'stage_started', stage: 'check_mesh' }); p({ event: 'log', line: 'Mesh OK.' })
    p({ event: 'stage_started', stage: 'solve' })
    p({ event: 'solve_started', application: 'icoFoam', steady: false, cells: 400, startTime: 0, endTime: 0.1, timeStep: 0.05, steps: 2 })
    p({ event: 'log', line: 'Time = 0.05' }); p({ event: 'log', line: 'End' })
    return say({ type: 'reply', id, reply: { kind: 'run_summary', run: 'r', outcome: 'completed', steps: 2, elapsed: 0.1 } })`} }
  say({ type: 'error', id, error: { code: 'not_implemented', message: call.op } })
`)
}

async function runCommand(executor: ReturnType<typeof createContractExecutor>, command: string, args: string[], caseDir = '/p/case', signal?: AbortSignal) {
  const lines: string[] = []
  const code = await executor({ command, args, caseDir, onLine: l => lines.push(l), ...(signal ? { signal } : {}) })
  return { code, lines }
}

describe('contract executor (pipeline commands over the contract)', () => {
  it('builds the mesh with a mesh-only run and shows only the mesh lines', async () => {
    const engine = pipelineEngine()
    const execute = createContractExecutor({ binary: engine.binary })
    const { code, lines } = await runCommand(execute, 'blockMesh', ['-case', '/cavity'])
    expect(code).toBe(0)
    expect(lines).toEqual(['Creating block mesh from "system/blockMeshDict"'])
    // A project folder holding case/ is named by the folder, so the engine's log lands in its .ofs/.
    expect(engine.seen().find(m => m.type === 'request')!.call).toEqual({ op: 'start_run', project: { folder: '/p' }, options: { stage: 'mesh_only' } })
  })

  it('checks the mesh and writes the lines the run checks look for', async () => {
    const good = await runCommand(createContractExecutor({ binary: pipelineEngine().binary }), 'checkMesh', ['-case', '/cavity'])
    expect(good.code).toBe(0)
    expect(meshCheckPassed(good.code, good.lines.join('\n'))).toBe(true)
    expect(good.lines.join('\n')).toMatch(/cells:\s+400/)
    const badEngine = pipelineEngine({ check: `return say({ type: 'reply', id, reply: { kind: 'mesh_check', ok: false, cells: 4, maxNonOrthogonality: 80, minVolume: -1, failures: ['negative cell volume'], warnings: ['high non-orthogonality'] } })` })
    const bad = await runCommand(createContractExecutor({ binary: badEngine.binary }), 'checkMesh', [])
    expect(bad.code).toBe(1)
    expect(meshCheckPassed(bad.code, bad.lines.join('\n'))).toBe(false)
    expect(bad.lines).toContain('Failed 1 mesh checks.')
    expect(bad.lines.join('\n')).toContain('negative cell volume')
  })

  it('leaves starting values to the solve, which keeps the mesh and lets the app export', async () => {
    const engine = pipelineEngine()
    const execute = createContractExecutor({ binary: engine.binary, threads: 2 })
    const set = await runCommand(execute, 'setFields', ['-case', '/damBreak'])
    expect(set.code).toBe(0)
    expect(set.lines.join('\n')).toMatch(/set when the solve starts/)
    const run = await runCommand(execute, 'foamRun', ['-case', '/damBreak'])
    expect(run.code).toBe(0)
    // Header like the old engine's, then the solver's own lines; mesh-check lines are not repeated.
    expect(run.lines).toEqual(['Setting field alpha.water', 'Solver : icoFoam', 'Create mesh: 400 cells', '', 'Time = 0.05', 'End'])
    const requests = engine.seen().filter(m => m.type === 'request')
    expect(requests).toHaveLength(1)
    expect(requests[0].call.options).toEqual({ stage: 'solve_only', exportResults: false, threads: 2 })
  })

  it('exports the requested fields for every time', async () => {
    const engine = pipelineEngine()
    const { code, lines } = await runCommand(createContractExecutor({ binary: engine.binary }), 'foamToVTK', ['-case', '/cavity', '-ascii', '-useTimeName', '-fields', '(U p k)'])
    expect(code).toBe(0)
    expect(lines.join('\n')).toContain('/p/case/VTK/case_0.vtk')
    expect(engine.seen().find(m => m.type === 'request')!.call).toEqual({ op: 'export_results', project: { folder: '/p' }, times: [], fields: ['U', 'p', 'k'] })
  })

  it('reports a failed solve the way diagnosis and refusal checks expect', async () => {
    const failing = pipelineEngine({ run: `return say({ type: 'error', id, error: { code: 'run_failed', message: 'Time step continuity errors grew without bound', hint: 'Lower the time step' } })` })
    const failed = await runCommand(createContractExecutor({ binary: failing.binary }), 'foamRun', [])
    expect(failed.code).toBe(1)
    expect(failed.lines.join('\n')).toMatch(/FOAM FATAL ERROR[\s\S]*continuity errors grew without bound/)
    const refusing = pipelineEngine({ run: `return say({ type: 'error', id, error: { code: 'unsupported', message: 'kEpsilon is not supported by the built-in engine' } })` })
    const refused = await runCommand(createContractExecutor({ binary: refusing.binary }), 'foamRun', [])
    expect(refused.code).toBe(1)
    expect(engineRefusalIn(refused.lines)).toMatch(/kEpsilon is not supported/)
  })

  it('stops a run on abort by cancelling it, and rejects like the old engine', async () => {
    const engine = pipelineEngine({ run: `p({ event: 'stage_started', stage: 'solve' }); p({ event: 'log', line: 'Time = 0.05' }); running.set(id, () => say({ type: 'reply', id, reply: { kind: 'run_summary', run: 'r', outcome: 'stopped', steps: 1, elapsed: 0 } }))` })
    const execute = createContractExecutor({ binary: engine.binary })
    const abort = new AbortController()
    const lines: string[] = []
    const result = execute({ command: 'foamRun', args: [], caseDir: '/p/case', signal: abort.signal, onLine: l => { lines.push(l); if (l.startsWith('Time')) abort.abort(new Error('stopped by user')) } })
    await expect(result).rejects.toThrow('stopped by user')
    expect(engine.seen().some(m => m.type === 'cancel')).toBe(true)
  })

  it('refuses commands the engine does not have, by name, before asking it', async () => {
    const engine = pipelineEngine()
    await expect(runCommand(createContractExecutor({ binary: engine.binary }), 'snappyHexMesh', [])).rejects.toThrow(/snappyHexMesh is not available in the built-in engine/)
    expect(engine.seen()).toEqual([])
  })

  it('falls back to the old protocol for an engine without the contract', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ofs-old-engine-'))
    const binary = path.join(dir, 'foam-engine')
    fs.writeFileSync(binary, `#!/usr/bin/env node
const out = o => process.stdout.write(JSON.stringify(o) + '\\n')
if (process.argv[2] === 'serve') { process.stderr.write('unknown command serve\\n'); process.exit(2) }
out({ type: 'log', line: 'old protocol ' + process.argv[2] }); out({ type: 'finished', status: 'ok' })
`)
    fs.chmodSync(binary, 0o755)
    const notes: string[] = []
    const execute = createContractExecutor({ binary, onFallback: reason => notes.push(reason) })
    const { code, lines } = await runCommand(execute, 'blockMesh', [], dir)
    expect(code).toBe(0)
    expect(lines).toEqual(['old protocol mesh'])
    expect(notes).toHaveLength(1)
  })
})

// ── The real engine: the same pipeline through the old protocol and the contract gives the same fields.
const REAL_ENGINE = path.join(__dirname, '..', '..', '..', 'demo', 'engine', process.platform === 'win32' ? 'foam-engine.exe' : 'foam-engine')
const speaksContract = fs.existsSync(REAL_ENGINE) && (() => {
  const out = spawnSync(REAL_ENGINE, ['serve'], { input: '{"type":"hello","protocols":[2]}\n', encoding: 'utf8', timeout: 10_000 })
  return /"protocol":2/.test(out.stdout ?? '')
})()

describe.skipIf(!speaksContract)('real engine: contract and old protocol agree', () => {
  const STARTERS = path.join(__dirname, '..', '..', '..', 'demo', 'starters')

  /** Copies a starter into <tmp>/case, runs the whole pipeline, returns the log and the case folder. */
  async function pipeline(starter: string, execute: ReturnType<typeof createContractExecutor>, edit?: (caseDir: string) => void) {
    const caseDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), `ofs-parity-${starter}-`)), 'case')
    fs.cpSync(path.join(STARTERS, starter), caseDir, { recursive: true })
    edit?.(caseDir)
    const lines: string[] = []
    const exits: number[] = []
    for (const { cmd, args } of buildRunCommands(caseDir)) exits.push(await execute({ command: cmd, args, caseDir, onLine: l => lines.push(l) }))
    return { caseDir, lines, exits }
  }
  const timeDirs = (caseDir: string) => fs.readdirSync(caseDir).filter(d => /^\d/.test(d)).sort((a, b) => Number(a) - Number(b))

  for (const starter of ['rust-cavity', 'esi-dambreak']) {
    it(`${starter}: same fields, same log markers`, async () => {
      const short = starter === 'esi-dambreak' ? (c: string) => {
        const file = path.join(c, 'system', 'controlDict')
        fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/endTime\s+[^;]+;/, 'endTime 0.01;'))
      } : undefined
      const contract = createContractExecutor({ binary: REAL_ENGINE, onFallback: r => { throw new Error(`fell back: ${r}`) } })
      const legacy = createRustExecutor({ binary: REAL_ENGINE })
      const a = await pipeline(starter, contract, short)
      const b = await pipeline(starter, legacy, short)
      expect(a.exits).toEqual(b.exits)
      expect(a.exits.every(code => code === 0)).toBe(true)
      for (const marker of ['Mesh OK.', 'End']) expect(a.lines).toContain(marker)
      expect(a.lines.some(l => /Solving for/.test(l))).toBe(true)
      expect(fs.existsSync(path.join(path.dirname(a.caseDir), '.ofs', 'runs'))).toBe(true)
      expect(timeDirs(a.caseDir)).toEqual(timeDirs(b.caseDir))
      const last = timeDirs(a.caseDir).at(-1)!
      for (const field of fs.readdirSync(path.join(b.caseDir, last)).filter(f => fs.statSync(path.join(b.caseDir, last, f)).isFile())) {
        expect(fs.readFileSync(path.join(a.caseDir, last, field), 'utf8'), `${last}/${field}`).toBe(fs.readFileSync(path.join(b.caseDir, last, field), 'utf8'))
      }
      expect(fs.readdirSync(path.join(a.caseDir, 'VTK')).sort()).toEqual(fs.readdirSync(path.join(b.caseDir, 'VTK')).sort())
    }, 120_000)
  }
})
