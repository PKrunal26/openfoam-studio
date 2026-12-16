import { beforeEach, describe, expect, it, vi } from 'vitest'

const stored = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (k: string) => stored.get(k) ?? null,
  setItem: (k: string, v: string) => { stored.set(k, v) },
  removeItem: (k: string) => { stored.delete(k) },
})
stored.set('ofs.inspectorOpen', 'false')

const { useWorkbenchStore } = await import('../../../renderer/store/useWorkbenchStore')

describe('inspector column toggle', () => {
  beforeEach(() => stored.clear())

  it('starts from the saved preference', () => {
    expect(useWorkbenchStore.getState().inspectorOpen).toBe(false)
  })

  it('toggles and remembers the choice', () => {
    useWorkbenchStore.getState().setInspectorOpen(true)
    useWorkbenchStore.getState().toggleInspector()
    expect(useWorkbenchStore.getState().inspectorOpen).toBe(false)
    expect(stored.get('ofs.inspectorOpen')).toBe('false')
    useWorkbenchStore.getState().toggleInspector()
    expect(useWorkbenchStore.getState().inspectorOpen).toBe(true)
    expect(stored.get('ofs.inspectorOpen')).toBe('true')
  })

  it('keeps the choice when the project changes', () => {
    useWorkbenchStore.getState().setInspectorOpen(false)
    useWorkbenchStore.getState().reset()
    expect(useWorkbenchStore.getState().inspectorOpen).toBe(false)
  })
})
