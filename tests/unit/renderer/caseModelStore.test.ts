import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createCaseModel } from '../../../core/caseModel/caseModel.js'

const getCaseModel = vi.fn()
const saveCaseModel = vi.fn()
vi.mock('../../../renderer/lib/api', () => ({ getCaseModel, saveCaseModel }))

const { useCaseModelStore } = await import('../../../renderer/store/useCaseModelStore')

describe('Case Model store', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    getCaseModel.mockReset().mockResolvedValue({ model: createCaseModel('external-aero', 'A'), issues: [] })
    saveCaseModel.mockReset().mockResolvedValue({})
    useCaseModelStore.setState({ projectId: null, model: null, state: 'idle', error: null })
  })
  afterEach(() => vi.useRealTimers())

  it('loads once per project', async () => {
    await useCaseModelStore.getState().load('p1')
    await useCaseModelStore.getState().load('p1')
    expect(getCaseModel).toHaveBeenCalledTimes(1)
    expect(useCaseModelStore.getState().model?.name).toBe('A')
  })

  it('saves only the last of quick edits', async () => {
    await useCaseModelStore.getState().load('p1')
    const base = useCaseModelStore.getState().model!
    useCaseModelStore.getState().set({ ...base, name: 'B' })
    useCaseModelStore.getState().set({ ...base, name: 'C' })
    expect(useCaseModelStore.getState().state).toBe('saving')
    await vi.runAllTimersAsync()
    expect(saveCaseModel).toHaveBeenCalledTimes(1)
    expect(saveCaseModel.mock.calls[0][1].name).toBe('C')
    expect(useCaseModelStore.getState().state).toBe('saved')
  })

  it('reports a failed save', async () => {
    saveCaseModel.mockRejectedValue(new Error('disk full'))
    await useCaseModelStore.getState().load('p1')
    useCaseModelStore.getState().set(useCaseModelStore.getState().model!)
    await vi.runAllTimersAsync()
    expect(useCaseModelStore.getState()).toMatchObject({ state: 'error', error: 'disk full' })
  })
})
