import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ readFile: vi.fn() }))
vi.mock('../../../renderer/lib/api', () => ({ readFile: mocks.readFile }))

import { caseTexts, retryCaseTexts, syncCaseTexts } from '../../../renderer/hooks/useSetup'

const files = [{ relPath: 'system/controlDict' }, { relPath: '0/U' }, { relPath: 'constant/polyMesh/points' }]
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

beforeEach(() => {
  caseTexts.setState(caseTexts.getInitialState(), true)
  mocks.readFile.mockReset()
  mocks.readFile.mockImplementation(async (_id: string, rel: string) => `text of ${rel}`)
})

describe('Setup dictionary loading', () => {
  it('reads the Setup files once for a project and file list', async () => {
    syncCaseTexts('p1', files)
    await settle()
    syncCaseTexts('p1', files)
    await settle()
    expect(mocks.readFile).toHaveBeenCalledTimes(2)
    expect(caseTexts.getState().disk).toEqual({ 'system/controlDict': 'text of system/controlDict', '0/U': 'text of 0/U' })
  })

  it('reads again when the file list changes', async () => {
    syncCaseTexts('p1', files)
    await settle()
    syncCaseTexts('p1', [...files])
    await settle()
    expect(mocks.readFile).toHaveBeenCalledTimes(4)
  })

  it('fills a store that was started afresh, as a hot reload does', async () => {
    syncCaseTexts('p1', files)
    await settle()
    caseTexts.setState(caseTexts.getInitialState(), true)
    syncCaseTexts('p1', files)
    await settle()
    expect(Object.keys(caseTexts.getState().disk)).toHaveLength(2)
  })

  it('keeps a read failure as an error, and Retry reads again', async () => {
    mocks.readFile.mockRejectedValueOnce(new Error('503 Service Unavailable'))
    syncCaseTexts('p1', files)
    await settle()
    expect(caseTexts.getState()).toMatchObject({ loading: false, error: '503 Service Unavailable', disk: {} })
    retryCaseTexts()
    syncCaseTexts('p1', files)
    await settle()
    expect(caseTexts.getState()).toMatchObject({ loading: false, error: null })
    expect(Object.keys(caseTexts.getState().disk)).toHaveLength(2)
  })

  it('drops a slower answer for the project left behind', async () => {
    let finishFirst: (text: string) => void = () => {}
    mocks.readFile.mockImplementationOnce(() => new Promise<string>((resolve) => { finishFirst = resolve }))
    syncCaseTexts('p1', files)
    syncCaseTexts('p2', files)
    await settle()
    finishFirst('stale')
    await settle()
    expect(caseTexts.getState().projectId).toBe('p2')
    expect(Object.values(caseTexts.getState().disk)).not.toContain('stale')
  })
})
