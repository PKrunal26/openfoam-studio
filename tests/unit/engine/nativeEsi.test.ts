import fs from 'fs'
import os from 'os'
import path from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { chooseEngine, engineInfo, resolveEngineKind } from '../../../core/engine/engine.js'
import { createNativeEsiExecutor, esiCommandFor, findOpenFoamApp } from '../../../core/engine/nativeEsi.js'

let tmp: string
beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ofs-esi-')) })
afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }) })

function fakeApp(dir: string, name: string): string {
  const app = path.join(dir, name)
  const etc = path.join(app, 'Contents', 'Resources', 'etc')
  fs.mkdirSync(etc, { recursive: true })
  fs.writeFileSync(path.join(etc, 'openfoam'), '#!/bin/sh\n', { mode: 0o755 })
  return app
}

function caseWithApplication(app: string): string {
  const dir = path.join(tmp, 'case')
  fs.mkdirSync(path.join(dir, 'system'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'system', 'controlDict'), `FoamFile { object controlDict; }\napplication     ${app};\nendTime 0.5;\n`)
  return dir
}

describe('findOpenFoamApp', () => {
  it('picks the newest OpenFOAM-vNNNN.app across the search folders', () => {
    const a = path.join(tmp, 'a'); const b = path.join(tmp, 'b')
    fs.mkdirSync(a); fs.mkdirSync(b)
    fakeApp(a, 'OpenFOAM-v2512.app')
    fakeApp(b, 'OpenFOAM-v2606.app')
    fakeApp(a, 'Other.app')
    const found = findOpenFoamApp({ env: {}, searchDirs: [a, b] })
    expect(found?.version).toBe('v2606')
    expect(found?.launcher).toBe(path.join(b, 'OpenFOAM-v2606.app', 'Contents', 'Resources', 'etc', 'openfoam'))
  })

  it('honours OFS_OPENFOAM_APP and returns null when nothing is installed', () => {
    const app = fakeApp(tmp, 'Custom.app')
    expect(findOpenFoamApp({ env: { OFS_OPENFOAM_APP: app }, searchDirs: [] })?.appPath).toBe(app)
    expect(findOpenFoamApp({ env: {}, searchDirs: [path.join(tmp, 'missing')] })).toBeNull()
  })
})

describe('esiCommandFor', () => {
  it('runs the controlDict application in place of foamRun and points -case at the real folder', () => {
    const dir = caseWithApplication('icoFoam')
    expect(esiCommandFor('foamRun', ['-case', '/cavity'], dir)).toEqual({ command: 'icoFoam', args: ['-case', dir] })
  })

  it('asks foamToVTK for legacy files, which the Results viewer reads', () => {
    const dir = caseWithApplication('simpleFoam')
    const { args } = esiCommandFor('foamToVTK', ['-case', '/cavity', '-ascii'], dir)
    expect(args).toContain('-legacy')
    expect(esiCommandFor('foamToVTK', ['-case', '/cavity', '-useTimeName'], dir).args).not.toContain('-useTimeName')
    expect(args.slice(0, 2)).toEqual(['-case', dir])
  })

  it('refuses commands outside the allowlist and solvers it does not know', () => {
    const dir = caseWithApplication('rm')
    expect(() => esiCommandFor('bash', [], dir)).toThrow(/allowlist/)
    expect(() => esiCommandFor('foamRun', [], dir)).toThrow(/allowlist/)
  })
})

describe('createNativeEsiExecutor', () => {
  it('runs the launcher with the command, streams stdout and stderr, and returns the exit code', async () => {
    const launcher = path.join(tmp, 'openfoam')
    fs.writeFileSync(launcher, '#!/bin/sh\necho "ran $@"\necho "warn" 1>&2\nexit 3\n', { mode: 0o755 })
    const dir = caseWithApplication('icoFoam')
    const lines: string[] = []
    const code = await createNativeEsiExecutor({ launcher })({ command: 'blockMesh', args: ['-case', '/cavity'], caseDir: dir, onLine: (l) => lines.push(l) })
    expect(code).toBe(3)
    expect(lines).toContain(`ran blockMesh -case ${dir}`)
    expect(lines).toContain('warn')
  })

  it('stops the process when aborted', async () => {
    const launcher = path.join(tmp, 'openfoam')
    fs.writeFileSync(launcher, '#!/bin/sh\necho started\nexec sleep 30\n', { mode: 0o755 })
    const dir = caseWithApplication('icoFoam')
    const controller = new AbortController()
    const started = Date.now()
    const run = createNativeEsiExecutor({ launcher })({
      command: 'foamRun', args: [], caseDir: dir, signal: controller.signal,
      onLine: (l) => { if (l === 'started') controller.abort(new Error('Stopped by user')) },
    })
    await expect(run).rejects.toThrow('Stopped by user')
    expect(Date.now() - started).toBeLessThan(5000)
  })
})

describe('engine choice', () => {
  it('accepts native and auto, and auto prefers an installed OpenFOAM.app', () => {
    expect(resolveEngineKind({ OFS_ENGINE: 'native' })).toBe('native')
    expect(chooseEngine({ OFS_ENGINE: 'auto' }, () => true)).toBe('native')
    expect(chooseEngine({ OFS_ENGINE: 'auto' }, () => false)).toBe('demo')
    expect(chooseEngine({}, () => true)).toBe('demo')
    expect(chooseEngine({ OFS_ENGINE: 'docker' }, () => true)).toBe('docker')
  })

  it('labels the native engine with its version', () => {
    expect(engineInfo('native', 'v2606')).toMatchObject({ kind: 'native', label: 'ESI OpenFOAM v2606', simulated: false })
  })
})

describe('ESI cavity starter', () => {
  it('passes the pre-run readiness gate as an icoFoam case', async () => {
    const { inspectCaseReadiness } = await import('../../../core/run/validateCase.js')
    const starter = path.join(__dirname, '..', '..', '..', 'demo', 'starters', 'esi-cavity')
    expect(inspectCaseReadiness(starter)).toEqual({ ok: true, solver: 'icoFoam', missing: [], errors: [] })
  })

  it('reports a missing transportProperties for an icoFoam case', async () => {
    const { inspectCaseReadiness } = await import('../../../core/run/validateCase.js')
    const starter = path.join(__dirname, '..', '..', '..', 'demo', 'starters', 'esi-cavity')
    const copy = path.join(tmp, 'c')
    fs.cpSync(starter, copy, { recursive: true })
    fs.rmSync(path.join(copy, 'constant', 'transportProperties'))
    expect(inspectCaseReadiness(copy).missing).toEqual(['constant/transportProperties'])
  })
})
