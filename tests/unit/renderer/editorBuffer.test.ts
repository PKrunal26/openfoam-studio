import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useEditorStore, isDirty } from '../../../renderer/store/useEditorStore'

vi.mock('../../../renderer/lib/api', () => ({
  readFile: vi.fn(), writeFile: vi.fn(), FileConflictError: class FileConflictError extends Error {},
}))

beforeEach(() => { useEditorStore.getState().reset() })

describe('setBuffer (form edits)', () => {
  it('opens a buffer without making it the active file and marks it dirty', () => {
    useEditorStore.getState().setBuffer('a', 'constant/physicalProperties', 'nu 0.002;', 'nu 0.001;')
    const [tab] = useEditorStore.getState().tabs
    expect(tab).toMatchObject({ id: 'case:constant/physicalProperties', kind: 'case', projectId: 'a', content: 'nu 0.002;', savedContent: 'nu 0.001;' })
    expect(isDirty(tab!)).toBe(true)
    expect(useEditorStore.getState().activeId).toBeNull()
  })

  it('updates an existing buffer and keeps its saved text', () => {
    useEditorStore.getState().setBuffer('a', '0/U', 'two', 'one')
    useEditorStore.getState().setBuffer('a', '0/U', 'three', 'ignored')
    const tabs = useEditorStore.getState().tabs
    expect(tabs).toHaveLength(1)
    expect(tabs[0]).toMatchObject({ content: 'three', savedContent: 'one' })
  })

  it('is clean again when the edit is reverted', () => {
    useEditorStore.getState().setBuffer('a', '0/U', 'two', 'one')
    useEditorStore.getState().setBuffer('a', '0/U', 'one', 'one')
    expect(isDirty(useEditorStore.getState().tabs[0]!)).toBe(false)
  })
})
