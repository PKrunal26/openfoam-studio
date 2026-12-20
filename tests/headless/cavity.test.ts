/**
 * Headless end-to-end on the lid-driven cavity: a real backend (demo/server.ts, OFS_ENGINE=auto)
 * and the bundled built-in engine, driven only through core/headless. Skipped when the engine
 * binary is not built (scripts/build-engine.sh). ~15 s.
 */
import fs from 'fs'
import os from 'os'
import path from 'path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { connectBackend, stopBackend } from '../../core/headless/backend.js'
import { readResults, StudioError, type StudioClient } from '../../core/headless/client.js'
import { RunManager } from '../../core/headless/runs.js'

const ENGINE = path.join(__dirname, '..', '..', 'demo', 'engine', process.platform === 'win32' ? 'foam-engine.exe' : 'foam-engine')
const configDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ofs-headless-'))
let client: StudioClient

describe.skipIf(!fs.existsSync(ENGINE))('headless cavity on the built-in engine', () => {
  beforeAll(async () => {
    const env = { ...process.env, OFS_ENGINE: 'auto' }
    delete env['OFS_URL']
    client = (await connectBackend({ configDir, env })).client
  }, 90_000)
  afterAll(async () => { await stopBackend(configDir); fs.rmSync(configDir, { recursive: true, force: true }) })

  it('runs on the built-in engine, with no other engine to fall back to', async () => {
    expect(await client.engine()).toMatchObject({ kind: 'rust', simulated: false })
  })

  it('creates, runs and reads back the cavity', async () => {
    const project = await client.createProject({ name: 'Cavity', starter: 'cavity' })
    const events: string[] = []
    const done = await client.run(project.id, { onEvent: e => events.push(e.type) })
    expect(done).toMatchObject({ type: 'done', status: 'success' })
    expect(events).toContain('residual')
    const results = await readResults(client, project.id)
    expect(results.run).toMatchObject({ status: 'success', image: expect.stringContaining('foam-engine') })
    expect(results.run!.validation).toMatchObject({ meshChecked: true, solverCompleted: true, finiteFields: true })
    expect(results.cells).toBe(400)
    expect(results.times.at(-1)).toBe(10)
    const u = results.fields.find(f => f.field === '|U|' && f.location === 'cell')!
    expect(u.max).toBeGreaterThan(0.7)
    expect(u.max).toBeLessThan(1)
    expect(results.finalResiduals['p']).toBeLessThan(1e-5)
    // Through the engine's API contract the engine keeps its own log in the run folder's .ofs/;
    // OFS_ENGINE_PROTOCOL=1 (the old per-command protocol) writes none.
    const engineLogs = path.join(configDir, 'projects', project.id, 'runs', results.run!.id, '.ofs', 'runs')
    expect(fs.existsSync(engineLogs)).toBe(process.env['OFS_ENGINE_PROTOCOL'] !== '1')
  })

  it('watches and stops a long run started in the background', async () => {
    const project = await client.createProject({ name: 'Long cavity', starter: 'cavity' })
    const control = await client.readFile(project.id, 'system/controlDict')
    await client.writeFile(project.id, 'system/controlDict', control.replace(/endTime\s+[^;]+;/, 'endTime 2000;').replace(/writeInterval\s+[^;]+;/, 'writeInterval 100000;'))
    const runs = new RunManager(client)
    expect((await runs.start(project.id)).state).toBe('running')
    let progress = await runs.status(project.id)
    for (let i = 0; i < 60 && !(progress.time && progress.time > 0); i++) { await new Promise(r => setTimeout(r, 250)); progress = await runs.status(project.id) }
    expect(progress).toMatchObject({ state: 'running', step: 'run', endTime: 2000 })
    const stopped = await runs.stop(project.id)
    expect(stopped.state).toBe('aborted')
    expect(stopped.time!).toBeLessThan(2000)
    expect((await client.runs(project.id))[0]).toMatchObject({ status: 'aborted' })
  })

  it('says plainly when the engine cannot run the case, and runs nothing', async () => {
    const project = await client.createProject({ name: 'Snappy cavity', starter: 'cavity' })
    await client.writeFile(project.id, 'system/snappyHexMeshDict', 'FoamFile { version 2.0; format ascii; class dictionary; object snappyHexMeshDict; }\ncastellatedMesh true;\nsnap false;\naddLayers false;\ngeometry {}\n')
    const refused = await client.run(project.id).then(() => null, (e: unknown) => e)
    expect(refused).toBeInstanceOf(StudioError)
    expect((refused as StudioError).status).toBe(422)
    expect((refused as StudioError).message).toMatch(/^The built-in engine can't run this case: snappyHexMesh is not available[\s\S]*OpenFOAM is not used as a fallback/)
    expect(await client.runs(project.id)).toEqual([])
  })
})
