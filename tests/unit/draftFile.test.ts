import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { draftFileEvent } from '../../core/project/draftFile'

let caseDir: string
beforeEach(() => {
  caseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ofs-draft-'))
  fs.mkdirSync(path.join(caseDir, 'system'))
  fs.mkdirSync(path.join(caseDir, 'constant', 'polyMesh'), { recursive: true })
  fs.writeFileSync(path.join(caseDir, 'system', 'controlDict'), 'application foamRun;\n')
  fs.writeFileSync(path.join(caseDir, 'constant', 'polyMesh', 'points'), '()\n')
})
afterEach(() => fs.rmSync(caseDir, { recursive: true, force: true }))

describe('draftFileEvent', () => {
  it('carries the staged text of a case input the assistant just wrote', () => {
    expect(draftFileEvent(caseDir, 'system/controlDict')).toEqual({ type: 'draft-file', path: 'system/controlDict', content: 'application foamRun;\n' })
  })

  it('names a large file without sending its text', () => {
    fs.writeFileSync(path.join(caseDir, 'system', 'blockMeshDict'), 'x'.repeat(300))
    expect(draftFileEvent(caseDir, 'system/blockMeshDict', 100)).toEqual({ type: 'draft-file', path: 'system/blockMeshDict', size: 300 })
  })

  it('ignores anything that is not a case input', () => {
    expect(draftFileEvent(caseDir, 'constant/polyMesh/points')).toBeNull()
    expect(draftFileEvent(caseDir, '../outside')).toBeNull()
    expect(draftFileEvent(caseDir, path.join(caseDir, 'system', 'controlDict'))).toBeNull()
    expect(draftFileEvent(caseDir, 'system/missing')).toBeNull()
  })
})
