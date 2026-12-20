/**
 * Junction run, Dec 20: an OpenFOAM 13 case with `application foamRun;` beside
 * `solver incompressibleFluid;` failed on every run with
 * "constant/transportProperties: cannot read", because the app skipped its translation.
 * This runs the bundled OpenFOAM 13 cavity (which has both lines, and units written by name)
 * on a real backend and the built-in engine. Skipped when the engine is not built.
 */
import fs from 'fs'
import os from 'os'
import path from 'path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { connectBackend, stopBackend } from '../../core/headless/backend.js'
import { readResults, type StudioClient } from '../../core/headless/client.js'

const ROOT = path.join(__dirname, '..', '..')
const ENGINE = path.join(ROOT, 'demo', 'engine', process.platform === 'win32' ? 'foam-engine.exe' : 'foam-engine')
const FOUNDATION_CAVITY = path.join(ROOT, 'demo', 'starters', 'cavity')
const configDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ofs-headless-foundation-'))
let client: StudioClient

function caseFiles(dir: string, rel = ''): string[] {
  return fs.readdirSync(path.join(dir, rel), { withFileTypes: true }).flatMap(entry =>
    entry.isDirectory() ? caseFiles(dir, path.join(rel, entry.name)) : [path.join(rel, entry.name).replace(/\\/g, '/')])
}

describe.skipIf(!fs.existsSync(ENGINE))('OpenFOAM 13 case with application foamRun on the built-in engine', () => {
  beforeAll(async () => {
    const env = { ...process.env, OFS_ENGINE: 'auto' }
    delete env['OFS_URL']
    client = (await connectBackend({ configDir, env })).client
  }, 90_000)
  afterAll(async () => { await stopBackend(configDir); fs.rmSync(configDir, { recursive: true, force: true }) })

  it('solves on the first run', async () => {
    const project = await client.createProject({ name: 'Foundation cavity' })
    for (const rel of caseFiles(FOUNDATION_CAVITY)) {
      let text = fs.readFileSync(path.join(FOUNDATION_CAVITY, rel), 'utf8')
      if (rel === '0/U') text = text.replace(/^dimensions\s+\[[^\]]*\];/m, 'dimensions      [m/s];')
      // The engine asks for the viscous term's scheme by name, as OpenFOAM 13's own cavity
      // tutorial lists it; this bundled starter leaves it to OpenFOAM's defaults.
      if (rel === 'system/fvSchemes' && !/dev2/.test(text)) text = text.replace(/(div\(phi,U\)[^\n]*\n)/, '$1    div((nuEff*dev2(T(grad(U))))) Gauss linear;\n')
      await client.writeFile(project.id, rel, text)
    }
    const control = await client.readFile(project.id, 'system/controlDict')
    expect(control).toMatch(/^application\s+foamRun;/m)
    expect(control).toMatch(/^solver\s+incompressibleFluid;/m)
    expect(await client.readFile(project.id, '0/U')).toMatch(/\[m\/s\]/)
    const log: string[] = []
    const done = await client.run(project.id, { onEvent: e => { if (e.type === 'log' && typeof (e as { line?: unknown }).line === 'string') log.push((e as { line: string }).line) } })
    expect(log.join('\n')).not.toMatch(/cannot read/)
    expect(done).toMatchObject({ type: 'done', status: 'success' })
    const results = await readResults(client, project.id)
    expect(results.run).toMatchObject({ status: 'success' })
    expect(results.times.at(-1)).toBe(10)
    expect(results.fields.find(f => f.field === '|U|' && f.location === 'cell')!.max).toBeGreaterThan(0.5)
    // The project keeps its OpenFOAM 13 files; only the run's copy was translated.
    expect(await client.readFile(project.id, 'system/controlDict')).toMatch(/^application\s+foamRun;/m)
  }, 120_000)
})
