import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { caseDiffersFromCompiled, caseEditedSinceCompile, writeCompiledCase } from '../../../core/compiler/compileCase.js'

let root: string
let caseDir: string
let stamp: string
const compiled = { files: { 'system/blockMeshDict': 'straight pipe\n', 'system/controlDict': 'application simpleFoam;\n', '0/U': 'U\n' } } as never
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ofs-stamp-'))
  caseDir = path.join(root, 'case'); stamp = path.join(root, 'compiled.json')
})
afterEach(() => fs.rmSync(root, { recursive: true, force: true }))

describe('compiled case stamp', () => {
  it('a case nobody compiled yet is not treated as edited', () => {
    fs.mkdirSync(path.join(caseDir, 'system'), { recursive: true })
    fs.writeFileSync(path.join(caseDir, 'system', 'blockMeshDict'), 'starter')
    expect(caseEditedSinceCompile(caseDir, stamp)).toBe(false)
  })
  it('an untouched compiled case may be recompiled', () => {
    writeCompiledCase(caseDir, compiled, stamp)
    expect(caseEditedSinceCompile(caseDir, stamp)).toBe(false)
  })
  it('an assistant edit to blockMeshDict marks the case as edited', () => {
    writeCompiledCase(caseDir, compiled, stamp)
    fs.writeFileSync(path.join(caseDir, 'system', 'blockMeshDict'), 's-bend\n')
    expect(caseEditedSinceCompile(caseDir, stamp)).toBe(true)
  })
  it('an added or removed case file marks the case as edited', () => {
    writeCompiledCase(caseDir, compiled, stamp)
    fs.writeFileSync(path.join(caseDir, 'system', 'setFieldsDict'), 'x')
    expect(caseEditedSinceCompile(caseDir, stamp)).toBe(true)
    fs.rmSync(path.join(caseDir, 'system', 'setFieldsDict'))
    expect(caseEditedSinceCompile(caseDir, stamp)).toBe(false)
    fs.rmSync(path.join(caseDir, '0', 'U'))
    expect(caseEditedSinceCompile(caseDir, stamp)).toBe(true)
  })
  it('compares a case with no stamp (compiled before stamps existed) to fresh compiler output', () => {
    writeCompiledCase(caseDir, compiled)
    expect(caseDiffersFromCompiled(caseDir, compiled)).toBe(false)
    fs.writeFileSync(path.join(caseDir, 'system', 'blockMeshDict'), 's-bend\n')
    expect(caseDiffersFromCompiled(caseDir, compiled)).toBe(true)
  })
})
