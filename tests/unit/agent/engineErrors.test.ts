import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
const mocks = vi.hoisted(() => ({ generate: vi.fn() }))
vi.mock('../../../core/agent/llm.js', () => ({ generateWithLLM: mocks.generate }))
import { diagnose } from '../../../core/agent/ErrorRecovery.js'
import { diagnoseCase } from '../../../core/agent/diagnoseCase.js'

// What the app's log holds when the built-in engine cannot open a file: createRustExecutor
// turns the engine's failed `finished` event into this block (junction run, Dec 20).
const engineLog = (file: string, reason = 'No such file or directory (os error 2)') => [
  'Starting foam-engine pimpleFoam',
  'Reading mesh',
  '',
  '--> FOAM FATAL ERROR: (foam-engine)',
  `    /Users/k/Library/Application Support/OpenFOAM Studio/projects/5243a867/runs/3f7458a6/case/${file}: cannot read: ${reason}`,
].join('\n')

let root: string
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ofs-engine-errors-'))
  for (const directory of ['0', 'constant', 'system']) fs.mkdirSync(path.join(root, directory))
  mocks.generate.mockReset()
})
afterEach(() => fs.rmSync(root, { recursive: true, force: true }))

describe('built-in engine "cannot read" errors', () => {
  it('recognises a missing translated file and names the file the user actually has', () => {
    const result = diagnose(engineLog('constant/transportProperties'))
    expect(result).toMatchObject({ errorClass: 'missing-input-file', fix: [], needsInput: true })
    expect(result!.description).toContain('constant/transportProperties')
    expect(result!.description).toContain('constant/physicalProperties')
  })

  it('names momentumTransport for a missing turbulenceProperties', () => {
    expect(diagnose(engineLog('constant/turbulenceProperties'))!.description).toContain('constant/momentumTransport')
  })

  it('asks for any other missing file without guessing its contents', () => {
    const result = diagnose(engineLog('0/U'))
    expect(result).toMatchObject({ errorClass: 'missing-input-file', fix: [], needsInput: true })
    expect(result!.description).toContain('Add 0/U')
  })

  it('reports a file that exists but cannot be opened', () => {
    const result = diagnose(engineLog('system/fvSchemes', 'Permission denied (os error 13)'))
    expect(result).toMatchObject({ errorClass: 'unreadable-input-file', fix: [] })
    expect(result!.description).toContain('Permission denied')
  })

  it('answers without asking a model (no 75 s wait, no "Unrecognised error")', async () => {
    const result = await diagnoseCase(engineLog('constant/transportProperties'), root)
    expect(result).toMatchObject({ errorClass: 'missing-input-file', needsInput: true })
    expect(mocks.generate).not.toHaveBeenCalled()
  })
})

describe('diagnosis request size', () => {
  it('leaves the generated mesh out of what the model is sent', async () => {
    const { diagnosisContext } = await import('../../../core/agent/diagnoseCase.js')
    fs.mkdirSync(path.join(root, 'constant', 'polyMesh'))
    // About the size of the junction mesh files (176 KB in the Dec 20 run).
    for (const file of ['points', 'faces', 'owner', 'neighbour']) fs.writeFileSync(path.join(root, 'constant', 'polyMesh', file), '(0 0 0)\n'.repeat(5_500))
    fs.writeFileSync(path.join(root, 'system', 'blockMeshDict'), 'vertices ();\nblocks ();\n')
    fs.writeFileSync(path.join(root, 'constant', 'physicalProperties'), 'viscosityModel constant;\nnu 1e-05;\n')
    const files = diagnosisContext(root)
    expect(Object.keys(files).some(name => name.startsWith('constant/polyMesh'))).toBe(false)
    expect(Object.keys(files)).toEqual(expect.arrayContaining(['system/blockMeshDict', 'constant/physicalProperties']))
    expect(Object.values(files).join('').length).toBeLessThan(10_000)
  })
})
